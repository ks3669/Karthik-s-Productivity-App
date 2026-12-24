import { useMemo, useState } from 'react';
import { useDailyBriefing } from '../../core/ai/useDailyBriefing';
import { useAuth } from '../../core/auth/AuthContext';
import { NotificationButton } from '../../core/contributions/Contributions';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { WORKSPACE_SERVICE_ICONS, WORKSPACE_SERVICE_LABELS, WORKSPACE_SERVICE_ORDER } from '../../core/theme/workspaceServices';
import { SEARCH_KEYS } from '../../core/ui/searchKeys';
import { toIsoDate } from '../../domain/reminders/schedule';
import { useEmailReview } from '../gmail/useEmailReview';
import { BriefingCard } from './components/BriefingCard';
import { DoNowCard } from './components/DoNowCard';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import { calmOffers } from './offers';
import type { HomeReminders } from './reminders';
import './home.css';

/** What waits behind each of the three doors, or what it is for while nothing does. */
function aboutService(id: ServiceKey, openReminders: number, toReview: number, timeLeft?: string): string {
  if (id === 'pomodoro') return timeLeft ? `${timeLeft} left` : 'Work in short blocks';
  if (id === 'notes') return 'Write and find';
  if (toReview > 0) return `${toReview} to review`;
  return openReminders ? `${openReminders} open` : 'Tasks with alerts';
}

interface HomePageProps {
  reminders: HomeReminders;
  /** What is left on the focus timer while it runs. */
  timeLeft?: string;
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
  onOpenPalette: () => void;
}

export function HomePage({ reminders, timeLeft, prefetchService, onSelect, onOpenPalette }: HomePageProps) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
  const { now, all } = reminders;
  const offers = useMemo(() => calmOffers(all, now), [all, now]);
  const { briefing, openReminders, isRefreshing, refresh } = useDailyBriefing();
  // All of Home, from the greeting to the links at the bottom: what moves when a card comes or goes.
  const [pageArea, setPageArea] = useState<HTMLElement | null>(null);
  const greeting = user?.username
    ? `Hey ${user.username}! Let’s get stuff done`
    : 'Hey! Let’s get stuff done';
  const todayLabel = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });
  const toReview = status === 'authenticated' ? reviewState.items.length : 0;

  return (
    <section ref={setPageArea} className="page home" aria-label="Productivity Hub Home">
      <header className="hello">
        <p className="home-date">{todayLabel}</p>
        <h1 className="home-greeting">{greeting}</h1>
      </header>

      <UniversalSearchBar onNavigate={onSelect} onAdd={reminders.add} />
      <NotificationButton placement="home" />

      <DoNowCard
        offers={offers}
        reminders={reminders}
        day={toIsoDate(now)}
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
          const Icon = WORKSPACE_SERVICE_ICONS[id];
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
                  {aboutService(id, openReminders, toReview, timeLeft)}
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
          <a href="/why-local-ai.html" className="home-privacy-link">Our own AI</a>
        </div>
      </footer>
    </section>
  );
}
