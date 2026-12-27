import { lazy, Suspense, useMemo, useState } from 'react';
import { Image } from 'lucide-react';
import { useAuth } from '../../core/auth/AuthContext';
import { setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { NotificationButton } from '../../core/contributions/Contributions';
import { useOptionalAppTheme, type AppView, type ServiceKey } from '../../core/theme/ThemeContext';
import { PageHeader } from '../../core/ui/PageHeader';
import { Sky } from '../../core/ui/Sky';
import { toIsoDate } from '../../domain/reminders/schedule';
import { useEmailReview } from '../gmail/useEmailReview';
import { Days } from './components/Days';
import { DoNowCard } from './components/DoNowCard';
import { Ideas } from './components/Ideas';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import { dayAtAGlance } from './days';
import { calmOffers } from './offers';
import type { HomeLine } from './homeLine';
import type { HomeReminders } from './reminders';
import { useStartCard } from './useStartCard';
import './home.css';
import './startCard.css';
import './days.css';

/** The menu comes a moment after the page. Until then its sign stands there already. */
const BackdropMenu = lazy(() =>
  import('./components/BackdropMenu').then((m) => ({ default: m.BackdropMenu }), () => ({ default: () => null }))
);

interface HomePageProps {
  reminders: HomeReminders;
  /** How long one round of the focus timer is. */
  focusMinutes: number;
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
  /** What is typed in the white line. It outlives the page. */
  typed?: HomeLine;
}

function greetingAt(hour: number): string {
  if (hour < 4 || hour >= 17) return 'Good evening';
  return hour < 12 ? 'Good morning' : 'Good afternoon';
}

/**
 * The first page. On top the day in one sentence, one good thing to begin with and the field for
 * everything else, in front of a picture. Below it what else is for today and the next days. The picture
 * takes all the room that the tasks do not need, so with few of them the page is never half empty.
 */
export function HomePage({ reminders, focusMinutes, prefetchService, onSelect, typed }: HomePageProps) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
  const { now, all, isRead } = reminders;
  const hasPicture = (useOptionalAppTheme()?.settings.backdrop ?? 'picture') === 'picture';
  const offers = useMemo(() => calmOffers(all, now), [all, now]);
  const card = useStartCard(offers, reminders, toIsoDate(now));
  const { said, done, isFree } = useMemo(() => dayAtAGlance(all, now), [all, now]);
  // All of Home, from the greeting to the links at the bottom: what moves when a card comes or goes.
  const [pageArea, setPageArea] = useState<HTMLElement | null>(null);
  const greeting = greetingAt(now.getHours());
  const toReview = status === 'authenticated' ? reviewState.items.length : 0;
  const asksForIdeas = isRead && isFree && !card.offer && !card.run;
  const todayLabel = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });

  return (
    <section
      ref={setPageArea}
      className={`page home${asksForIdeas ? ' is-free' : ''}`}
      aria-label="Productivity Hub Home"
    >
      <PageHeader>
        <Suspense fallback={<span className="icon-btn" aria-hidden="true"><Image size={18} /></span>}>
          <BackdropMenu onMore={() => onSelect('settings')} />
        </Suspense>
      </PageHeader>

      <div className="home-top">
        {hasPicture && <Sky sailed={isRead ? done : 0} />}
        <header className="hello">
          <p className="home-date">{todayLabel}</p>
          <h1 className="home-greeting">{user?.username ? `${greeting}, ${user.username}` : greeting}</h1>
          {isRead && <p className="home-said">{said}</p>}
        </header>

        <DoNowCard
          card={card}
          reminders={reminders}
          pageArea={pageArea}
          prefetchService={prefetchService}
          onOpenService={onSelect}
        />

        <UniversalSearchBar
          reminders={all}
          onNavigate={onSelect}
          onAdd={reminders.add}
          takenBack={reminders.takenBack}
          typed={typed}
        />
        {asksForIdeas && <Ideas focusMinutes={focusMinutes} prefetchService={prefetchService} onSelect={onSelect} />}
      </div>

      <div className="home-below">
        <NotificationButton placement="home" />
        {toReview > 0 && (
          <button type="button" className="btn plain is-strong home-mails" onClick={() => onSelect('reminder')}>
            {toReview === 1 ? 'One reminder' : `${toReview} reminders`} found in your mails, to keep or not
          </button>
        )}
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
      </div>

      <footer className="home-footer-row">
        <a href="/privacy.html" className="home-privacy-link">Privacy</a>
        <button type="button" onClick={() => onSelect('about')} className="home-about-btn">
          <img src="/karthik-creator.webp" alt="" aria-hidden="true" className="home-about-avatar" />
          <span>About the creator</span>
        </button>
        <a href="/why-local-ai.html" className="home-privacy-link">Why our own AI</a>
      </footer>
    </section>
  );
}
