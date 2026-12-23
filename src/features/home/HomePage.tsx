import { useState } from 'react';
import { Bell, NotebookPen, Timer } from 'lucide-react';
import { m } from 'motion/react';
import type { WorkspaceTotals } from '../../core/ai/buildBriefingContext';
import { useDailyBriefing } from '../../core/ai/useDailyBriefing';
import { useAuth } from '../../core/auth/AuthContext';
import { NotificationButton } from '../../core/contributions/Contributions';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { WORKSPACE_SERVICE_LABELS, WORKSPACE_SERVICE_ORDER } from '../../core/theme/workspaceServices';
import { SEARCH_KEYS } from '../../core/ui/searchKeys';
import { useEmailReview } from '../gmail/useEmailReview';
import { BriefingCard } from './components/BriefingCard';
import { DoNowCard } from './components/DoNowCard';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import './home.css';

const SERVICE_ICONS = { reminder: Bell, notes: NotebookPen, pomodoro: Timer } as const;

/** What is behind each of the three doors right now, or what it is for while that is not known. */
function aboutService(id: ServiceKey, totals: WorkspaceTotals | null, toReview: number, timeLeft?: string): string {
  if (id === 'pomodoro') return timeLeft ? `${timeLeft} left` : 'Work in short blocks';
  if (id === 'reminder') {
    if (toReview > 0) return `${toReview} to review`;
    if (!totals) return 'Tasks with alerts';
    return totals.openReminders ? `${totals.openReminders} open` : 'Nothing open';
  }
  if (!totals) return 'Write and find';
  return totals.notes === 1 ? '1 note' : totals.notes ? `${totals.notes} notes` : 'No notes yet';
}

export function HomePage({
  timeLeft,
  prefetchService,
  onSelect,
  onOpenPalette
}: {
  /** What is left on the focus timer while it runs. */
  timeLeft?: string;
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
  onOpenPalette: () => void;
}) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
  // Read once for both cards: "Do this now" and "Today & Tomorrow" always tell the same story.
  const { briefing, doNow, totals, isRefreshing, refresh } = useDailyBriefing();
  // All of Home, from the greeting to the links at the bottom: what moves when a card comes or goes.
  const [pageArea, setPageArea] = useState<HTMLElement | null>(null);
  const greeting = user?.username
    ? `Hey ${user.username}! Let’s get stuff done`
    : 'Hey! Let’s get stuff done';
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });
  const toReview = status === 'authenticated' ? reviewState.items.length : 0;

  return (
    <m.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      ref={setPageArea}
      className="page home"
      aria-label="Productivity Hub Home"
    >
      <header>
        <p className="home-date">{todayLabel}</p>
        <h1 className="home-greeting">{greeting}</h1>
      </header>

      <UniversalSearchBar onNavigate={onSelect} />
      <NotificationButton placement="home" />

      <DoNowCard
        suggestions={doNow}
        day={briefing?.dateKey ?? ''}
        pageArea={pageArea}
        prefetchService={prefetchService}
        onOpenService={onSelect}
      />

      <BriefingCard
        briefing={briefing}
        isRefreshing={isRefreshing}
        refresh={refresh}
        prefetchService={prefetchService}
        onOpenService={onSelect}
      />

      <div className="home-spaces">
        {WORKSPACE_SERVICE_ORDER.map((id) => {
          const Icon = SERVICE_ICONS[id];
          return (
            <button
              key={id}
              type="button"
              data-target={id}
              onMouseEnter={() => prefetchService(id)}
              onFocus={() => prefetchService(id)}
              onClick={() => onSelect(id)}
              className="service-btn"
            >
              <Icon size={18} aria-hidden="true" />
              <span>
                <span className="service-card-title">{WORKSPACE_SERVICE_LABELS[id]}</span>
                <span className="service-card-desc tabular-nums">
                  {aboutService(id, totals, toReview, timeLeft)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <footer className="home-footer-row">
        <button type="button" onClick={onOpenPalette} className="btn btn-ghost home-tip-btn">
          Press <kbd className="kbd">{SEARCH_KEYS}</kbd> anywhere to jump or add something
        </button>

        <div className="home-footer-links">
          <a href="/privacy.html" className="home-privacy-link">Privacy</a>
          <button type="button" onClick={() => onSelect('about')} className="home-about-btn">
            <img src="/karthik-creator.webp" alt="" aria-hidden="true" className="home-about-avatar" />
            <span>About the creator</span>
          </button>
          <a href="/why-local-ai.html" className="home-privacy-link">On-device AI</a>
        </div>
      </footer>
    </m.section>
  );
}
