import { CircleUserRound, type LucideIcon } from 'lucide-react';
import { AccountAvatar } from '../core/avatar/Avatar';
import type { AppView } from '../core/theme/ThemeContext';
import { prefetchService } from './prefetch';

export interface DockItem {
  id: AppView;
  mobileLabel: string;
  icon: LucideIcon;
  /** The class with the colours of its service. */
  area?: string;
}

interface MobileDockProps {
  items: readonly DockItem[];
  activeView: AppView;
  /** Signed-in account whose picture is shown. Guests get a neutral icon. */
  accountId?: string;
  settingsLabel: string;
  /** Adds a warning dot, so a failed sync is noticed without opening settings. */
  syncIssue?: boolean;
  /** Time left while the focus timer runs, shown in place of its name. */
  timeLeft?: string;
  onNavigate: (view: AppView) => void;
}

export function MobileDock({
  items, activeView, accountId, settingsLabel, syncIssue = false, timeLeft, onNavigate
}: MobileDockProps) {
  const tabProps = (id: AppView, area = '') => ({
    type: 'button' as const,
    onPointerDown: () => prefetchService(id),
    onClick: () => onNavigate(id),
    'aria-current': activeView === id ? ('page' as const) : undefined,
    className: `ws-mobile-tab ${area}${activeView === id ? ' is-active' : ''}`
  });

  return (
    <nav className="ws-mobile-dock" aria-label="Mobile navigation">
      {items.map(({ id, mobileLabel, icon: Icon, area }) => {
        const running = id === 'pomodoro' ? timeLeft : undefined;
        return (
          <button key={id} {...tabProps(id, area)} aria-label={running && `${mobileLabel}, ${running} left`}>
            <span className="ws-mobile-tab-icon"><Icon size={21} strokeWidth={1.75} aria-hidden="true" /></span>
            <span className={running && 'tabular-nums'}>{running ?? mobileLabel}</span>
          </button>
        );
      })}
      <button {...tabProps('settings')}
        aria-label={syncIssue ? `${settingsLabel}, sync issue` : settingsLabel}>
        <span className={`ws-mobile-tab-icon${accountId ? ' has-avatar' : ''}`}>
          {accountId
            ? <AccountAvatar uid={accountId} size={24} />
            : <CircleUserRound size={21} strokeWidth={1.75} aria-hidden="true" />}
          {syncIssue && <i className="ws-mobile-tab-alert" aria-hidden="true" />}
        </span>
        <span>{accountId ? 'Account' : 'Guest'}</span>
      </button>
    </nav>
  );
}
