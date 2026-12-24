import { useMemo, useState } from 'react';
import { useAuth } from '../../core/auth/AuthContext';
import { setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { NotificationButton } from '../../core/contributions/Contributions';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { Ai } from '../../core/ui/Ai';
import { SEARCH_KEYS } from '../../core/ui/searchKeys';
import { isOpenReminder } from '../../domain/reminders/dayPlan';
import { toIsoDate } from '../../domain/reminders/schedule';
import { useEmailReview } from '../gmail/useEmailReview';
import { Days } from './components/Days';
import { Doors, type HomeTimer } from './components/Doors';
import { DoNowCard } from './components/DoNowCard';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import { calmOffers, type Offer } from './offers';
import type { HomeReminders } from './reminders';
import { useStartCard } from './useStartCard';
import './home.css';
import './startCard.css';
import './days.css';

const NOTHING: Offer[] = [];

interface HomePageProps {
  reminders: HomeReminders;
  timer: HomeTimer;
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
  onOpenPalette: () => void;
}

export function HomePage({ reminders, timer, prefetchService, onSelect, onOpenPalette }: HomePageProps) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
  const { now, all, isRead, canChange } = reminders;
  const offers = useMemo(() => (canChange ? calmOffers(all, now) : NOTHING), [canChange, all, now]);
  const card = useStartCard(offers, reminders, toIsoDate(now));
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

  return (
    <section ref={setPageArea} className="page home spread" aria-label="Productivity Hub Home">
      <header className="hello">
        <p className="home-date">{todayLabel}</p>
        <h1 className="home-greeting">{greeting}</h1>
      </header>

      <UniversalSearchBar onNavigate={onSelect} onAdd={reminders.add} />
      <NotificationButton placement="home" />

      <DoNowCard
        card={card}
        reminders={reminders}
        pageArea={pageArea}
        prefetchService={prefetchService}
        onOpenService={onSelect}
      />

      {isRead && (
        <Days
          reminders={reminders}
          onCard={card.reminder}
          onOpen={(id) => {
            if (id) setPendingHighlightTarget('reminder', id);
            onSelect('reminder');
          }}
          onNear={() => prefetchService('reminder')}
        />
      )}

      <Doors
        open={all.filter(isOpenReminder).length}
        toReview={status === 'authenticated' ? reviewState.items.length : 0}
        timer={timer}
        prefetchService={prefetchService}
        onSelect={onSelect}
      />

      <footer className="home-footer-row on-both">
        <button type="button" onClick={onOpenPalette} className="home-tip-btn">
          Press <kbd className="kbd">{SEARCH_KEYS}</kbd> anywhere to find or add something
        </button>
        <div className="home-footer-links">
          <a href="/privacy.html" className="home-privacy-link">Privacy</a>
          <button type="button" onClick={() => onSelect('about')} className="home-about-btn">
            <img src="/karthik-creator.webp" alt="" aria-hidden="true" className="home-about-avatar" />
            <span>About the creator</span>
          </button>
          <a
            href="/why-local-ai.html"
            className="home-privacy-link"
            title="This page is put together here, on your device. Nothing is sent anywhere."
          >
            <Ai>On-device AI</Ai>
          </a>
        </div>
      </footer>
    </section>
  );
}
