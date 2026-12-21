import { useSidebar } from '../core/ui/useSidebar';
import './sidebar.css';
import { Contributions, NotificationButton } from '../core/contributions/Contributions';
import type { ReactNode } from 'react';
import {
  BellRing, PanelLeft, Pin, PinOff, X,
  ChevronLeft,
  ChevronRight,
  Folder,
  LayoutDashboard,
  Mail,
  Moon,
  NotebookPen,
  Settings,
  Sun,
  Timer
} from 'lucide-react';
import { useEmailReview } from '../features/gmail/useEmailReview';
import { usePomodoroContext } from '../features/pomodoro/provider';
import { AuthBadge } from '../core/auth/AuthBadge';
import { useAuth } from '../core/auth/AuthContext';
import { ExportMenu } from '../core/export/ExportMenu';
import { useAppTheme, type AppView } from '../core/theme/ThemeContext';
import { prefetchService } from './prefetch';

interface AppShellProps {
  activeView: AppView;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  onNavigate: (view: AppView) => void;
  children: ReactNode;
}

const VIEW_LABELS: Record<AppView, string> = {
  home: 'Home',
  pomodoro: 'Focus Timer',
  reminder: 'Reminders',
  notes: 'Notes',
  gmail: 'Gmail Import',
  settings: 'Settings & Themes',
  about: 'About the Creator'
};

interface NavEntry {
  id: AppView;
  label: string;
  mobileLabel: string;
  icon: typeof LayoutDashboard;
}

const WORKSPACE_NAV: NavEntry[] = [
  { id: 'home', label: 'Home', mobileLabel: 'Home', icon: LayoutDashboard },
  { id: 'pomodoro', label: 'Focus Timer', mobileLabel: 'Focus', icon: Timer },
  { id: 'reminder', label: 'Reminders', mobileLabel: 'Tasks', icon: BellRing },
  { id: 'notes', label: 'Notes', mobileLabel: 'Notes', icon: NotebookPen },
  { id: 'gmail', label: 'Gmail Import', mobileLabel: 'Gmail', icon: Mail }
];

export function AppShell({
  activeView,
  canGoBack = false,
  canGoForward = false,
  onBack,
  onForward,
  onNavigate,
  children
}: AppShellProps) {
  const sidebar = useSidebar();
  const { status, user } = useAuth();
  const { reviewState } = useEmailReview();
  const pomo = usePomodoroContext();
  const { settings, themes, setHomeMode, toggleTheme } = useAppTheme();

  const isAuthenticated = status === 'authenticated' && Boolean(user);
  const settingsNavLabel = isAuthenticated ? 'Account Settings' : 'Guest Settings';
  const currentViewLabel =
    activeView === 'settings' ? settingsNavLabel : VIEW_LABELS[activeView];

  const currentServiceTheme =
    activeView === 'pomodoro' || activeView === 'reminder' || activeView === 'notes'
      ? themes[activeView]
      : settings.homeMode;

  const toggleActiveSpaceTheme = () => {
    if (activeView === 'pomodoro' || activeView === 'reminder' || activeView === 'notes') {
      toggleTheme(activeView);
    } else {
      setHomeMode(settings.homeMode === 'dark' ? 'light' : 'dark');
    }
  };

  const pendingGmailCount = status === 'authenticated' ? reviewState.items.length : 0;

  return (
    <Contributions
      inNotes={activeView === 'notes'}
      goNotes={() => onNavigate('notes')}
      uid={isAuthenticated && user?.provider === 'supabase' ? user.id : undefined}
    >
    <div className="ws-shell" data-sidebar={sidebar.compact ? 'drawer' : sidebar.mode} data-expanded={sidebar.opened}>
      {sidebar.opened && <button tabIndex={-1} aria-label="Close navigation" className="ws-shade" onClick={()=>sidebar.setOpen(false)}/>}
      <aside id="workspace-navigation" ref={sidebar.panel} className="ws-sidebar" aria-label="Workspace navigation"
        onClick={event=>{ if ((event.target as Element).closest('.ws-nav-item,.ws-brand-btn,.auth-user-chip,.auth-action-btn')) sidebar.setOpen(false); }}>
        <div className="ws-side-controls">
          {!sidebar.compact && <button type="button" title={sidebar.pinned?'Auto-hide sidebar':'Pin sidebar'} onClick={()=>sidebar.choose(sidebar.pinned?'auto':'pinned')}>
            {sidebar.pinned?<PinOff size={15}/>:<Pin size={15}/>} {sidebar.pinned?'Auto-hide':'Pin sidebar'}
          </button>}
          {!sidebar.compact && sidebar.mode==='hidden' && <button onClick={()=>sidebar.choose('auto')}>Auto-hide</button>}
          <button type="button" aria-label="Hide sidebar" title="Hide sidebar" onClick={()=>sidebar.compact?sidebar.setOpen(false):sidebar.choose('hidden')}><X size={17}/></button>
        </div>
        <div className="ws-brand-row">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="ws-brand-btn" aria-label="Home"
          >
            <span className="ws-brand-mark" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
                <rect x="9" y="1.5" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
                <rect x="1.5" y="9" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.5" />
                <path d="M9.5 11.75L11.25 13.5L14.5 9.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="ws-brand-title">Productivity Hub</span>
          </button>
        </div>

        <nav className="ws-nav-section" aria-label="Core tools">
          <div className="ws-nav-heading">Workspace</div>
          {WORKSPACE_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id} aria-label={item.label}
                type="button"
                onMouseEnter={() => {
                  if (item.id === 'pomodoro' || item.id === 'reminder' || item.id === 'notes') {
                    prefetchService(item.id);
                  }
                }}
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`ws-nav-item${active ? ' is-active' : ''}`}
              >
                <span className="ws-nav-item-left">
                  <Icon size={15} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'pomodoro' && pomo.isRunning && (
                  <span className="ws-nav-badge tabular-nums">{pomo.formattedTime}</span>
                )}
                {item.id === 'reminder' && pendingGmailCount > 0 && (
                  <span className="ws-nav-badge">{pendingGmailCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="ws-sidebar-footer">
          <div className="ws-nav-heading">System</div>
          <NotificationButton placement="sidebar" />
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            aria-label={settingsNavLabel}
            aria-current={activeView === 'settings' ? 'page' : undefined}
            className={`ws-nav-item${activeView === 'settings' ? ' is-active' : ''}`}
          >
            <span className="ws-nav-item-left">
              <Settings size={15} aria-hidden="true" />
              <span>{settingsNavLabel}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('about')}
            aria-label="About the Creator"
            aria-current={activeView === 'about' ? 'page' : undefined}
            className={`ws-nav-item${activeView === 'about' ? ' is-active' : ''}`}
          >
            <span className="ws-nav-item-left">
              <img
                src="/karthik-creator.jpg"
                alt=""
                aria-hidden="true"
                className="ws-nav-creator-avatar"
              />
              <span>About the Creator</span>
            </span>
          </button>

          <div className="ws-sidebar-auth">
            <AuthBadge onOpenSettings={() => onNavigate('settings')} />
          </div>
        </div>
      </aside>

      <div className="ws-stage" inert={sidebar.opened}>
        <header className="ws-stage-header">
          <div className="ws-stage-left">
            {!sidebar.pinned && <button type="button" ref={sidebar.trigger} className="ws-header-icon-btn ws-side-open"
              aria-controls="workspace-navigation" aria-expanded={sidebar.opened} aria-label="Open sidebar" title="Open sidebar"
              onClick={()=>sidebar.setOpen(true)}><PanelLeft size={16}/></button>}
            <div className="ws-history-btns" role="group" aria-label="Navigation history">
              <button
                type="button"
                disabled={!canGoBack}
                onClick={onBack}
                aria-label="Go back"
                title="Go back"
                className="ws-history-btn"
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canGoForward}
                onClick={onForward}
                aria-label="Go forward"
                title="Go forward"
                className="ws-history-btn"
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>

            <nav className="ws-breadcrumb-path" aria-label="Breadcrumb path">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                aria-current={activeView === 'home' ? 'page' : undefined}
                className={`ws-crumb-btn${activeView === 'home' ? ' is-current' : ''}`}
              >
                <Folder size={13} className="hidden sm:inline shrink-0" aria-hidden="true" />
                <span>Home</span>
              </button>
              {activeView !== 'home' && (
                <>
                  <span className="ws-crumb-sep" aria-hidden="true">
                    /
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate(activeView)}
                    aria-current="page"
                    className="ws-crumb-btn is-current"
                  >
                    <span>{currentViewLabel}</span>
                  </button>
                </>
              )}
            </nav>
          </div>

          <div className="ws-stage-actions">
            <NotificationButton placement="header" />
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              title={settingsNavLabel}
              aria-label={settingsNavLabel}
              className={`ws-header-icon-btn ws-mobile-settings-btn${activeView === 'settings' ? ' is-active' : ''}`}
            >
              <Settings size={14} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleActiveSpaceTheme}
              title={currentServiceTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle Light or Dark mode"
              className="ws-header-icon-btn"
            >
              {currentServiceTheme === 'dark' ? (
                <Sun size={14} aria-hidden="true" />
              ) : (
                <Moon size={14} aria-hidden="true" />
              )}
            </button>

            <ExportMenu mode="all" themeScope="home" />
          </div>

          <div className="ws-mobile-auth">
            <AuthBadge onOpenSettings={() => onNavigate('settings')} />
          </div>
        </header>

        <div className="ws-stage-body">{children}</div>
      </div>

      <nav inert={sidebar.opened} className="ws-mobile-dock" aria-label="Mobile navigation">
        {WORKSPACE_NAV.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={`mob-${item.id}`}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`ws-mobile-tab${active ? ' is-active' : ''}`}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
    </Contributions>
  );
}
