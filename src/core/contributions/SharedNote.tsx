import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { AccountAvatar, Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { PageHeader } from '../ui/PageHeader';
import { ScrollPlace } from '../ui/ScrollPlace';
import { explain, mergeSnapshot, roleLabel, rpc, type Inbox, type Share, type Snapshot } from './api';
import { EarlierCopies } from './EarlierCopies';
import { documentText, mergeDraft, planDocument } from './document';
import { DocumentEditor } from './DocumentEditor';
import { removeSharedNoteCache, upsertSharedNoteBodyCache } from './sharedSearchCache';

interface Props {
  uid: string;
  share: Share;
  back?: () => void;
  /** The sharer's own note behind this copy. Used only when they own the share. */
  original?: { deleted: boolean; open: () => void };
  /** Everyone else's account is gone, so this is a normal note again. */
  onEnded?: () => void;
}

type Session = { doc?: Snapshot; draft?: string; conflict?: boolean };
type Reply = (Snapshot & { saved?: boolean }) | { unchanged: true };

export function SharedNote({ uid, share: opened, back, original, onEnded }: Props) {
  // An owner reaches the text through any person on it, so this can change.
  const [share, follow] = useState(opened);
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connection, warn] = useState('');
  const [session, setSession] = useState<Session>({});
  // The timer and pending requests must see keystrokes made after they started.
  const current = useRef(session);
  const composing = useRef(false);
  const inFlight = useRef(false);
  const sequence = useRef(0);
  const lastChange = useRef(Date.now());
  const { doc, draft, conflict } = session;
  const canEdit = !!doc && (share.owner || doc.access === 'write');
  const edit = canEdit && editing;
  const saved = documentText(doc?.lines ?? []);
  const value = draft ?? saved;
  const dirty = draft !== undefined;
  const people = doc?.people;
  const plan = edit && doc ? planDocument(doc.lines, value) : undefined;

  function update(next: Session) {
    current.current = next;
    setSession(next);
  }

  // The person this copy was opened through may be gone while others remain.
  async function findAnotherWay() {
    const doc = current.current.doc?.doc ?? share.doc;
    if (!share.owner || !doc) return undefined;
    const { items, notices } = await rpc<Inbox>(uid, 'inbox', { notices: true }).catch((): Inbox => ({ items: [] }));
    if (notices?.some((notice) => notice.doc === doc && !notice.others)) return 'ended';
    const others = items.filter((item) => item.owner && item.doc === doc && item.id !== share.id);
    return others.find((item) => item.state === 'accepted') ?? others[0];
  }

  async function sync(finish = false) {
    if (inFlight.current || composing.current || document.hidden) return;
    const before = current.current;
    const base = before.doc;
    const patch = base && (share.owner || base.access === 'write') &&
      before.draft !== undefined && !before.conflict
      ? planDocument(base.lines, before.draft).patch : undefined;
    const ticket = ++sequence.current;
    inFlight.current = true;
    if (patch) setBusy(true);
    try {
      const reply = await rpc<Reply>(uid, patch ? 'document' : 'open', {
        id: share.id, revision: base?.revision, lines: patch,
        // Whose picture is already here. Someone unnamed may get one later.
        known: base ? base.people?.filter((person) => person.name).map((person) => person.key) : [],
      });
      if (ticket !== sequence.current) return;
      // Do not interrupt an IME candidate selection. Reconcile on the next poll.
      if (composing.current && !patch) return;
      warn('');
      if ('unchanged' in reply) {
        if (current.current.draft === documentText(base?.lines ?? [])) update({ doc: base });
        return;
      }
      const next = mergeSnapshot(base, reply);
      lastChange.current = Date.now();
      const local = current.current.draft;
      const remote = documentText(next.lines);
      const old = base ? documentText(base.lines) : '';
      // When the save succeeded, further typing is based on the submitted text.
      // A stale revision returns the latest document without applying our write.
      const merged = reply.saved ? local : local === undefined ? remote :
        before.conflict || !base ? null : mergeDraft(old, local, remote);
      const pending = merged === null ? local : merged === remote ? undefined : merged;
      update({ doc: next, draft: pending, conflict: merged === null && local !== undefined });
      if (next.state === 'accepted') {
        void upsertSharedNoteBodyCache(uid, { ...share, state: next.state, access: next.access }, remote);
      } else {
        void removeSharedNoteCache(uid, share.id);
      }
      if (finish && pending === undefined) setEditing(false);
    } catch (error) {
      if (ticket !== sequence.current) return;
      let msg = explain(error);
      if (/no longer available/i.test(msg)) {
        const other = await findAnotherWay();
        if (ticket !== sequence.current) return;
        // Same text and revision, so the draft simply continues.
        if (other && other !== 'ended') return follow(other);
        void removeSharedNoteCache(uid, share.id);
        if (other) {
          if (current.current.draft === undefined) return onEnded?.();
          msg = 'Nobody else is on this note any more, so it is a normal note again. Copy your draft, then go back.';
        }
      }
      warn(msg);
      // Revalidate access with a fresh snapshot before allowing any further save.
      composing.current = false;
      update({ draft: current.current.draft });
    } finally {
      if (ticket === sequence.current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    void sync();
    let lastPoll = Date.now();
    let timer: ReturnType<typeof setInterval> | undefined;
    let windowFocused =
      typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const isPaused = () => document.hidden || !windowFocused;

    const startPolling = () => {
      if (timer || isPaused()) return;
      timer = setInterval(() => {
        const now = Date.now();
        if (isPaused() || (now - lastChange.current > 60000 && now - lastPoll < 30000)) return;
        lastPoll = now;
        void sync();
      }, 6000);
    };
    const stopPolling = () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    const resume = () => {
      if (isPaused()) {
        stopPolling();
        return;
      }
      lastPoll = Date.now();
      void sync();
      startPolling();
    };
    const onBlur = () => {
      windowFocused = false;
      stopPolling();
    };
    const onFocus = () => {
      windowFocused = true;
      resume();
    };
    startPolling();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      sequence.current++;
      inFlight.current = false;
      stopPolling();
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [uid, share.id]);

  useEffect(() => {
    if (!dirty && !busy) return;
    function guard(event: Event) {
      if (busy || !window.confirm('Discard your unsaved edits?')) event.preventDefault();
    }
    window.addEventListener('playground:leave-shared-note', guard);
    function preventLoss(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', preventLoss);
    return () => {
      window.removeEventListener('playground:leave-shared-note', guard);
      window.removeEventListener('beforeunload', preventLoss);
    };
  }, [dirty, busy]);

  return (
    <article className="page shared-paper" aria-label="Shared note">
      <ScrollPlace name={share.id} />
      <PageHeader back={back && { label: 'Notes', onClick: back }}>
        <div className="paper-tools">
          {edit && (
            <span className="note-saved" role="status">
              {busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}
            </span>
          )}
          {canEdit && (
            <button
              type="button"
              className={edit ? 'btn btn-primary cn-primary' : 'btn cn-primary'}
              disabled={busy || conflict || !!plan?.error || !!connection}
              onClick={() => {
                lastChange.current = Date.now();
                if (edit && dirty) void sync(true);
                else setEditing(!editing);
              }}
            >
              {edit ? 'Done' : 'Edit'}
            </button>
          )}
        </div>
      </PageHeader>
      <h1 className="note-title">{share.title}</h1>
      {share.owner && (
        <aside className="notice paper-version" aria-label="Note version">
          <span className="notice-text">
            This is the shared version, not your private original.
            {original?.deleted && ' Your original is in the Recycle Bin.'}
          </span>
          {original && !original.deleted && (
            <div className="notice-actions">
              <button type="button" className="btn" onClick={original.open}>
                See original version
              </button>
            </div>
          )}
        </aside>
      )}
      {connection && (
        <div className="notice is-error" role="alert">
          <span className="notice-text">{connection}</span>
          <div className="notice-actions">
            <button type="button" className="btn" onClick={() => void sync()}>
              Retry
            </button>
          </div>
        </div>
      )}
      {!doc && !connection && <p className="hint">Opening note…</p>}
      {doc?.told === false && (
        <aside className="notice paper-version" aria-label="Who sees your name">
          <span className="notice-text">
            Several people can share this note. After you choose OK, other guests on it see your username and picture.
          </span>
          <div className="notice-actions">
            <button type="button" className="btn" onClick={() => {
              rpc(uid, 'names', { id: share.id }).then(() => sync(), (error) => warn(explain(error)));
            }}>OK</button>
          </div>
        </aside>
      )}
      {doc && people && (
        <ul className="paper-people" aria-label="People on this note">
          {people.map((person, index) => (
            <li key={person.key} className={!edit ? '' : person.me ? 'mine' : 'theirs hue-' + index % 4}>
              {person.me ? <AccountAvatar uid={uid} /> : (
                <Avatar
                  value={validAvatar(person.avatar) ? person.avatar : defaultAvatar(person.key)}
                  size={22}
                />
              )}
              <bdi>{person.name ? '@' + person.name : 'Another guest'}</bdi> · {roleLabel(person.role)}
              {person.state === 'pending' && ' · Awaiting reply'}
            </li>
          ))}
        </ul>
      )}
      {doc && !people && (
        <div className="paper-people">
          <span className={edit ? 'mine' : ''}>
            <AccountAvatar uid={uid} /> @{user?.username} ·{' '}
            {share.owner ? 'Owner' : canEdit ? 'Editor' : 'Viewer'}
          </span>
          {doc.state === 'accepted' && (
            <span className={edit ? 'theirs' : ''}>
              <Avatar
                value={validAvatar(doc.avatar) ? doc.avatar : defaultAvatar(doc.peer)}
                size={22}
              />
              <bdi>@{share.name}</bdi> ·{' '}
              {!share.owner ? 'Owner' : doc.access === 'write' ? 'Editor' : 'Viewer'}
            </span>
          )}
        </div>
      )}
      {edit && doc ? (
        <>
          <p className="hint" id="paper-hint">Color shows who last edited each line.</p>
          {plan?.error && <p className="notice is-error" role="alert">{plan?.error}</p>}
          {conflict && (
            <section role="alert" className="paper-conflict">
              <strong className="font-medium">Review both versions before saving.</strong>
              <p>Your draft is below. Copy any changes you want from the saved version.</p>
              <details open>
                <summary>Saved version</summary>
                <div className="paper-line">{saved || 'Empty note'}</div>
              </details>
              <div className="cn-row">
                <button type="button" className="btn" onClick={() => update({ doc })}>
                  Use saved version
                </button>
                <button type="button" className="btn" disabled={!!plan?.error} onClick={() => {
                  if (confirm('Replace the saved version with the draft below?')) {
                    update({ doc, draft });
                    void sync();
                  }
                }}>Save my draft</button>
              </div>
            </section>
          )}
          <DocumentEditor
            lines={doc.lines}
            people={people}
            patch={plan?.patch}
            value={value}
            onCompose={active => { composing.current = active; }}
            onChange={text => {
              lastChange.current = Date.now();
              update({ doc, draft: text === saved && !inFlight.current ? undefined : text,
                conflict: conflict && text !== saved });
            }}
          />
        </>
      ) : (
        <>
          <div className="paper-text">
            {doc?.lines.map(line => <div key={line.id} className="paper-line">{line.body || ' '}</div>)}
          </div>
          {dirty && (
            <section role="alert" className="paper-conflict">
              Your edits are unsaved. Copy your draft before leaving.
              <textarea className="field" readOnly aria-label="Unsaved draft" value={draft} />
            </section>
          )}
        </>
      )}
      {!!doc?.earlier && (
        <EarlierCopies uid={uid} share={share.id} count={doc.earlier} owner={share.owner} />
      )}
    </article>
  );
}
