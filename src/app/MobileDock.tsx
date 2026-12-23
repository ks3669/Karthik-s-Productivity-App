import { CircleUserRound, type LucideIcon } from 'lucide-react';
import { AccountAvatar } from '../core/avatar/Avatar';
import type { AppView } from '../core/theme/ThemeContext';
import './mobileDock.css';

export interface DockItem {
  id: AppView;
  mobileLabel: string;
  icon: LucideIcon;
}

interface MobileDockProps {
  items: readonly DockItem[];
  activeView: AppView;
  /** Signed-in account whose picture is shown. Guests get a neutral icon. */
  accountId?: string;
  settingsLabel: string;
  inert: boolean;
  onNavigate: (view: AppView) => void;
}

export function MobileDock({
  items, activeView, accountId, settingsLabel, inert, onNavigate
}: MobileDockProps) {
  const tabProps = (id: AppView) => ({
    type: 'button' as const,
    onClick: () => onNavigate(id),
    'aria-current': activeView === id ? ('page' as const) : undefined,
    className: `ws-mobile-tab${activeView === id ? ' is-active' : ''}`
  });

  return (
    <nav inert={inert} className="ws-mobile-dock" aria-label="Mobile navigation">
      {items.map(({ id, mobileLabel, icon: Icon }) => (
        <button key={id} {...tabProps(id)}>
          <span className="ws-mobile-tab-icon"><Icon size={19} aria-hidden="true" /></span>
          <span>{mobileLabel}</span>
        </button>
      ))}
      <button {...tabProps('settings')} aria-label={settingsLabel}>
        <span className={`ws-mobile-tab-icon${accountId ? ' has-avatar' : ''}`}>
          {accountId
            ? <AccountAvatar uid={accountId} size={24} />
            : <CircleUserRound size={20} aria-hidden="true" />}
        </span>
        <span>{accountId ? 'Account' : 'Guest'}</span>
      </button>
    </nav>
  );
}
