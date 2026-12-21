import { canLeaveSharedNote } from './core/contributions/workspace';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig } from 'motion/react';
import { AuthProvider } from './core/auth/AuthContext';
import { AuthModal } from './core/auth/AuthModal';
import { setPendingHighlightTarget } from './core/bridge/playgroundBridge';
import { ThemeProvider, type AppView } from './core/theme/ThemeContext';
import { AppShell } from './app/AppShell';
import { CommandPalette } from './app/CommandPalette';
import { ErrorBoundary } from './core/ui/ErrorBoundary';
import { SnowfallLayer } from './core/ui/SnowfallLayer';
import { TooltipLayer } from './core/ui/TooltipLayer';
import { prefetchAllIdle, prefetchService } from './app/prefetch';
import { HomePage } from './features/home';
import { PomodoroProvider } from './features/pomodoro/provider';
import { AlertToastStack, ReminderAlertsProvider } from './features/reminders/alerts';

const loadMotionFeatures = () => import('./core/ui/motionFeatures').then((m) => m.default);

const PomodoroPage = lazy(() =>
  import('./features/pomodoro').then((m) => ({ default: m.PomodoroPage }))
);
const RemindersPage = lazy(() =>
  import('./features/reminders').then((m) => ({ default: m.RemindersPage }))
);
const NotesPage = lazy(() =>
  import('./features/notes').then((m) => ({ default: m.NotesPage }))
);
const AccountSettingsPage = lazy(() =>
  import('./features/settings/AccountSettingsPage').then((m) => ({ default: m.AccountSettingsPage }))
);
const GmailImportPage = lazy(() =>
  import('./features/gmail/GmailImportPage').then((m) => ({ default: m.GmailImportPage }))
);
const AboutPage = lazy(() =>
  import('./features/about/AboutPage').then((m) => ({ default: m.AboutPage }))
);

const VALID_VIEWS = new Set<AppView>([
  'home',
  'pomodoro',
  'reminder',
  'notes',
  'settings',
  'gmail',
  'about'
]);

function parseViewFromHash(): AppView {
  const raw = window.location.hash.replace(/^#/, '') as AppView;
  return VALID_VIEWS.has(raw) ? raw : 'home';
}

function ViewFallback() {
  return (
    <div className="py-12 text-center text-sm font-medium opacity-75">
      Loading workspace...
    </div>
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
      setNavHistory((prev) => {
        const cur = prev.stack[prev.index];
        if (cur === target) return prev;
        const nextStack = [...prev.stack.slice(0, prev.index + 1), target].slice(-25);
        return { stack: nextStack, index: nextStack.length - 1 };
      });
      syncUrlHash(target, pushHash);
    },
    [syncUrlHash]
  );

  const goBack = useCallback(() => {
    if (!canLeaveSharedNote()) return;
    setNavHistory((prev) => {
      if (prev.index <= 0) return prev;
      const nextIndex = prev.index - 1;
      syncUrlHash(prev.stack[nextIndex], true);
      return { ...prev, index: nextIndex };
    });
  }, [syncUrlHash]);

  const goForward = useCallback(() => {
    if (!canLeaveSharedNote()) return;
    setNavHistory((prev) => {
      if (prev.index >= prev.stack.length - 1) return prev;
      const nextIndex = prev.index + 1;
      syncUrlHash(prev.stack[nextIndex], true);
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

  useEffect(() => {
    if (view === 'home') {
      document.title = 'Productivity Hub';
    }
  }, [view]);

  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <ThemeProvider activeView={view}>
          <SnowfallLayer activeView={view} />
          <AuthProvider>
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
                >
                  <Suspense fallback={<ViewFallback />}>
                    <AnimatePresence mode="wait">
                      {view === 'home' && (
                        <HomePage
                          prefetchService={prefetchService}
                          key="home"
                          onSelect={(service) => navigateTo(service)}
                          onOpenPalette={() => setPaletteOpen(true)}
                          onOpenSettings={() => navigateTo('settings')}
                        />
                      )}
                      {view === 'settings' && (
                        <AccountSettingsPage
                          key="settings"
                          onBackHome={() => navigateTo('home')}
                        />
                      )}
                      {view === 'gmail' && (
                        <GmailImportPage
                          key="gmail"
                          onBackHome={() => navigateTo('home')}
                          onOpenReminders={() => navigateTo('reminder')}
                        />
                      )}
                      {view === 'about' && (
                        <AboutPage key="about" onBackHome={() => navigateTo('home')} />
                      )}
                      {view === 'pomodoro' && (
                        <PomodoroPage
                          key="pomodoro"
                          onBackHome={() => navigateTo('home')}
                          onOpenNotes={() => navigateTo('notes')}
                        />
                      )}
                      {view === 'reminder' && (
                        <RemindersPage
                          key="reminder"
                          onBackHome={() => navigateTo('home')}
                          onLaunchPomodoro={() => navigateTo('pomodoro')}
                          onOpenNote={(noteId) => {
                            setPendingHighlightTarget('notes', noteId);
                            navigateTo('notes');
                          }}
                        />
                      )}
                      {view === 'notes' && (
                        <NotesPage
                          key="notes"
                          onBackHome={() => navigateTo('home')}
                          onOpenReminders={() => navigateTo('reminder')}
                        />
                      )}
                    </AnimatePresence>
                  </Suspense>
                </AppShell>
              </ErrorBoundary>
            </ReminderAlertsProvider>
          </PomodoroProvider>
          </AuthProvider>
        </ThemeProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
