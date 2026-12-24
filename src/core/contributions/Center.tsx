import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, RefreshCw, X } from 'lucide-react';
import { Said } from '../ui/Said';
import { explain, groupCopies, isActive, names, rpc, type Inbox, type Invitation, type Share } from './api';
import { Combine } from './Combine';
import { Invite } from './Invite';
import { Invited, type Decision } from './Invited';
import { Notices } from './Notices';
import { Ask, Trouble, type Question } from './parts';
import { reconcileSharedNoteCache } from './sharedSearchCache';
import { SharedRows } from './SharedRows';
import './center.css';

interface Props {
  uid: string;
  invitation: Invitation | null;
  close(): void;
  openNote?(item: Share): void;
}

/** The place of the one question that is not about a row: whether to close the window. */
const CLOSING = 'closing';

export default function Center({ uid, invitation, close, openNote }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const currentRequest = useRef(0);
  const [invite, setInvite] = useState(invitation);

  const [inbox, setInbox] = useState<Inbox>();
  const [busy, setBusy] = useState(false);
  // One thing at a time. Buttons are not switched off for that, or the keyboard would lose its place.
  const working = useRef(false);
  const work = (on: boolean) => {
    working.current = on;
    setBusy(on);
  };
  const [message, notify] = useState('');
  const [error, fail] = useState('');
  const [asked, ask] = useState<Question>();

  // Separate shared copies of the note being shared. Loaded before inviting.
  const [copies, setCopies] = useState<Share[][]>();
  // Copies that everyone has left. Their text may be long out of date.
  const [unused, setUnused] = useState<Share[][]>([]);
  const [fresh, setFresh] = useState(false);
  const [chosen, choose] = useState<Share[]>();
  const [combining, setCombining] = useState(!!invitation?.combine);

  const [decision, decide] = useState<{ id: string; action: Decision; isSent?: boolean }>();
  const [seconds, setSeconds] = useState(5);
  // Nothing is sent while the question stands whether to close the window. After it the seconds begin again.
  const isHeld = asked?.at === CLOSING;
  useEffect(() => {
    if (!decision || decision.isSent || isHeld) return;
    setSeconds(5);
    const tick = setInterval(() => setSeconds((s) => Math.max(1, s - 1)), 1000);
    const timer = setTimeout(() => {
      decide({ ...decision, isSent: true });
      void refresh(decision.action, {
        id: decision.id, ...(decision.action === 'accept' ? { names: true } : {}),
      }).then(() => decide(undefined));
    }, 5000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [decision, isHeld]);

  async function findCopies() {
    const ticket = ++currentRequest.current;
    fail('');
    work(true);
    try {
      const { items, notices } = await rpc<Inbox>(uid, 'inbox', { notices: true });
      if (ticket !== currentRequest.current) return;
      // Older servers have no shared documents, so each invitation stays separate.
      const all = groupCopies(invitation!.copiesOf!(items).filter((item) => item.owner && item.doc));
      const found = all.map((group) => group.filter(isActive)).filter((group) => group.length);
      setUnused(all.filter((group) => !group.some(isActive)));
      if (combining && found.length < 2) {
        // Another device got there first, or the copies are gone.
        setInvite(null);
        setInbox({ items, notices });
        return;
      }
      setCopies(found);
      choose(found.length === 1 ? found[0] : undefined);
    } catch (e) {
      if (ticket === currentRequest.current) fail(explain(e));
    } finally {
      if (ticket === currentRequest.current) work(false);
    }
  }

  async function combined(doc: string) {
    // Links made by title become lasting ones.
    for (const item of copies?.flat() ?? []) invite?.onSent?.(item.id);
    setInvite(null);
    const items = await refresh();
    const item = items?.find((share) => share.doc === doc);
    notify(item ? 'Everyone now shares one copy.' : '');
  }

  async function refresh(action?: string, args?: object) {
    const ticket = ++currentRequest.current;
    work(true);
    fail('');
    notify('');
    // The list may be another one in a moment, and a question is about the one that is there now.
    ask(undefined);
    try {
      if (action) {
        const result = await rpc<unknown>(uid, action, args);
        if (action === 'invite') {
          if (typeof result === 'string') invite?.onSent?.(result);
          setInvite(null);
          notify('Invitation sent. You can keep editing the shared version here.');
        }
      }
      const result = await rpc<Inbox>(uid, 'inbox', { notices: true });
      if (ticket === currentRequest.current) {
        setInbox(result);
        void reconcileSharedNoteCache(uid, result.items);
        return result.items;
      }
    } catch (e) {
      if (ticket === currentRequest.current) fail(explain(e));
    } finally {
      if (ticket === currentRequest.current) work(false);
    }
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (!invitation) void refresh();
    else if (invitation.copiesOf) void findCopies();
    return () => element.close();
  }, []);

  // What had the keyboard may be gone after an answer of the server. Then its row has it, wherever that
  // stands now, or the next one, or the name of the window.
  const pressed = useRef<{ row: string; next?: string }>(undefined);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (at && at !== document.body && at !== dialog.current) return;
    const { row, next } = pressed.current ?? {};
    const rows = [...(dialog.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
    const found = rows.find((one) => one.dataset.row === row) ?? rows.find((one) => one.dataset.row === next);
    (found ?? heading.current)?.focus({ preventScroll: true });
  }, [inbox, invite, decision, copies]);
  const remember = (target: EventTarget) => {
    const row = target instanceof Element ? target.closest<HTMLElement>('[data-row]') : null;
    if (!row) return;
    const rows = [...dialog.current!.querySelectorAll<HTMLElement>('[data-row]')];
    const place = rows.indexOf(row);
    pressed.current = { row: row.dataset.row!, next: (rows[place + 1] ?? rows[place - 1])?.dataset.row };
  };

  function exit(back = false) {
    if (working.current) return;
    if (decision)
      return ask(isHeld ? undefined : {
        at: CLOSING,
        words: 'Cancel your pending response and close?',
        yes: 'Close without answering',
        no: 'Stay here',
        run: () => {
          decide(undefined);
          close();
        }
      });
    if (!back) return close();

    setInvite(null);

    void refresh();
  }

  function run(action: string, args: object) {
    if (!working.current) void refresh(action, args);
  }

  function open(item: Share, group: Share[]) {
    if (working.current) return;
    notify('');
    openNote?.(item);
    for (const one of group) if (one.unread) void rpc(uid, 'seen', { id: one.id }).catch(() => {});
  }

  function inviteView(note: Invitation) {
    if (note.copiesOf && !copies) return !error && <p role="status">Checking who has this note…</p>;
    if (combining && copies)
      return <Combine uid={uid} copies={copies} source={note.source} done={(doc) => void combined(doc)}
        recheck={() => void findCopies()} cancel={() => exit()} />;
    if (copies && copies.length > 1 && !chosen)
      return (
        <div className="cn-choices">
          <p>This note has {copies.length} separate shared copies. People on one do not see changes in another.</p>
          <button type="button" className="btn btn-primary" onClick={() => setCombining(true)}>Combine into one copy</button>
          <p>Or invite someone to just one of them:</p>
          {copies.map((group) => (
            <button type="button" className="btn" key={group[0].doc} onClick={() => choose(group)}>
              Copy with {names(group)}
            </button>
          ))}
        </div>
      );
    if (copies && !copies.length && unused.length && !chosen && !fresh)
      return (
        <div className="cn-choices">
          <p>Nobody is on the shared copy of this note any more. Its text may be out of date.</p>
          <button type="button" className="btn btn-primary" onClick={() => setFresh(true)}>Share my current note</button>
          {unused.map((group) => (
            <button type="button" className="btn" key={group[0].doc} onClick={() => choose(group)}>
              Use the old copy from {names(group)}
            </button>
          ))}
        </div>
      );
    return (
      <Invite uid={uid} note={note} joined={chosen} busy={busy} cancel={() => exit()}
        send={(args) => run('invite', args)} />
    );
  }

  function listView({ items, notices }: Inbox) {
    const requests = items.filter((item) => !item.owner && item.state === 'pending');
    const rest = items.filter((item) => item.owner || item.state !== 'pending');
    return (
      <div className="cn-list fade-in" aria-busy={busy} onClickCapture={(event) => remember(event.target)}>
        {!!notices?.length && (
          <Notices uid={uid} notices={notices} working={working} asked={asked} ask={ask} done={async (ids, text) => {
            if (await refresh('notice_done', { ids }) && text) notify(text);
          }} />
        )}
        {requests.length > 0 && (
          <>
            <h3 className="section-label">Note invites <span className="count">{requests.length}</span></h3>
            <div className="rows" role="list" aria-label="Note invites">
              {requests.map((item) => {
                const mine = decision?.id === item.id ? decision : undefined;
                return (
                  <Invited
                    key={item.id}
                    item={item}
                    answer={mine && { action: mine.action, seconds, isSent: !!mine.isSent }}
                    isWaiting={!!decision && !mine}
                    decide={(action) => {
                      if (working.current) return;
                      // The question whether to close is about this answer.
                      ask(undefined);
                      decide(action && { id: item.id, action });
                    }}
                  />
                );
              })}
            </div>
          </>
        )}
        <h3 className="section-label">Shared notes &amp; replies</h3>
        {rest.length ? (
          <SharedRows items={rest} isWaiting={!!decision} asked={asked} ask={ask} run={run} open={open} />
        ) : (
          <p>Open a note and choose Invite to send your first invitation.</p>
        )}
      </div>
    );
  }

  return (
    <dialog
      className="dialog cn-panel"
      ref={dialog}
      aria-label="Notifications"
      onCancel={(event) => {
        event.preventDefault();
        // Escape first takes back a question.
        if (asked) ask(undefined);
        else exit();
      }}
    >
      {/* It stays in sight in a long list, and so does what went wrong. */}
      <div className="cn-top">
        <header className="cn-head">
          {invite && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Back to Notifications"
              title="Back to Notifications"
              onClick={() => exit(true)}
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
          )}
          <h2 ref={heading} tabIndex={-1} className="dialog-title">
            {!invite ? 'Notifications' : combining ? 'Combine shared copies' : 'Invite to note'}
          </h2>
          {!invite && (
            <>
              {/* Always there, so a screen reader notices when the word comes. */}
              <span role="status" className="hint">{busy && 'Updating…'}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Refresh notifications"
                title="Refresh notifications"
                disabled={!!decision}
                onClick={() => !working.current && void refresh()}
              >
                <RefreshCw size={15} aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Close notifications"
            data-tooltip="Close"
            onClick={() => exit()}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </header>
        <Ask asked={asked} at={CLOSING} close={() => ask(undefined)} far />
        {error && (
          <Trouble retry={invite?.copiesOf && !copies ? () => void findCopies() : undefined}>{error}</Trouble>
        )}
        {message && <p className="notice" role="status">{message}</p>}
      </div>
      {invite ? inviteView(invite) : inbox && listView(inbox)}
      <Said />
    </dialog>
  );
}
