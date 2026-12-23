import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, RefreshCw, X } from 'lucide-react';
import { explain, groupCopies, isActive, names, roleLabel, rpc, type Inbox, type Invitation, type Share } from './api';
import { Combine } from './Combine';
import { Invite } from './Invite';
import { Notices } from './Notices';
import { reconcileSharedNoteCache } from './sharedSearchCache';

interface Props {
  uid: string;
  invitation: Invitation | null;
  close(): void;
  openNote?(item: Share): void;
}
const labels = {
  pending: 'Awaiting reply',
  accepted: 'Accepted',
  revoked: 'Access removed',
  declined: 'Declined',
  left: 'Left the note',
};

export default function Center({ uid, invitation, close, openNote }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const currentRequest = useRef(0);
  const [invite, setInvite] = useState(invitation);

  const [inbox, setInbox] = useState<Inbox>();
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');

  const [error, fail] = useState('');

  // Separate shared copies of the note being shared. Loaded before inviting.
  const [copies, setCopies] = useState<Share[][]>();
  // Copies that everyone has left. Their text may be long out of date.
  const [unused, setUnused] = useState<Share[][]>([]);
  const [fresh, setFresh] = useState(false);
  const [chosen, choose] = useState<Share[]>();
  const [combining, setCombining] = useState(!!invitation?.combine);

  const [decision, decide] = useState<{ id: string; action: 'accept' | 'decline' }>();
  const [seconds, setSeconds] = useState(5);
  useEffect(() => {
    if (!decision) return;
    setSeconds(5);
    const tick = setInterval(() => setSeconds((s) => Math.max(1, s - 1)), 1000);
    const timer = setTimeout(() => {
      decide(undefined);
      void refresh(decision.action, {
        id: decision.id, ...(decision.action === 'accept' ? { names: true } : {}),
      });
    }, 5000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [decision]);

  async function findCopies() {
    const ticket = ++currentRequest.current;
    fail('');
    setBusy(true);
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
      if (ticket === currentRequest.current) setBusy(false);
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
    setBusy(true);
    fail('');
    notify('');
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
      if (ticket === currentRequest.current) setBusy(false);
    }
  }

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    if (!invitation) void refresh();
    else if (invitation.copiesOf) void findCopies();
    return () => element.close();
  }, []);

  function exit(back = false) {
    if (busy) return;
    if (decision && !confirm('Cancel your pending response and close?')) return;
    if (!back) return close();

    setInvite(null);

    void refresh();
  }

  function card(item: Share) {
    const pending = !item.owner && item.state === 'pending';
    const active = item.state === 'accepted';
    const run = (action: string, extra = {}) => void refresh(action, { id: item.id, ...extra });
    return (
      <fieldset key={item.id} className="cn-card" disabled={!!decision && decision.id !== item.id}>
        <h3>
          {item.title}
          {item.unread && <strong className="cn-new">New</strong>}
        </h3>
        <p>
          <bdi>@{item.name}</bdi> · {pending ? 'Invited you' : labels[item.state]} ·{' '}
          {roleLabel(item.access)}
        </p>
        {pending && item.people !== undefined && (
          <p>
            {item.people >= 2 && `${item.people} people are on this note. `}
            Everyone on this note can see your username and picture if you accept.
          </p>
        )}
        <div className="cn-row">
          {decision?.id === item.id ? (
            <>
              <span role="status">
                {decision.action === 'accept' ? 'Accepting' : 'Declining'} in {seconds}s
              </span>
              <button className="btn" onClick={() => decide(undefined)}>
                Undo
              </button>
            </>
          ) : pending ? (
            <>
              <button
                className="btn btn-primary"
                onClick={() => decide({ id: item.id, action: 'accept' })}
              >
                Accept
              </button>
              <button className="btn btn-ghost" onClick={() => decide({ id: item.id, action: 'decline' })}>
                Decline
              </button>
            </>
          ) : (
            <>
              {(active || item.owner) && (
                <button
                  className="btn"
                  onClick={() => {
                    notify('');
                    openNote?.(item);
                    if (item.unread) void rpc(uid, 'seen', { id: item.id }).catch(() => {});
                  }}
                >
                  Open note
                </button>
              )}
              {item.unread && <button className="btn btn-ghost" onClick={() => run('seen')}>Mark read</button>}
              {item.owner && active && (
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    if (
                      item.access === 'write' ||
                      confirm('Allow this person to edit and delete shared lines?')
                    )
                      run('permission', { access: item.access === 'read' ? 'write' : 'read' });
                  }}
                >
                  {item.access === 'read' ? 'Allow editing' : 'Make view only'}
                </button>
              )}
              {item.owner && (active || item.state === 'pending') && (
                <button
                  className="btn btn-ghost"
                  onClick={() => confirm('End access to this shared version?') && run('revoke')}
                >
                  {active ? 'Stop sharing' : 'Cancel invite'}
                </button>
              )}
              {!item.owner && active && (
                <button
                  className="btn btn-ghost"
                  onClick={() => confirm('Leave this note and lose access?') && run('leave')}
                >
                  Leave
                </button>
              )}
              {item.owner && !active && item.state !== 'pending' && (
                <button
                  className="btn btn-ghost"
                  onClick={() =>
                    confirm(
                      'Permanently delete the shared version? Your original stays private.',
                    ) && run('delete')
                  }
                >
                  Delete shared version
                </button>
              )}
            </>
          )}
        </div>
      </fieldset>
    );
  }

  // One card per shared copy, with a row for each person on it.
  function sharedCard(group: Share[]) {
    const first = group.find((item) => item.state === 'accepted') ?? group[0];
    return (
      <fieldset key={first.doc} className="cn-card" disabled={!!decision}>
        <h3>
          {first.title}
          {group.some((item) => item.unread) && <strong className="cn-new">New</strong>}
        </h3>
        <ul className="cn-people">
          {group.map((item) => {
            const active = item.state === 'accepted';
            const run = (action: string, extra = {}) => void refresh(action, { id: item.id, ...extra });
            return (
              <li key={item.id} className="cn-row">
                <span className="cn-who">
                  <bdi>@{item.name}</bdi> · {labels[item.state]}
                  {(active || item.state === 'pending') && ' · ' + roleLabel(item.access)}
                </span>
                <div className="cn-acts">
                  {item.unread && (
                    <button
                      className="btn btn-ghost"
                      aria-label={`Mark reply from @${item.name} as read`}
                      onClick={() => run('seen')}
                    >
                      Mark read
                    </button>
                  )}
                  {active && (
                    <button
                      className="btn btn-ghost"
                      aria-label={item.access === 'read' ? `Allow @${item.name} to edit` : `Make @${item.name} a viewer`}
                      onClick={() => {
                        if (item.access === 'write' || confirm(`Allow @${item.name} to edit and delete shared lines?`))
                          run('permission', { access: item.access === 'read' ? 'write' : 'read' });
                      }}
                    >
                      {item.access === 'read' ? 'Allow editing' : 'Make view only'}
                    </button>
                  )}
                  {(active || item.state === 'pending') ? (
                    <button
                      className="btn btn-ghost"
                      aria-label={active ? `Stop sharing with @${item.name}` : `Cancel invite to @${item.name}`}
                      onClick={() => confirm(`End access for @${item.name}? Other people keep theirs.`) && run('revoke')}
                    >
                      {active ? 'Stop sharing' : 'Cancel invite'}
                    </button>
                  ) : group.length > 1 && (
                    <button
                      className="btn btn-ghost"
                      aria-label={`Remove @${item.name} from this list`}
                      onClick={() => run('delete')}
                    >
                      Remove from list
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="cn-row">
          <button className="btn" onClick={() => {
            notify('');
            openNote?.(first);
            for (const item of group) if (item.unread) void rpc(uid, 'seen', { id: item.id }).catch(() => {});
          }}>Open note</button>
          <button className="btn btn-ghost" onClick={() =>
            confirm('Permanently delete the shared copy and its earlier copies for everyone? Your original stays private.') &&
            void refresh('delete_all', { id: first.id })
          }>Delete shared copy</button>
        </div>
      </fieldset>
    );
  }

  const requests = inbox?.items.filter((i) => !i.owner && i.state === 'pending') || [];
  const rest = inbox?.items.filter((i) => i.owner || i.state !== 'pending') || [];
  const restCards = () => groupCopies(rest).map((group) =>
    group[0].owner && group[0].doc ? sharedCard(group) : group.map(card));
  function inviteView(note: Invitation) {
    if (note.copiesOf && !copies)
      return error ? <button className="btn" onClick={() => void findCopies()}>Retry</button> : <p role="status">Checking who has this note…</p>;
    if (combining && copies)
      return <Combine uid={uid} copies={copies} source={note.source} done={(doc) => void combined(doc)}
        recheck={() => void findCopies()} cancel={() => exit()} />;
    if (copies && copies.length > 1 && !chosen)
      return (
        <div className="cn-choices">
          <p>This note has {copies.length} separate shared copies. People on one do not see changes in another.</p>
          <button className="btn btn-lg btn-primary" onClick={() => setCombining(true)}>Combine into one copy</button>
          <p>Or invite someone to just one of them:</p>
          {copies.map((group) => (
            <button className="btn btn-lg" key={group[0].doc} onClick={() => choose(group)}>
              Copy with {names(group)}
            </button>
          ))}
        </div>
      );
    if (copies && !copies.length && unused.length && !chosen && !fresh)
      return (
        <div className="cn-choices">
          <p>Nobody is on the shared copy of this note any more. Its text may be out of date.</p>
          <button className="btn btn-lg btn-primary" onClick={() => setFresh(true)}>Share my current note</button>
          {unused.map((group) => (
            <button className="btn btn-lg" key={group[0].doc} onClick={() => choose(group)}>
              Use the old copy from {names(group)}
            </button>
          ))}
        </div>
      );
    return (
      <Invite uid={uid} note={note} joined={chosen} busy={busy} cancel={() => exit()}
        send={(args) => void refresh('invite', args)} />
    );
  }
  return (
    <dialog
      className="dialog cn-panel"
      ref={dialog}
      aria-label="Notifications"
      onCancel={(event) => {
        event.preventDefault();
        exit();
      }}
    >
      <header className="cn-head">
        {invite && (
          <button
            className="icon-btn"
            aria-label="Back to Notifications"
            title="Back to Notifications"
            onClick={() => exit(true)}
          >
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
        )}
        <h2 className="dialog-title">{!invite ? 'Notifications' : combining ? 'Combine shared copies' : 'Invite to note'}</h2>
        {!invite && (
          <button
            className="icon-btn"
            aria-label="Refresh notifications"
            title="Refresh notifications"
            disabled={busy || !!decision}
            onClick={() => void refresh()}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        )}
        <button
          className="icon-btn"
          aria-label="Close notifications"
          title="Close notifications"
          onClick={() => exit()}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      {error && <p className="notice is-error" role="alert">{error}</p>}
      {message && <p className="notice" role="status">{message}</p>}
      {invite ? (
        inviteView(invite)
      ) : (
        <fieldset disabled={busy}>
          {busy && <p role="status">Updating…</p>}
          {inbox && (
            <>
              {!!inbox.notices?.length && (
                <Notices uid={uid} notices={inbox.notices} done={async (ids, text) => {
                  if (await refresh('notice_done', { ids }) && text) notify(text);
                }} />
              )}
              {requests.length > 0 && (
                <>
                  <h3 className="section-label">Note invites ({requests.length})</h3>
                  {requests.map(card)}
                </>
              )}
              <h3 className="section-label">Shared notes &amp; replies</h3>
              {rest.length ? (
                restCards()
              ) : (
                <p>Open a note and choose Invite to send your first invitation.</p>
              )}
            </>
          )}
        </fieldset>
      )}
    </dialog>
  );
}
