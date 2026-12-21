import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw, Bell, X } from 'lucide-react';
import { explain, rpc, type Inbox, type Invitation, type Share } from './api';
import { Invite } from './Invite';
import { SharedNote } from './SharedNote';

interface Props {
  uid: string;
  invitation: Invitation | null;
  close(): void;
}
const labels = {
  pending: 'Awaiting reply',
  accepted: 'Accepted',
  revoked: 'Access removed',
  declined: 'Declined',
  left: 'Left the note',
};

export default function Center({ uid, invitation, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const currentRequest = useRef(0);
  const [invite, setInvite] = useState(invitation);
  const [selected, select] = useState<Share>();
  const [inbox, setInbox] = useState<Inbox>();
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');
  const [dirty, setDirty] = useState(false);
  const [error, fail] = useState('');

  const [decision, decide] = useState<{ id: string; action: 'accept' | 'decline' }>();
  const [seconds, setSeconds] = useState(5);
  useEffect(() => {
    if (!decision) return;
    setSeconds(5);
    const tick = setInterval(() => setSeconds((s) => Math.max(1, s - 1)), 1000);
    const timer = setTimeout(() => {
      decide(undefined);
      void refresh(decision.action, { id: decision.id });
    }, 5000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [decision]);

  async function refresh(action?: string, args?: object) {
    const ticket = ++currentRequest.current;
    setBusy(true);
    fail('');
    notify('');
    try {
      if (action) {
        await rpc(uid, action, args);
        if (action === 'invite') {
          setInvite(null);
          notify('Invitation sent. You can keep editing the shared version here.');
        }
      }
      const result = await rpc<Inbox>(uid, 'inbox');
      if (ticket === currentRequest.current) setInbox(result);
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
    return () => element.close();
  }, []);

  function exit(back = false) {
    if (busy || (dirty && !window.confirm('Discard your unsaved line?'))) return;
    if (decision && !confirm('Cancel your pending response and close?')) return;
    if (!back) return close();
    select(undefined);
    setInvite(null);
    setDirty(false);
    void refresh();
  }

  function card(item: Share) {
    const pending = !item.owner && item.state === 'pending';
    const active = item.state === 'accepted';
    const run = (action: string, extra = {}) => void refresh(action, { id: item.id, ...extra });
    return (
      <fieldset key={item.id} className="cn-card" disabled={!!decision && decision.id !== item.id}>
        <div className="cn-row">
          <h3>{item.title}</h3>
          {item.unread && <strong className="cn-new">New</strong>}
        </div>
        <p>
          <bdi>@{item.name}</bdi> · {pending ? 'Invited you' : labels[item.state]} ·{' '}
          {item.access === 'write' ? 'Editor' : 'Viewer'}
        </p>
        <div className="cn-row">
          {decision?.id === item.id ? (
            <>
              <span role="status">
                {decision.action === 'accept' ? 'Accepting' : 'Declining'} in {seconds}s
              </span>
              <button className="cn-primary" onClick={() => decide(undefined)}>
                Undo
              </button>
            </>
          ) : pending ? (
            <>
              <button
                className="cn-primary"
                onClick={() => decide({ id: item.id, action: 'accept' })}
              >
                Accept
              </button>
              <button onClick={() => decide({ id: item.id, action: 'decline' })}>Decline</button>
            </>
          ) : (
            <>
              {(active || item.owner) && (
                <button
                  className="cn-primary"
                  onClick={() => {
                    notify('');
                    select(item);
                    if (item.unread) void rpc(uid, 'seen', { id: item.id }).catch(() => {});
                  }}
                >
                  Open note
                </button>
              )}
              {item.unread && <button onClick={() => run('seen')}>Mark read</button>}
              {item.owner && active && (
                <button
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
                  onClick={() => confirm('End access to this shared version?') && run('revoke')}
                >
                  {active ? 'Stop sharing' : 'Cancel invite'}
                </button>
              )}
              {!item.owner && active && (
                <button onClick={() => confirm('Leave this note and lose access?') && run('leave')}>
                  Leave
                </button>
              )}
              {item.owner && !active && item.state !== 'pending' && (
                <button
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

  const requests = inbox?.items.filter((i) => !i.owner && i.state === 'pending') || [];
  const rest = inbox?.items.filter((i) => i.owner || i.state !== 'pending') || [];
  return (
    <dialog
      className="cn-panel settings-card"
      ref={dialog}
      aria-label="Notifications"
      onCancel={(event) => {
        event.preventDefault();
        exit();
      }}
    >
      <header className="cn-row">
        {selected || invite ? (
          <button aria-label="Back to Notifications" onClick={() => exit(true)}>
            <ArrowLeft size={17} />
          </button>
        ) : (
          <Bell size={20} />
        )}
        <h2>{invite ? 'Invite to note' : selected ? 'Shared note' : 'Notifications'}</h2>
        {!selected && !invite && (
          <button
            aria-label="Refresh notifications"
            disabled={busy || !!decision}
            onClick={() => void refresh()}
          >
            <RefreshCw size={15} />
          </button>
        )}
        <button aria-label="Close notifications" onClick={() => exit()}>
          <X size={18} />
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {selected ? (
        <SharedNote uid={uid} share={selected} setDirty={setDirty} />
      ) : invite ? (
        <Invite
          uid={uid}
          note={invite}
          busy={busy}
          cancel={() => exit()}
          send={(args) => void refresh('invite', args)}
        />
      ) : (
        <fieldset disabled={busy}>
          {busy && <p role="status">Updating…</p>}
          {inbox && (
            <>
              {requests.length > 0 && (
                <>
                  <h3>Note invites ({requests.length})</h3>
                  {requests.map(card)}
                </>
              )}
              <h3>Shared notes &amp; replies</h3>
              {rest.length ? (
                rest.map(card)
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
