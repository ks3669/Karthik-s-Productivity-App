import { type PhotoCache, SharedWorkspace, canLeaveSharedNote } from './workspace';
import type { Share } from './api';
import { refreshSharedNotesForSearch } from './sharedSearchCache';
import { recordSharedJump } from '../diary/bridge';
import { recordedNews } from '../diary/sharing';
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  useState,
  useMemo,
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

export function Contributions({
  uid,
  children,
  inNotes,
  goNotes,
}: {
  uid?: string;
  children?: ReactNode;
  inNotes?: boolean;
  goNotes?: () => void;
}) {
  const [page, setPage] = useState<{ uid: string; note: Share }>();
  const [original, setOriginal] = useState<{ uid: string; id: string }>();
  const photos = useMemo<PhotoCache>(() => new Map(), [uid]);
  const [refresh, bump] = useState(0);
  useEffect(() => {
    if (inNotes) return;
    setPage(undefined);
    setOriginal(undefined);
  }, [inNotes]);
  useEffect(() => {
    setPage(undefined);
    setOriginal(undefined);
  }, [uid]);
  function closeCenter() {
    show(undefined);
    bump((n) => n + 1);
  }
  function openNote(note?: Share) {
    if (!uid || !canLeaveSharedNote()) return;
    recordSharedJump(note?.id, visible);
    if (note) goNotes?.();
    setPage(note ? { uid, note } : undefined);
    setOriginal(undefined);
    closeCenter();
  }
  function openOriginal(id: string) {
    if (!uid || !canLeaveSharedNote()) return;
    recordSharedJump(id, true);
    goNotes?.();
    setPage(undefined);
    setOriginal({ uid, id });
    closeCenter();
  }
  function endSharing(id?: string) {
    if (!uid) return;
    setPage(undefined);
    setOriginal(id ? { uid, id } : undefined);
    // Say why the note just changed.
    show({ uid, invitation: null });
  }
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
        const next = await rpc<number>(account, 'count', { notices: true });
        if (!active) return;
        const old = previous.current.uid === account ? previous.current.count : 0;
        if (next > old) chime();
        // Something changed while the app was open, so search must not wait for it.
        if (next > old && previous.current.uid === account) void refreshSharedNotesForSearch(true);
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
    let timer: ReturnType<typeof setInterval> | undefined;
    let windowFocused =
      typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const isPaused = () => document.hidden || !windowFocused;
    const stopTimer = () => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    const startTimer = () => {
      if (timer || isPaused()) return;
      timer = setInterval(refresh, 120000);
    };
    const onVisibility = () => {
      if (isPaused()) {
        stopTimer();
      } else {
        void refresh();
        startTimer();
      }
    };
    const onBlur = () => {
      windowFocused = false;
      stopTimer();
    };
    const onFocus = () => {
      windowFocused = true;
      onVisibility();
    };
    void refresh();
    startTimer();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [uid, visible]);
  return (
    <Notifications.Provider
      value={uid ? { count, open: recordedNews(count, () => show({ uid, invitation: null })) } : null}
    >
      <SharedWorkspace.Provider
        value={
          uid
            ? {
                uid,
                page: page?.uid === uid ? page.note : undefined,
                openNote,
                openOriginal,
                endSharing,
                original: original?.uid === uid ? original : undefined,
                refresh: refresh + count,
                photos,
              }
            : null
        }
      >
        {children}
      </SharedWorkspace.Provider>
      {visible && request && (
        <Suspense fallback={<span role="status" className="cn-opening">Opening…</span>}>
          <Center
            key={uid}
            uid={uid}
            invitation={request.invitation}
            close={closeCenter}
            openNote={openNote}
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
      <button type="button" className="notice cn-home" onClick={open}>
        <Bell size={16} aria-hidden="true" />
        <span>New about your shared notes</span>
        {badge}
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    );
  return (
    <button
      type="button"
      className={placement === 'sidebar' ? 'ws-nav-item cn-sidebar' : 'icon-btn cn-bell'}
      aria-label={'Notifications, ' + count + ' unread'}
      title={placement === 'header' ? 'Notifications' : undefined}
      onClick={open}
    >
      <Bell size={placement === 'sidebar' ? 16 : 18} aria-hidden="true" />
      {placement === 'sidebar' && <span className="ws-nav-text">Notifications</span>}
      {badge}
    </button>
  );
}
