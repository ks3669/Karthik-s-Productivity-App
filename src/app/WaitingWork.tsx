import { useEffect, useState } from 'react';
import { useAuth } from '../core/auth/AuthContext';
import { takeLostWork } from '../core/storage/accountStore';
import { hasWaitingWork } from '../core/storage/leftovers';
import { Notice } from '../core/ui/Notice';

/** Tells people that unsent account changes are safe when they cannot be shown yet. */
export function WaitingWork() {
  const { status, openAuthModal } = useAuth();
  const [waiting, setWaiting] = useState(false);
  const [lost, setLost] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  // Without a connection the app cannot tell whether someone is still signed in.
  const [startedOffline] = useState(!online);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    let current = true;
    setWaiting(false);
    if (status !== 'loading' && takeLostWork()) setLost(true);
    if (status === 'guest') void hasWaitingWork().then((found) => { if (current) setWaiting(found); }, () => {});
    return () => { current = false; };
  }, [status]);

  if (lost) {
    return (
      <Notice role="alert" className="ws-notice" onClose={() => setLost(false)}>
        The account was closed in this tab before its latest changes could be saved. Check your recent work.
      </Notice>
    );
  }
  if (!waiting) return null;
  return (
    <Notice
      className="ws-notice"
      onClose={() => setWaiting(false)}
      actions={
        online && (
          <button
            type="button"
            className="btn"
            onClick={() => (startedOffline ? window.location.reload() : openAuthModal('signin'))}
          >
            {startedOffline ? 'Open my account' : 'Sign in'}
          </button>
        )
      }
    >
      Changes from an account are saved on this device, encrypted, but not uploaded yet.
      {online
        ? ' Sign in to it within 30 days to keep them. If that account was deleted, they can no longer be opened, and this device removes them after 30 days.'
        : ' Connect to the internet to see them.'}
    </Notice>
  );
}
