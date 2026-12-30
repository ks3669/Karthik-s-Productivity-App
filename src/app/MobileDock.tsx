import { useState, type CSSProperties } from 'react';
import type { LucideIcon } from 'lucide-react';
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
  /** A failed sync. The account is on Home, so its button shows the way there, with a warning dot. */
  syncIssue?: boolean;
  /** Time left while the focus timer runs, shown in place of its name. */
  timeLeft?: string;
  onNavigate: (view: AppView) => void;
}

/**
 * The light behind the sign of the place that is open. It is one for all of them, so it slides from the old place to
 * the new one. On a page that is none of them, like Settings, it goes out where it was.
 */
function DockLight({ items, activeView }: Pick<MobileDockProps, 'items' | 'activeView'>) {
  const now = items.findIndex(({ id }) => id === activeView);
  const [last, setLast] = useState(Math.max(now, 0));
  if (now >= 0 && now !== last) setLast(now);
  return (
    <i
      className={`ws-dock-light ${items[last]?.area ?? ''}`}
      style={{ '--at': last, '--of': items.length } as CSSProperties}
      data-off={now < 0}
      aria-hidden="true"
    />
  );
}

/** The five places of the app, on phones and touch tablets. */
export function MobileDock({ items, activeView, syncIssue = false, timeLeft, onNavigate }: MobileDockProps) {
  return (
    <nav className="ws-mobile-dock" aria-label="Mobile navigation">
      <DockLight items={items} activeView={activeView} />
      {items.map(({ id, mobileLabel, icon: Icon, area = '' }, place) => {
        const running = id === 'pomodoro' ? timeLeft : undefined;
        const hasIssue = syncIssue && id === 'home' && activeView !== 'home';
        const isActive = activeView === id;
        return (
          <button
            key={id}
            type="button"
            data-place={id}
            style={{ gridColumn: place + 1 }}
            className={`ws-mobile-tab ${area}${isActive ? ' is-active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            aria-label={running ? `${mobileLabel}, ${running} left` : hasIssue ? `${mobileLabel}, sync issue` : undefined}
            onPointerDown={() => void prefetchService(id)}
            onClick={() => onNavigate(id)}
          >
            <span className="ws-mobile-tab-icon">
              <Icon size={21} strokeWidth={1.75} aria-hidden="true" />
              {hasIssue && <i className="ws-alert-dot" aria-hidden="true" />}
            </span>
            <span className={running && 'tabular-nums'}>{running ?? mobileLabel}</span>
          </button>
        );
      })}
    </nav>
  );
}
