import { canLeaveSharedNote } from './core/contributions/workspace';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';
import { AuthProvider } from './core/auth/AuthContext';
import { AuthModal } from './core/auth/AuthModal';
import { OAUTH_CALLBACK_PATH } from './core/auth/oauthClient';
import { VaultBoundary } from './core/crypto/VaultUnlockModal';
import { askForDay, setPendingFocusTask } from './core/bridge/playgroundBridge';
import { ThemeProvider, type AppView } from './core/theme/ThemeContext';
import { AppShell } from './app/AppShell';
import { arriveOnPage, leavePage, turnPage } from './core/ui/glide';
import {
  afterSteps, closeLeaves, followHistory, forgetClosed, layAgain, leaveLeaves, openLeaf, openLeaves, useDrawnLeaves, type Leaf
} from './core/ui/leaves';
import { scrollPageToTop } from './core/ui/ScrollPlace';
import { Leaves } from './app/Leaves';
import { SharesReminders, useSharedReminders } from './app/SharedReminders';
import { KeepsHomeLine, useHomeLine } from './app/KeepsHomeLine';
import { ErrorBoundary } from './core/ui/ErrorBoundary';
import { loadMotion } from './core/ui/motionStart';
import { askAgain } from './core/utils/askAgain';
import { PAGES, loadPalette, pageOf, prefetchFrom } from './app/prefetch';
import { useFound } from './app/useFound';
import { addDays } from './domain/reminders/occurrence';
import { toIsoDate } from './domain/reminders/schedule';
import { HomePage } from './features/home';
import type { FocusCardProps } from './features/pomodoro';
import { PomodoroProvider, usePomodoroContext } from './features/pomodoro/provider';
import { AlertToastStack, ReminderAlertsProvider } from './features/reminders/alerts';

/** Only words under the mouse, so the first file of the app goes without them. Without this one there are none. */
const TooltipLayer = lazy(() =>
  askAgain(() => import('./core/ui/TooltipLayer')).then((m) => ({ default: m.TooltipLayer }), () => ({ default: () => null }))
);
/** Out of the first file as well: nobody searches before the page is there. */
const CommandPalette = lazy(() => loadPalette().then((m) => ({ default: m.CommandPalette })));
const PomodoroPage = pageOf(PAGES.pomodoro, (m) => m.PomodoroPage);
const RemindersPage = pageOf(PAGES.reminder, (m) => m.RemindersPage);
const FocusCard = lazy<ComponentType<FocusCardProps>>(() =>
  import('./features/pomodoro').then((m) => ({ default: m.FocusCard }), () => ({ default: FocusCardMissing }))
);
const NotesPage = pageOf(PAGES.notes, (m) => m.NotesPage);
const FinancePage = pageOf(PAGES.finance, (m) => m.FinancePage);
const AccountSettingsPage = pageOf(PAGES.settings, (m) => m.AccountSettingsPage);
const AboutPage = pageOf(PAGES.about, (m) => m.AboutPage);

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
  'calendar',
  'pomodoro',
  'reminder',
  'notes',
  'finance',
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

/**
 * Home, and on any page what lies open on it. They share the reminders. Those stay for as long as the page does, so
 * that an "Undo" in the quiet line still works after the part it was pressed in has closed.
 */
function HomeAndLeaves({ view, onNavigate }: { view: AppView; onNavigate: (view: AppView) => void }) {
  const hasLeaves = useDrawnLeaves().length > 0;
  const [usedOn, setUsedOn] = useState<AppView | null>(null);
  if (hasLeaves && usedOn !== view) setUsedOn(view);
  const { durations } = usePomodoroContext();
  if (view !== 'home' && !hasLeaves && usedOn !== view) return null;
  return (
    <SharesReminders>
      {view === 'home' && <Home onNavigate={onNavigate} />}
      {hasLeaves && <Leaves focusMinutes={durations.focus} onNavigate={onNavigate} />}
    </SharesReminders>
  );
}

function Home({ onNavigate }: { onNavigate: (view: AppView) => void }) {
  const { reminders, card } = useSharedReminders();
  const found = useFound();
  const typed = useHomeLine();
  return (
    <HomePage
      reminders={reminders}
      card={card}
      onPlanTomorrow={() => {
        askForDay(toIsoDate(addDays(reminders.now, 1)));
        onNavigate('calendar');
      }}
      onAbout={() => onNavigate('about')}
      onNavigate={onNavigate}
      found={found}
      typed={typed}
    />
  );
}

/** The search comes when it is asked for, and then stays, so that it can fade away. */
function OnceAsked({ isAsked, children }: { isAsked: boolean; children: ReactNode }) {
  const [wasAsked, setWasAsked] = useState(isAsked);
  if (isAsked && !wasAsked) setWasAsked(true);
  return wasAsked && <Suspense fallback={null}>{children}</Suspense>;
}

/** A page that was open, with what lay open on it when somebody went on. */
interface Visit {
  view: AppView;
  leaves: readonly Leaf[];
}

export function App() {
  const [navHistory, setNavHistory] = useState<{ stack: Visit[]; index: number }>(() => ({
    stack: [{ view: parseViewFromHash(), leaves: [] }],
    index: 0
  }));
  const [paletteOpen, setPaletteOpen] = useState(false);

  const view = navHistory.stack[navHistory.index]?.view ?? 'home';
  const canGoBack = navHistory.index > 0;
  const canGoForward = navHistory.index < navHistory.stack.length - 1;

  const syncUrlHash = useCallback((target: AppView, pushHash: boolean) => {
    if (!pushHash) return;
    const nextHash = target === 'home' ? '' : `#${target}`;
    afterSteps(() => {
      if (window.location.hash !== nextHash) window.history.pushState(null, '', nextHash || window.location.pathname);
    });
  }, []);

  const navigateTo = useCallback(
    (nextView: AppView, pushHash = true) => {
      if (nextView !== 'notes' && !canLeaveSharedNote()) {
        if (!pushHash) syncUrlHash('notes', true);
        return;
      }
      const target: AppView = VALID_VIEWS.has(nextView) ? nextView : 'home';
      const go = () => {
        const leaves = openLeaves();
        if (target !== view) leavePage();
        // Pressed again, a place shows itself, without what lay open on it.
        else if (pushHash) closeLeaves();
        if (target !== view) {
          // Back and forward in the browser bring their own.
          if (pushHash) leaveLeaves();
          else forgetClosed();
        }
        setNavHistory((prev) => {
          const cur = prev.stack[prev.index];
          if (!cur || cur.view === target) return prev;
          const before = [...prev.stack.slice(0, prev.index), pushHash ? { ...cur, leaves } : cur];
          const nextStack = [...before, { view: target, leaves: [] }].slice(-25);
          return { stack: nextStack, index: nextStack.length - 1 };
        });
        syncUrlHash(target, pushHash);
      };
      if (pushHash) turnPage(go, target === 'home' ? undefined : PAGES[target]);
      else go();
    },
    [syncUrlHash, view]
  );

  /** To the page before or after this one, with what lay open on it. */
  const step = useCallback((by: number) => {
    const next = navHistory.stack[navHistory.index + by];
    if (!next || !canLeaveSharedNote()) return;
    leavePage();
    leaveLeaves();
    setNavHistory((prev) => ({ ...prev, index: prev.index + by }));
    syncUrlHash(next.view, true);
    if (next.leaves.length) layAgain(next.leaves);
  }, [navHistory, syncUrlHash]);
  const goBack = useCallback(() => step(-1), [step]);
  const goForward = useCallback(() => step(1), [step]);

  useEffect(followHistory, []);

  useEffect(() => {
    const follow = () => navigateTo(parseViewFromHash(), false);
    // The browser says first that somebody went back, and a moment later that the page is another one. What lay open on
    // a page comes back with the first, so the page does too. Else Safari shows it on the page that is being left.
    window.addEventListener('popstate', follow);
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('popstate', follow);
      window.removeEventListener('hashchange', follow);
    };
  }, [navigateTo]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // The browser keeps its own windows on top of everything, so the palette would open out of sight.
        if (!document.querySelector('dialog[open]')) setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const [first] = useState(view);
  useEffect(() => prefetchFrom(first), [first]);

  // The other pages name their own tab: the timer shows the time left, Notes its recycle bin.
  useEffect(() => {
    if (view === 'home') document.title = 'Productivity Hub';
    if (view === 'settings') document.title = 'Settings · Productivity Hub';
  }, [view]);

  return (
    <LazyMotion features={loadMotion} strict>
      <MotionConfig reducedMotion="user">
        <ThemeProvider activeView={view}>
          <AuthProvider>
            <VaultBoundary>
            <PomodoroProvider>
              <ReminderAlertsProvider onOpenReminders={() => navigateTo('reminder')}>
                <AlertToastStack onOpenReminders={() => navigateTo('reminder')} />
                <AuthModal />
                <Suspense fallback={null}><TooltipLayer /></Suspense>
              <OnceAsked isAsked={paletteOpen}>
                <CommandPalette
                  open={paletteOpen}
                  onClose={() => setPaletteOpen(false)}
                  onNavigate={(v) => navigateTo(v)}
                />
              </OnceAsked>
              <KeepsHomeLine>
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
                    <HomeAndLeaves view={view} onNavigate={navigateTo} />
                    {view === 'settings' && (
                      <AccountSettingsPage onBackHome={() => navigateTo('home')} />
                    )}
                    {view === 'about' && (
                      <AboutPage onBackHome={() => navigateTo('home')} />
                    )}
                    {view === 'pomodoro' && (
                      <PomodoroPage onOpenNotes={() => navigateTo('notes')} onBackHome={() => navigateTo('home')} />
                    )}
                    {(view === 'reminder' || view === 'calendar') && (
                      <RemindersPage
                        isCalendar={view === 'calendar'}
                        onShow={navigateTo}
                        onLaunchPomodoro={() => navigateTo('pomodoro')}
                        // Features may not use each other, so the app hands over the card with the clock.
                        renderFocusCard={(card) => (
                          <Suspense fallback={null}>
                            <FocusCard {...card} onOpenTimer={() => navigateTo('pomodoro')} />
                          </Suspense>
                        )}
                        onOpenNote={(noteId) => openLeaf('note', noteId)}
                        onOpenNotes={() => navigateTo('notes')}
                      />
                    )}
                    {view === 'notes' && (
                      <NotesPage onOpenReminders={() => navigateTo('reminder')} />
                    )}
                    {view === 'finance' && (
                      <FinancePage onShow={navigateTo} />
                    )}
                    <PageArrived key={view} />
                  </Suspense>
                </AppShell>
              </ErrorBoundary>
              </KeepsHomeLine>
            </ReminderAlertsProvider>
            </PomodoroProvider>
            </VaultBoundary>
          </AuthProvider>
        </ThemeProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
