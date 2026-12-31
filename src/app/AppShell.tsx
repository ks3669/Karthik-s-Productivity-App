import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  House,
  LogIn,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Sun,
  X
} from 'lucide-react';
import { AccountNotice } from '../core/auth/AccountNotice';
import { AuthBadge } from '../core/auth/AuthBadge';
import { useAuth } from '../core/auth/AuthContext';
import { AccountAvatar } from '../core/avatar/Avatar';
import { Contributions, NotificationButton } from '../core/contributions/Contributions';
import { colourBrowserBar, useAppTheme, type AppView } from '../core/theme/ThemeContext';
import {
  WORKSPACE_SERVICE_AREAS,
  WORKSPACE_SERVICE_ICONS,
  WORKSPACE_SERVICE_LABELS,
  WORKSPACE_SERVICE_MOBILE_LABELS,
  WORKSPACE_SERVICE_ORDER
} from '../core/theme/workspaceServices';
import { FindSign } from '../core/ui/FindSign';
import { arriveOnPage, leavePage } from '../core/ui/glide';
import { LeafPlaces } from '../core/ui/LeafPlaces';
import { useLeaves, type LeafKind } from '../core/ui/leaves';
import { HeaderSlotProvider } from '../core/ui/PageHeader';
import { Said } from '../core/ui/Said';
import { SEARCH_KEYS } from '../core/ui/searchKeys';
import { switchOffBehind } from '../core/ui/useFocusTrap';
import { useSidebar } from '../core/ui/useSidebar';
import { useEmailReview } from '../features/gmail/useEmailReview';
import { usePomodoroContext } from '../features/pomodoro/provider';
import { AccountButton } from './AccountButton';
import { MobileDock } from './MobileDock';
import { holdNewVersion } from './newVersion';
import { prefetchService } from './prefetch';
import { WaitingWork } from './WaitingWork';
import './shell.css';

/** Only decoration, and off for most people. So it loads when it is on, and without it nothing is missing. */
const SnowfallLayer = lazy(() =>
  import('../core/ui/SnowfallLayer').then((m) => ({ default: m.SnowfallLayer }), () => ({ default: () => null }))
);

interface AppShellProps {
  activeView: AppView;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  onNavigate: (view: AppView) => void;
  onSearch: () => void;
  children: ReactNode;
}

interface NavEntry {
  id: AppView;
  label: string;
  mobileLabel: string;
  icon: typeof House;
  area?: string;
}

const WORKSPACE_NAV: NavEntry[] = [
  { id: 'home', label: 'Home', mobileLabel: 'Home', icon: House },
  ...WORKSPACE_SERVICE_ORDER.map((id) => ({
    id,
    label: WORKSPACE_SERVICE_LABELS[id],
    mobileLabel: WORKSPACE_SERVICE_MOBILE_LABELS[id],
    icon: WORKSPACE_SERVICE_ICONS[id],
    area: WORKSPACE_SERVICE_AREAS[id]
  }))
];

/** How each page is called on the way back to it. */
const PAGE_NAMES: Record<AppView, string> = { ...WORKSPACE_SERVICE_LABELS, home: 'Home', settings: 'Settings', about: 'About' };
/** What lies open belongs to one of the places, wherever it was opened. That one is lit in the menu. */
const PLACE_OF: Record<LeafKind, AppView> = { today: 'reminder', start: 'reminder', reminder: 'reminder', note: 'notes', day: 'calendar' };

function useLitPlace(page: AppView): AppView {
  const top = useLeaves().at(-1);
  return top ? PLACE_OF[top.kind] : page;
}

function BrandMark() {
  return (
    <svg className="ws-brand-mark" width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
      <rect x="9" y="1.5" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
      <rect x="1.5" y="9" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M9.5 11.75L11.25 13.5L14.5 9.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Light or dark with one press: in the menu of a computer, in the top line when that menu is away, and on Home in the top
 * line of a phone or tablet. It keeps its place on the page, so the keyboard stays on it.
 */
function ModeButton({ placement }: { placement: 'sidebar' | 'header' }) {
  const { mode, switchMode } = useAppTheme();
  const name = mode === 'dark' ? 'Light mode' : 'Dark mode';
  const Icon = mode === 'dark' ? Sun : Moon;
  const inSidebar = placement === 'sidebar';
  return (
    <button
      type="button"
      className={inSidebar ? 'ws-nav-item ws-mode' : 'icon-btn ws-mode-sign'}
      title={inSidebar ? undefined : name}
      aria-label={name}
      onClick={switchMode}
    >
      <Icon size={inSidebar ? 16 : 18} aria-hidden="true" />
      {inSidebar && <span className="ws-nav-text">{name}</span>}
    </button>
  );
}

type Sidebar = ReturnType<typeof useSidebar>;

function WorkspaceMenu({
  sidebar, activeView, onNavigate, onSearch, auth, pendingGmailCount, timeLeft, syncIssue, chooseMenu
}: Pick<AppShellProps, 'activeView' | 'onNavigate' | 'onSearch'> & {
  sidebar: Sidebar;
  auth: ReturnType<typeof useAuth>;
  pendingGmailCount: number;
  timeLeft?: string;
  syncIssue: boolean;
  chooseMenu: Sidebar['choose'];
}) {
  const { status, user, openAuthModal } = auth;
  const { pinned, mode } = sidebar;
  const hidden = mode === 'hidden';
  return (
    <aside
      id="workspace-navigation"
      ref={sidebar.panel}
      className="ws-sidebar"
      aria-label="Workspace navigation"
      onClick={(event) => {
        if ((event.target as Element).closest('.ws-nav-item:not(.ws-mode), .ws-brand')) sidebar.setOpen(false);
      }}
    >
      <div className="ws-brand-row">
        <button type="button" onClick={() => onNavigate('home')} className="ws-brand" aria-label="Home">
          <BrandMark />
          <span className="ws-nav-text">Productivity Hub</span>
        </button>
        <button
          type="button"
          className="icon-btn ws-side-btn"
          title={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}
          aria-label={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}
          onClick={() => chooseMenu(pinned ? 'auto' : 'pinned')}
        >
          {pinned ? <PanelLeftClose size={16} aria-hidden="true" /> : <PanelLeft size={16} aria-hidden="true" />}
        </button>
        {!pinned && (
          <button
            type="button"
            className="icon-btn ws-side-btn"
            title={hidden ? 'Close' : 'Hide sidebar'}
            aria-label={hidden ? 'Close sidebar' : 'Hide sidebar'}
            onClick={() => (hidden ? sidebar.close() : chooseMenu('hidden'))}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>

      <nav className="ws-nav" aria-label="Core tools">
        {WORKSPACE_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-place={item.id}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={`ws-nav-item ${item.area ?? ''}${active ? ' is-active' : ''}`}
              onMouseEnter={() => prefetchService(item.id)}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={16} aria-hidden="true" />
              <span className="ws-nav-text">{item.label}</span>
              {item.id === 'pomodoro' && timeLeft !== undefined && (
                <span className="ws-nav-end is-time tabular-nums">{timeLeft}</span>
              )}
              {item.id === 'reminder' && pendingGmailCount > 0 && (
                <span className="ws-nav-end is-count tabular-nums">{pendingGmailCount}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="ws-sidebar-footer">
        <NotificationButton placement="sidebar" />
        {status === 'guest' && (
          <button type="button" className="ws-nav-item auth-signin-btn" onClick={() => openAuthModal('signin')}>
            <LogIn size={16} aria-hidden="true" />
            <span className="ws-nav-text">Sign in or sign up</span>
          </button>
        )}
        <ModeButton placement="sidebar" />
        <button type="button" className="ws-nav-item" onClick={onSearch} aria-label="Search">
          <FindSign size={16} aria-hidden="true" />
          <span className="ws-nav-text">Search</span>
          <span className="kbd ws-nav-end">{SEARCH_KEYS}</span>
        </button>
        <button
          type="button"
          onMouseEnter={() => prefetchService('settings')}
          onClick={() => onNavigate('settings')}
          aria-label={syncIssue ? 'Settings, sync issue' : 'Settings'}
          aria-current={activeView === 'settings' ? 'page' : undefined}
          className={`ws-nav-item${activeView === 'settings' ? ' is-active' : ''}`}
        >
          {status === 'authenticated' && user ? (
            <AccountAvatar uid={user.id} size={18} />
          ) : (
            <CircleUserRound size={16} aria-hidden="true" />
          )}
          <span className="ws-nav-text">Settings</span>
          {syncIssue && <span className="ws-nav-end is-late">Sync issue</span>}
          {syncIssue && <i className="ws-alert-dot" aria-hidden="true" />}
        </button>
      </div>
    </aside>
  );
}

function WorkspaceHeader({
  sidebar, activeView, account, scrolled, setHeaderSlot, canGoBack, canGoForward, onBack, onForward
}: Pick<AppShellProps, 'activeView' | 'canGoBack' | 'canGoForward' | 'onBack' | 'onForward'> & {
  sidebar: Sidebar;
  /** The button to the account, for the page that has it. */
  account: ReactNode;
  scrolled: boolean;
  setHeaderSlot: (node: HTMLElement | null) => void;
}) {
  const { compact, mode } = sidebar;
  const hidden = !compact && mode === 'hidden';
  return (
    <header className="ws-bar" data-scrolled={scrolled}>
      <div className="ws-bar-start">
        {hidden && (
          <button
            type="button"
            ref={sidebar.trigger}
            className="icon-btn"
            aria-controls="workspace-navigation"
            aria-expanded={sidebar.opened}
            aria-label="Open sidebar"
            title="Open sidebar"
            onClick={() => sidebar.setOpen(true)}
          >
            <PanelLeft size={17} aria-hidden="true" />
          </button>
        )}
        {!compact && (
          <div className="ws-history" role="group" aria-label="Navigation history">
            <button type="button" disabled={!canGoBack} onClick={onBack} aria-label="Go back" title="Go back" className="icon-btn">
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <button type="button" disabled={!canGoForward} onClick={onForward} aria-label="Go forward" title="Go forward" className="icon-btn">
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        )}
        {compact && account}
      </div>
      <div className="ws-bar-page" ref={setHeaderSlot} />
      <div className="ws-bar-end">
        {(compact || hidden) && <NotificationButton placement="header" />}
        {(hidden || (compact && activeView === 'home')) && <ModeButton placement="header" />}
        {compact && activeView === 'home' && <AuthBadge className="ws-mobile-auth" />}
      </div>
    </header>
  );
}

/** Whether the page is still the one the app opened with. That one stands there at once and does not fade in. */
function useIsFirstPage(page: AppView): boolean {
  const [first] = useState(page);
  const [isFirst, setIsFirst] = useState(true);
  if (isFirst && page !== first) setIsFirst(false);
  return isFirst && page === first;
}

/**
 * What stands around the page: a sidebar in one of its forms, the five buttons of a phone, or nothing. The
 * picture of the focus timer takes the whole window (`full`), and its page has the way back.
 */
function useFrame({ compact, mode, setOpen }: ReturnType<typeof useSidebar>, isPicture: boolean) {
  const frame = isPicture ? 'full' : compact ? 'dock' : mode;
  // The picture has no menu. One that is still open, after the Back of the browser, would hold the page.
  useLayoutEffect(() => {
    if (isPicture) setOpen(false);
  }, [isPicture, setOpen]);
  useLayoutEffect(colourBrowserBar, [frame]);
  // The frame can come, or change, below a window that is open already.
  useLayoutEffect(switchOffBehind, [frame]);
  return frame;
}

/**
 * The frame around every page: the sidebar on computers, the bar with five buttons on phones and
 * tablets, and one bar at the top that each page fills with its own name and actions. Above the page is the
 * room for what is opened on it.
 */
export function AppShell({
  activeView,
  canGoBack = false,
  canGoForward = false,
  onBack,
  onForward,
  onNavigate,
  onSearch,
  children
}: AppShellProps) {
  const sidebar = useSidebar();
  const auth = useAuth();
  const { status, user, syncStatus } = auth;
  const { reviewState } = useEmailReview();
  const pomo = usePomodoroContext();
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  const isAuthenticated = status === 'authenticated' && Boolean(user);
  const syncIssue = isAuthenticated && syncStatus.state === 'error';
  const { snowEffect } = useAppTheme().settings;
  useEffect(() => holdNewVersion('timer', pomo.isRunning), [pomo.isRunning]);
  const pendingGmailCount = status === 'authenticated' ? reviewState.items.length : 0;
  const { mode } = sidebar;
  const lit = useLitPlace(activeView);
  const isFirstPage = useIsFirstPage(activeView);
  const timeLeft = pomo.isRunning ? pomo.formattedTime : undefined;
  const frame = useFrame(sidebar, activeView === 'pomodoro' && pomo.view === 'scene');

  /** Closing the menu gives its room to the page, and the page moves there as softly as to another one. */
  const chooseMenu = (choice: typeof mode) => {
    leavePage(null);
    sidebar.choose(choice);
  };
  useLayoutEffect(arriveOnPage, [mode]);

  return (
    <Contributions
      inNotes={activeView === 'notes'}
      goNotes={() => onNavigate('notes')}
      uid={isAuthenticated && user?.provider === 'supabase' ? user.id : undefined}
    >
      <HeaderSlotProvider value={headerSlot}>
        <div className="ws-shell" data-sidebar={frame} data-expanded={sidebar.opened}>
          {sidebar.opened && (
            <button type="button" tabIndex={-1} aria-label="Close navigation" className="ws-shade" onClick={sidebar.close} />
          )}

          {frame !== 'dock' && frame !== 'full' && (
            <WorkspaceMenu
              sidebar={sidebar} activeView={lit} onNavigate={onNavigate} onSearch={onSearch}
              auth={auth} pendingGmailCount={pendingGmailCount} timeLeft={timeLeft}
              syncIssue={syncIssue} chooseMenu={chooseMenu}
            />
          )}

          <div className="ws-stage" inert={sidebar.opened}>
            {snowEffect && <Suspense fallback={null}><SnowfallLayer /></Suspense>}
            <WorkspaceHeader
              sidebar={sidebar} activeView={activeView} scrolled={scrolled} setHeaderSlot={setHeaderSlot}
              canGoBack={canGoBack} canGoForward={canGoForward} onBack={onBack} onForward={onForward}
              account={activeView === 'home' && (
                <AccountButton
                  accountId={isAuthenticated ? user?.id : undefined}
                  label={isAuthenticated ? 'Account settings' : 'Guest settings'}
                  syncIssue={syncIssue}
                  onOpen={() => onNavigate('settings')}
                />
              )}
            />

            <div
              ref={body}
              className="ws-stage-body"
              data-first={isFirstPage}
              onScroll={(event) => {
                if (event.target === body.current) setScrolled(event.currentTarget.scrollTop > 6);
              }}
            >
              <AccountNotice />
              <WaitingWork />
              {children}
            </div>
            <LeafPlaces page={PAGE_NAMES[activeView]} hasCards={frame !== 'dock'} />
            <Said />
          </div>

          {frame === 'dock' && (
            <MobileDock
              items={WORKSPACE_NAV}
              activeView={lit}
              syncIssue={syncIssue}
              timeLeft={timeLeft}
              onNavigate={onNavigate}
            />
          )}
        </div>
      </HeaderSlotProvider>
    </Contributions>
  );
}
