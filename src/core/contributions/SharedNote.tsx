import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useAuth } from '../auth/AuthContext';
import { AccountAvatar, Avatar } from '../avatar/Avatar';
import { defaultAvatar, validAvatar } from '../avatar/avatarModel';
import { PageHeader } from '../ui/PageHeader';
import { getActiveUserScopeId } from '../storage/scope';
import { ScrollPlace } from '../ui/ScrollPlace';
import { explain, mergeSnapshot, roleLabel, rpc, type Inbox, type Share, type Snapshot } from './api';
import { BothVersions } from './BothVersions';
import { documentText, hasChanges, mergeDraft, planDocument, wholeText } from './document';
import { DocumentEditor } from './DocumentEditor';
import { EarlierCopies } from './EarlierCopies';
import { Trouble } from './parts';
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

type Session = {
  /** The newest text from the server. */
  doc?: Snapshot;
  /** What is in the field, once somebody has typed there. */
  draft?: string;
  /** The text the draft was written on, as long as `doc` is another one. */
  start?: string;
  conflict?: boolean;
};
type Reply = (Snapshot & { saved?: boolean }) | { unchanged: true };
/** A text on its way to the server: what was saved before, what was in the field, and what should be saved. */
type Sent = { revision: number; before: string; field: string; text: string };

/** The draft together with what others have saved. Null when both changed the same words. */
function join({ doc, draft, start }: Session) {
  const saved = documentText(doc?.lines ?? []);
  if (draft === undefined) return saved;
  return start === undefined ? wholeText(draft) : mergeDraft(start, wholeText(draft), saved);
}

function isSaved(session: Session) {
  const { doc, draft, start } = session;
  return draft === undefined || (doc ? join(session) === documentText(doc.lines) : draft === start);
}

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
  const onItsWay = useRef<'look' | 'save' | undefined>(undefined);
  const sent = useRef<Sent[]>([]);
  const nextTry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const closing = useRef(false);
  const sequence = useRef(0);
  const lastChange = useRef(Date.now());
  const { doc, draft, conflict } = session;
  const canEdit = !!doc && (share.owner || doc.access === 'write');
  const edit = canEdit && editing;
  const saved = documentText(doc?.lines ?? []);
  const value = draft ?? saved;
  const dirty = !isSaved(session);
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

  /** What the server does not have yet, if it can be sent. */
  function unsent() {
    const { doc, draft, conflict } = current.current;
    if (!doc || draft === undefined || conflict || !(share.owner || doc.access === 'write')) return undefined;
    const before = documentText(doc.lines), text = join(current.current);
    if (text === null || text === before) return undefined;
    const { patch } = planDocument(doc.lines, text);
    return patch && { patch, sent: { revision: doc.revision, before, field: draft, text } };
  }

  /** Brings a text from the server and the words in the field together. */
  function take(next: Snapshot) {
    const { doc, draft, start, conflict } = current.current;
    const before = documentText(doc?.lines ?? []), remote = documentText(next.lines);
    const field = draft ?? start ?? before;
    // The answer to a save can get lost. What I sent did arrive when all of its changes are in this text.
    const arrived = sent.current.filter((one) => hasChanges(one.before, one.text, remote));
    const last = arrived.find((one) => one.text === remote) ?? arrived.at(-1);
    sent.current = sent.current.filter((one) => one.revision >= next.revision);
    const from = wholeText(last?.field ?? start ?? before), text = wholeText(field);
    // Two different versions wait for the answer of the person. Two equal ones need no question.
    const joined = conflict && text !== remote ? null : mergeDraft(from, text, remote);
    // Drawn at once: a letter typed into the old text would look as if I had deleted what is new in it.
    flushSync(() => {
      if (joined === null) update({ doc: next, draft: field, conflict: true });
      // A new text in the field would break off the word that the keyboard is still putting together.
      else if (composing.current && joined !== field) update({ doc: next, draft: field, start: from });
      else update({ doc: next, draft: joined === remote ? undefined : joined });
    });
  }

  /** Shows what others saved while the keyboard was still putting a word together. A save on its way does this too. */
  function settle() {
    const { doc, start } = current.current;
    if (doc && start !== undefined && !composing.current && onItsWay.current !== 'save') take(doc);
  }

  async function sync(tries = 0) {
    // One save at a time. A look makes room for it, and comes only while somebody is looking.
    if (onItsWay.current === 'save') return;
    clearTimeout(nextTry.current);
    const next = unsent();
    if (!next && (onItsWay.current || document.hidden)) return setBusy(false);
    const { doc } = current.current;
    const ticket = ++sequence.current;
    let isUrgent = false;
    onItsWay.current = next ? 'save' : 'look';
    if (next) {
      setBusy(true);
      sent.current.push(next.sent);
    }
    try {
      const reply = await rpc<Reply>(uid, next ? 'document' : 'open', {
        id: share.id, revision: doc?.revision, lines: next?.patch,
        // Whose picture is already here. Someone unnamed may get one later.
        known: doc ? doc.people?.filter((person) => person.name).map((person) => person.key) : [],
      }, { keepalive: !!next });
      if (ticket !== sequence.current) return;
      warn('');
      if ('unchanged' in reply) return settle();
      const news = mergeSnapshot(doc, reply);
      lastChange.current = Date.now();
      take(news);
      if (news.state === 'accepted') {
        void upsertSharedNoteBodyCache(uid, { ...share, state: news.state, access: news.access }, documentText(news.lines));
      } else {
        void removeSharedNoteCache(uid, share.id);
      }
      if (closing.current && isSaved(current.current)) setEditing(false);
      if (!unsent()) closing.current = false;
      // Somebody else was faster, "Done" waits for it, or nobody is here for the next turn.
      else isUrgent = !reply.saved || closing.current || document.hidden || !document.hasFocus();
    } catch (error) {
      // While nobody is looking there is nobody to tell. Coming back sends it again.
      if (ticket !== sequence.current || document.hidden) return;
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
      closing.current = false;
      const { doc: last, draft, start = documentText(last?.lines ?? []), conflict } = current.current;
      update(draft === undefined ? {} : { draft, start, conflict });
    } finally {
      if (ticket === sequence.current) {
        onItsWay.current = undefined;
        if (!isUrgent || tries > 5) setBusy(false);
        else if (!tries || document.hidden) void sync(tries + 1);
        // Others who write now are trying again as well, so not all in the same moment.
        else nextTry.current = setTimeout(() => void sync(tries + 1), Math.random() * Math.min(2000, 150 * 2 ** tries));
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
        const { doc, draft } = current.current;
        const isWaiting = doc ? !!unsent() : draft !== undefined;
        if (isPaused() || (!isWaiting && now - lastChange.current > 60000 && now - lastPoll < 30000)) return;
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
    const sendNow = () => {
      if (unsent()) void sync();
    };
    const resume = () => {
      if (isPaused()) {
        stopPolling();
        sendNow();
        return;
      }
      lastPoll = Date.now();
      void sync();
      startPolling();
    };
    const onVisibility = () => {
      if (!document.hidden) {
        // A phone may have cut off what was on its way, and tells nobody. The server takes only one of the two.
        sequence.current++;
        onItsWay.current = undefined;
        setBusy(false);
      }
      resume();
    };
    const onBlur = () => {
      windowFocused = false;
      resume();
    };
    const onFocus = () => {
      windowFocused = true;
      resume();
    };
    startPolling();
    document.addEventListener('visibilitychange', onVisibility);
    // At `pagehide` it can be too late: when the page is loaded again, Chrome sometimes drops what starts only then.
    window.addEventListener('beforeunload', sendNow);
    window.addEventListener('pagehide', sendNow);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      sequence.current++;
      onItsWay.current = undefined;
      clearTimeout(nextTry.current);
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', sendNow);
      window.removeEventListener('pagehide', sendNow);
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
      // After signing out nobody is here any more who could save these words.
      if (uid !== getActiveUserScopeId()) return;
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
              className={`btn cn-primary${edit ? ' btn-primary' : ''}`}
              disabled={busy || conflict || !!plan?.error || !!connection}
              onClick={() => {
                lastChange.current = Date.now();
                closing.current = edit && dirty;
                if (closing.current) void sync();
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
        <aside className="paper-version" aria-label="Note version">
          <span>
            This is the shared version, not your private original.
            {original?.deleted && ' Your original is in the Recycle Bin.'}
          </span>
          {original && !original.deleted && (
            <button type="button" className="btn plain is-strong" onClick={original.open}>
              See original version
            </button>
          )}
        </aside>
      )}
      {connection && <Trouble retry={() => void sync()}>{connection}</Trouble>}
      {!doc && !connection && <p className="hint paper-opening">Opening note…</p>}
      {doc?.told === false && (
        <aside className="notice" aria-label="Who sees your name">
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
              <span>
                <bdi>{person.name ? '@' + person.name : 'Another guest'}</bdi> · {roleLabel(person.role)}
                {person.state === 'pending' && ' · Awaiting reply'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {doc && !people && (
        <div className="paper-people">
          <span className={edit ? 'mine' : ''}>
            <AccountAvatar uid={uid} />
            <span>@{user?.username} · {share.owner ? 'Owner' : canEdit ? 'Editor' : 'Viewer'}</span>
          </span>
          {doc.state === 'accepted' && (
            <span className={edit ? 'theirs' : ''}>
              <Avatar
                value={validAvatar(doc.avatar) ? doc.avatar : defaultAvatar(doc.peer)}
                size={22}
              />
              <span>
                <bdi>@{share.name}</bdi> ·{' '}
                {!share.owner ? 'Owner' : doc.access === 'write' ? 'Editor' : 'Viewer'}
              </span>
            </span>
          )}
        </div>
      )}
      {edit && doc ? (
        <>
          <p className="hint paper-hint fade-in" id="paper-hint">Color shows who last edited each line.</p>
          {plan?.error && <Trouble>{plan.error}</Trouble>}
          {conflict && (
            <BothVersions
              saved={saved}
              revision={doc.revision}
              isTooLong={!!plan?.error}
              takeSaved={() => update({ doc })}
              keepDraft={() => {
                // The saved text that was looked at, and what the draft says by now.
                update({ doc, draft: current.current.draft });
                void sync();
              }}
            />
          )}
          <DocumentEditor
            lines={doc.lines}
            people={people}
            patch={plan?.patch}
            value={value}
            onCompose={active => {
              composing.current = active;
              // The last letters can come right after the end of a word.
              if (!active) setTimeout(settle);
            }}
            onChange={text => {
              lastChange.current = Date.now();
              const now = current.current;
              update({ ...now, draft: text, conflict: now.conflict && text !== documentText(now.doc?.lines ?? []) });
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
              <strong>Your edits are unsaved. Copy your draft before leaving.</strong>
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
