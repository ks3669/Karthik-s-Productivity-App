import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, RefreshCw, X } from 'lucide-react';
import { getActiveUserScopeId } from '../storage/scope';
import { Said } from '../ui/Said';
import { useSay } from '../ui/useSay';
import { explain, groupCopies, isActive, names, rpc, type CopyGroup, type Inbox, type Invitation, type Share } from './api';
import { Combine } from './Combine';
import { Invite } from './Invite';
import { Invited, type Decision } from './Invited';
import { Notices } from './Notices';
import { Ask, Trouble, type Question } from './parts';
import { reconcileSharedNoteCache } from './sharedSearchCache';
import { SharedRows } from './SharedRows';
import { inSentences, useInOrder } from './useInOrder';
import './center.css';

interface Props {
  uid: string;
  invitation: Invitation | null;
  close(): void;
  openNote?(item: Share): void;
}

/** The place of the one question that is not about a row: whether to close the window. */
const CLOSING = 'closing';
const nameOf = (answer: Decision, { title }: Share) => `${answer === 'accept' ? 'Accept' : 'Decline'}: ${title}`;

export default function Center({ uid, invitation, close, openNote }: Props) {
  const say = useSay();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastButton = useRef<Element>(null);
  const currentRequest = useRef(0);
  const [invite, setInvite] = useState(invitation);

  const [inbox, setInbox] = useState<Inbox>();
  const [loading, setLoading] = useState(false);
  // Buttons are not switched off while something is on its way, or the keyboard would lose its place.
  const changes = useInOrder(load, (news) => {
    // Somebody may be about to say yes to "Delete", because the text seemed to be saved.
    ask((now) => (news.some(({ at }) => at === now?.at) ? undefined : now));
    // Without its window the line of the page says it, but never to another account.
    if (!dialog.current && uid === getActiveUserScopeId()) say(inSentences(news));
  });
  const busy = loading || changes.onTheirWay.length > 0;
  const isOnItsWay = (at: string, name?: string) =>
    changes.onTheirWay.some((one) => one.at === at && (!name || one.name === name));
  const [message, notify] = useState('');
  const [error, fail] = useState('');
  const [asked, ask] = useState<Question>();

  // Separate shared copies of the note being shared. Loaded before inviting.
  const [copies, setCopies] = useState<CopyGroup[]>();
  // Copies that everyone has left. Their text may be long out of date.
  const [unused, setUnused] = useState<CopyGroup[]>([]);
  const [fresh, setFresh] = useState(false);
  const [chosen, choose] = useState<CopyGroup>();
  const [combining, setCombining] = useState(!!invitation?.combine);

  const [decision, decide] = useState<{ item: Share; action: Decision }>();
  const [seconds, setSeconds] = useState(5);
  // Nothing is sent while the question stands whether to close the window. After it the seconds begin again.
  const isHeld = asked?.at === CLOSING;
  const submitResponse = useEffectEvent((item: Share, action: Decision) => {
    decide(undefined);
    run(item.id, nameOf(action, item), () =>
      rpc(uid, action, { id: item.id, ...(action === 'accept' ? { names: true } : {}) }));
  });
  useEffect(() => {
    if (!decision || isHeld) return;
    setSeconds(5);
    const tick = setInterval(() => setSeconds((s) => Math.max(1, s - 1)), 1000);
    const timer = setTimeout(() => submitResponse(decision.item, decision.action), 5000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [decision, isHeld]);

  async function findCopies() {
    if (!invitation?.copiesOf) return;
    const ticket = ++currentRequest.current;
    fail('');
    setLoading(true);
    try {
      const { items, notices } = await rpc<Inbox>(uid, 'inbox', { notices: true });
      if (ticket !== currentRequest.current) return;
      // Older servers have no shared documents, so each invitation stays separate.
      const all = groupCopies(invitation.copiesOf(items).filter((item) => item.owner && item.doc));
      const found = all.map((group) => group.filter(isActive)).filter((group): group is CopyGroup => group.length > 0);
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
      if (ticket === currentRequest.current) setLoading(false);
    }
  }

  async function combined(doc: string) {
    // Links made by title become lasting ones.
    for (const item of copies?.flat() ?? []) invite?.onSent?.(item.id);
    setInvite(null);
    const items = await load();
    const item = items?.find((share) => share.doc === doc);
    notify(item ? 'Everyone now shares one copy.' : '');
  }

  /** The list as it is now. Only the newest request counts. */
  async function load(): Promise<Share[] | undefined> {
    const ticket = ++currentRequest.current;
    setLoading(true);
    fail('');
    try {
      const result = await rpc<Inbox>(uid, 'inbox', { notices: true });
      if (ticket !== currentRequest.current) return;
      setInbox(result);
      changes.newListCame();
      void reconcileSharedNoteCache(uid, result.items);
      return result.items;
    } catch (e) {
      if (ticket === currentRequest.current) fail(explain(e));
      return undefined;
    } finally {
      if (ticket === currentRequest.current) setLoading(false);
    }
  }

  // Opening a dialog reads its initial list once. Refreshes are explicit.
  const initialLoad = useEffectEvent(() => {
    if (!invitation) void load();
    else if (invitation.copiesOf) void findCopies();
  });
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    initialLoad();
    return () => element.close();
  }, []);

  // What had the keyboard may be gone after an answer of the server. Then its row has it, wherever that
  // stands now, or the next one, or the name of the window.
  const pressed = useRef<{ row: string; next?: string }>(undefined);
  const checkQuestion = useEffectEvent(() => {
    // A question goes with the row it was about.
    if (asked && !dialog.current?.querySelector('.unfold.is-on > div > .cn-ask')) ask(undefined);
  });
  useLayoutEffect(() => {
    checkQuestion();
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
    if (decision)
      return ask(isHeld ? undefined : {
        at: CLOSING,
        words: 'Cancel your pending response and close?',
        yes: 'Close without answering',
        no: 'Stay here',
        run: () => {
          decide(undefined);
          changes.leave(close);
        }
      });
    changes.leave(back ? () => {
      setInvite(null);
      refresh();
    } : close);
  }

  function refresh() {
    notify('');
    ask(undefined);
    changes.forgetFailed();
    void load();
  }

  /** Does what somebody said yes to, however much is still on its way. */
  function run(at: string, name: string | undefined, send: () => Promise<unknown>, said?: string) {
    notify('');
    // A press on something else takes back a question.
    ask(undefined);
    void changes.add({
      at,
      name,
      send: async () => {
        await send();
        if (said) notify(said);
      }
    });
  }

  function sendInvite(args: object) {
    run('invite', undefined, async () => {
      const id = await rpc<unknown>(uid, 'invite', args);
      if (typeof id === 'string') invite?.onSent?.(id);
      setInvite(null);
    }, 'Invitation sent. You can keep editing the shared version here.');
  }

  function open(item: Share, group: Share[]) {
    changes.leave(() => {
      notify('');
      openNote?.(item);
      for (const one of group) if (one.unread) void rpc(uid, 'seen', { id: one.id }).catch(() => {});
    });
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
      <Invite uid={uid} note={note} joined={chosen} busy={busy} cancel={() => exit()} send={sendInvite} />
    );
  }

  function listView({ items, notices }: Inbox) {
    const requests = items.filter((item) => !item.owner && item.state === 'pending');
    const rest = items.filter((item) => item.owner || item.state !== 'pending');
    return (
      <div className="cn-list fade-in" aria-busy={busy} onClickCapture={(event) => remember(event.target)}>
        {!!notices?.length && (
          <Notices uid={uid} notices={notices} asked={asked} ask={ask} run={run} isOnItsWay={isOnItsWay} />
        )}
        {requests.length > 0 && (
          <>
            <h3 className="section-label">Note invites <span className="count">{requests.length}</span></h3>
            <div className="rows" role="list" aria-label="Note invites">
              {requests.map((item) => {
                const mine = decision?.item.id === item.id ? decision : undefined;
                const sent = (['accept', 'decline'] as const).find((action) => isOnItsWay(item.id, nameOf(action, item)));
                return (
                  <Invited
                    key={item.id}
                    item={item}
                    answer={mine ? { action: mine.action, seconds } : sent && { action: sent }}
                    isWaiting={!!decision && !mine}
                    decide={(action) => {
                      // The question whether to close is about this answer.
                      ask(undefined);
                      decide(action && { item, action });
                    }}
                  />
                );
              })}
            </div>
          </>
        )}
        <h3 className="section-label">Shared notes &amp; replies</h3>
        {rest.length ? (
          <SharedRows
            items={rest}
            isWaiting={!!decision}
            asked={asked}
            ask={ask}
            run={(at, name, action, args) => run(at, name, () => rpc(uid, action, args))}
            isOnItsWay={isOnItsWay}
            open={open}
          />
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
      onClose={({ currentTarget: { open: isBack, isConnected } }) => {
        // Pressed again and again, Escape makes Chrome close the window without asking the page.
        if (!isBack && isConnected) close();
      }}
      onClickCapture={(event) => {
        const button = (event.target as Element).closest('button, summary');
        // The second half of a double click on a button is no wish of its own. A quick finger on two places
        // counts as one too, so it has to be the same button.
        if (event.detail > 1 && button && button === lastButton.current) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        lastButton.current = button;
        // Whoever goes on here does not want to leave any more.
        if (button) changes.stay();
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
              {/* Always there, so a screen reader notices when the word comes. What is being sent shows it in its row. */}
              <span role="status" className={loading ? 'hint' : 'sr-only'}>{busy && 'Updating…'}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Refresh notifications"
                title="Refresh notifications"
                disabled={!!decision}
                onClick={() => !loading && refresh()}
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
        {changes.failed.length > 0 && <Trouble>{inSentences(changes.failed)}</Trouble>}
        {message && <p className="notice" role="status">{message}</p>}
      </div>
      {invite ? inviteView(invite) : inbox && listView(inbox)}
      <Said />
    </dialog>
  );
}
