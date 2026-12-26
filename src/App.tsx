import { canLeaveSharedNote } from './core/contributions/workspace';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ComponentType } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { AuthProvider } from './core/auth/AuthContext';
import { AuthModal } from './core/auth/AuthModal';
import { OAUTH_CALLBACK_PATH } from './core/auth/oauthClient';
import { VaultBoundary } from './core/crypto/VaultUnlockModal';
import { setPendingFocusTask, setPendingHighlightTarget } from './core/bridge/playgroundBridge';
import { ThemeProvider, type AppView } from './core/theme/ThemeContext';
import { AppShell } from './app/AppShell';
import { arriveOnPage, leavePage } from './core/ui/glide';
import { scrollPageToTop } from './core/ui/ScrollPlace';
import { CommandPalette } from './app/CommandPalette';
import { HomeWithReminders } from './app/HomeWithReminders';
import { ErrorBoundary } from './core/ui/ErrorBoundary';
import { TooltipLayer } from './core/ui/TooltipLayer';
import { prefetchAllIdle, prefetchService } from './app/prefetch';
import type { FocusCardProps } from './features/pomodoro';
import { PomodoroProvider, usePomodoroContext } from './features/pomodoro/provider';
import { AlertToastStack, ReminderAlertsProvider } from './features/reminders/alerts';

const loadMotionFeatures = () => import('./core/ui/motionFeatures').then((m) => m.default);

const PomodoroPage = lazy(() =>
  import('./features/pomodoro').then((m) => ({ default: m.PomodoroPage }))
);
const RemindersPage = lazy(() =>
  import('./features/reminders').then((m) => ({ default: m.RemindersPage }))
);
const FocusCard = lazy<ComponentType<FocusCardProps>>(() =>
  import('./features/pomodoro').then((m) => ({ default: m.FocusCard }), () => ({ default: FocusCardMissing }))
);
const NotesPage = lazy(() =>
  import('./features/notes').then((m) => ({ default: m.NotesPage }))
);
const AccountSettingsPage = lazy(() =>
  import('./features/settings/AccountSettingsPage').then((m) => ({ default: m.AccountSettingsPage }))
);
const AboutPage = lazy(() =>
  import('./features/about/AboutPage').then((m) => ({ default: m.AboutPage }))
);

/**
 * The card could not be loaded, for example without a network. The list of reminders must not go down with it,
 * so "Focus" then goes to the page of the timer, as it did before there was a card.
 */
function FocusCardMissing({ asked, onOpenTimer }: FocusCardProps) {
  const open = useRef(onOpenTimer);
  open.current = onOpenTimer;
  useEffect(() => {
    if (!asked) return;
    setPendingFocusTask(asked.title);
    open.current();
  }, [asked]);
  return null;
}

const VALID_VIEWS = new Set<AppView>([
  'home',
  'pomodoro',
  'reminder',
  'notes',
  'settings',
  'about'
]);

function parseViewFromHash(): AppView {
  const { hash, pathname, search } = window.location;
  // Our pages are only a name. Anything with a value came with a link and does not stay in the address.
  // `link-init.js` has done this already, except when it did not arrive or the page was open before.
  if (hash.includes('=') && pathname !== OAUTH_CALLBACK_PATH) {
    window.history.replaceState(window.history.state, '', pathname + search);
  }
  const raw = hash.replace(/^#/, '') as AppView;
  return VALID_VIEWS.has(raw) ? raw : 'home';
}

/** Says so only when it takes a moment. Most pages are there before anybody could read it. */
function ViewFallback() {
  return (
    <div className="empty ws-waiting">Loading…</div>
  );
}

/**
 * Stands before a page, so the page starts at its top, and a field in it that takes the keyboard still
 * comes into sight after that. The other way round, somebody would write in a field far below the screen.
 */
function PageStarts() {
  useLayoutEffect(scrollPageToTop, []);
  return null;
}

/** Stands behind a page, so it speaks up when the page is really there, also when it had to be loaded. */
function PageArrived() {
  useLayoutEffect(arriveOnPage, []);
  return null;
}

/** Home shows the focus timer. Features may not use each other, so the app hands over what Home says about it. */
function HomeWithTimer(props: Omit<ComponentProps<typeof HomeWithReminders>, 'timer'>) {
  const timer = usePomodoroContext();
  return (
    <HomeWithReminders
      {...props}
      timer={{
        timeLeft: timer.isRunning ? timer.formattedTime : undefined,
        minutesToday: timer.todayFocusMinutes,
        task: timer.taskLabel,
        rounds: timer.completedFocusSessions,
        minutes: timer.durations.focus
      }}
    />
  );
}

export function App() {
  const [navHistory, setNavHistory] = useState<{ stack: AppView[]; index: number }>(() => {
    const initial = parseViewFromHash();
    return { stack: [initial], index: 0 };
  });
  const [paletteOpen, setPaletteOpen] = useState(false);

  const view = navHistory.stack[navHistory.index] ?? 'home';
  const canGoBack = navHistory.index > 0;
  const canGoForward = navHistory.index < navHistory.stack.length - 1;

  const syncUrlHash = useCallback((target: AppView, pushHash: boolean) => {
    if (!pushHash) return;
    const nextHash = target === 'home' ? '' : `#${target}`;
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, '', nextHash || window.location.pathname);
    }
  }, []);

  const navigateTo = useCallback(
    (nextView: AppView, pushHash = true) => {
      if (nextView !== 'notes' && !canLeaveSharedNote()) {
        if (!pushHash) syncUrlHash('notes', true);
        return;
      }
      const target: AppView = VALID_VIEWS.has(nextView) ? nextView : 'home';
      if (target !== view) leavePage();
      setNavHistory((prev) => {
        const cur = prev.stack[prev.index];
        if (cur === target) return prev;
        const nextStack = [...prev.stack.slice(0, prev.index + 1), target].slice(-25);
        return { stack: nextStack, index: nextStack.length - 1 };
      });
      syncUrlHash(target, pushHash);
    },
    [syncUrlHash, view]
  );

  const goBack = useCallback(() => {
    if (!canLeaveSharedNote()) return;
    leavePage();
    setNavHistory((prev) => {
      if (prev.index <= 0) return prev;
      const nextIndex = prev.index - 1;
      const next = prev.stack[nextIndex];
      if (!next) return prev;
      syncUrlHash(next, true);
      return { ...prev, index: nextIndex };
    });
  }, [syncUrlHash]);

  const goForward = useCallback(() => {
    if (!canLeaveSharedNote()) return;
    leavePage();
    setNavHistory((prev) => {
      if (prev.index >= prev.stack.length - 1) return prev;
      const nextIndex = prev.index + 1;
      const next = prev.stack[nextIndex];
      if (!next) return prev;
      syncUrlHash(next, true);
      return { ...prev, index: nextIndex };
    });
  }, [syncUrlHash]);

  useEffect(() => {
    const onHashChange = () => {
      navigateTo(parseViewFromHash(), false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [navigateTo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return prefetchAllIdle();
  }, []);

  // The other pages name their own tab: the timer shows the time left, Notes its recycle bin.
  useEffect(() => {
    if (view === 'home') document.title = 'Productivity Hub';
    if (view === 'settings') document.title = 'Settings · Productivity Hub';
  }, [view]);

  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <ThemeProvider activeView={view}>
          <AuthProvider>
            <VaultBoundary>
            <PomodoroProvider>
              <ReminderAlertsProvider onOpenReminders={() => navigateTo('reminder')}>
                <AlertToastStack onOpenReminders={() => navigateTo('reminder')} />
                <AuthModal />
                <TooltipLayer />
              <CommandPalette
                open={paletteOpen}
                onClose={() => setPaletteOpen(false)}
                onNavigate={(v) => navigateTo(v)}
              />
              <ErrorBoundary onResetHome={() => navigateTo('home')}>
                <AppShell
                  activeView={view}
                  canGoBack={canGoBack}
                  canGoForward={canGoForward}
                  onBack={goBack}
                  onForward={goForward}
                  onNavigate={(v) => navigateTo(v)}
                  onSearch={() => setPaletteOpen(true)}
                >
                  <Suspense fallback={<ViewFallback />}>
                    <PageStarts key={`top of ${view}`} />
                    {view === 'home' && (
                      <HomeWithTimer
                        prefetchService={prefetchService}
                        onSelect={(service) => navigateTo(service)}
                        onOpenPalette={() => setPaletteOpen(true)}
                      />
                    )}
                    {view === 'settings' && (
                      <AccountSettingsPage onBackHome={() => navigateTo('home')} />
                    )}
                    {view === 'about' && (
                      <AboutPage onBackHome={() => navigateTo('home')} />
                    )}
                    {view === 'pomodoro' && (
                      <PomodoroPage onOpenNotes={() => navigateTo('notes')} />
                    )}
                    {view === 'reminder' && (
                      <RemindersPage
                        onLaunchPomodoro={() => navigateTo('pomodoro')}
                        // Features may not use each other, so the app hands over the card with the clock.
                        renderFocusCard={(card) => (
                          <Suspense fallback={null}>
                            <FocusCard {...card} onOpenTimer={() => navigateTo('pomodoro')} />
                          </Suspense>
                        )}
                        onOpenNote={(noteId) => {
                          setPendingHighlightTarget('notes', noteId);
                          navigateTo('notes');
                        }}
                        onOpenNotes={() => navigateTo('notes')}
                      />
                    )}
                    {view === 'notes' && (
                      <NotesPage onOpenReminders={() => navigateTo('reminder')} />
                    )}
                    <PageArrived key={view} />
                  </Suspense>
                </AppShell>
              </ErrorBoundary>
            </ReminderAlertsProvider>
            </PomodoroProvider>
            </VaultBoundary>
          </AuthProvider>
        </ThemeProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
