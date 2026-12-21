import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Bell, ChevronRight } from 'lucide-react';
import { inviteEvent, rpc, type Invitation } from './api';
import './contributions.css';

const Center = lazy(() => import('./Center'));
const Notifications = createContext<{ count: number; open: () => void } | null>(null);

function chime() {
  if (!window.AudioContext) return;
  try {
    const audio = new AudioContext();
    if (audio.state !== 'running') {
      void audio.close();
      return;
    }
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.05, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.42);
    tone.frequency.value = 784;
    tone.connect(gain).connect(audio.destination);
    tone.onended = () => void audio.close();
    tone.start();
    tone.stop(audio.currentTime + 0.44);
  } catch {
    /* Browser audio permissions never block visual notifications. */
  }
}

export function Contributions({ uid, children }: { uid?: string; children?: ReactNode }) {
  const [request, show] = useState<{ uid: string; invitation: Invitation | null }>();
  const [badge, setBadge] = useState({ uid: '', count: 0 });
  const count = badge.uid === uid ? badge.count : 0;
  const visible = !!uid && request?.uid === uid;
  const previous = useRef({ uid: '', count: 0 });
  useEffect(() => {
    show(undefined);
    if (!uid) {
      previous.current = { uid: '', count: 0 };
      setBadge(previous.current);
      return;
    }
    const invite = (event: Event) =>
      show({ uid, invitation: (event as CustomEvent<Invitation>).detail });
    window.addEventListener(inviteEvent, invite);
    return () => window.removeEventListener(inviteEvent, invite);
  }, [uid]);
  useEffect(() => {
    if (!uid || visible) return;
    const account = uid;
    let active = true;
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const next = await rpc<number>(account, 'count');
        if (!active) return;
        const old = previous.current.uid === account ? previous.current.count : 0;
        if (next > old) chime();
        if (next !== old || previous.current.uid !== account) {
          previous.current = { uid: account, count: next };
          setBadge(previous.current);
        }
      } catch {
        /* Opening Notifications exposes a retryable error. */
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 120000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [uid, visible]);
  return (
    <Notifications.Provider
      value={uid ? { count, open: () => show({ uid, invitation: null }) } : null}
    >
      {children}
      {visible && request && (
        <Suspense fallback={<span role="status">Opening…</span>}>
          <Center
            key={uid}
            uid={uid}
            invitation={request.invitation}
            close={() => show(undefined)}
          />
        </Suspense>
      )}
    </Notifications.Provider>
  );
}

export function NotificationButton({ placement }: { placement: 'home' | 'sidebar' | 'header' }) {
  const inbox = useContext(Notifications);
  if (!inbox || (placement === 'home' && !inbox.count)) return null;
  const { count, open } = inbox;
  const badge = count > 0 && (
    <b className="cn-count" role="status">
      {count}
    </b>
  );
  if (placement === 'home')
    return (
      <button className="cn-home" onClick={open}>
        <Bell size={18} />
        <strong>Notifications</strong>
        {badge}
        <span>Note invites &amp; replies</span>
        <ChevronRight size={17} />
      </button>
    );
  return (
    <button
      className={placement === 'sidebar' ? 'ws-nav-item cn-sidebar' : 'ws-header-icon-btn cn-bell'}
      aria-label={'Notifications, ' + count + ' unread'}
      title="Notifications"
      onClick={open}
    >
      <span className="ws-nav-item-left">
        <Bell size={16} />
        {placement === 'sidebar' && <span>Notifications</span>}
      </span>
      {badge}
    </button>
  );
}
