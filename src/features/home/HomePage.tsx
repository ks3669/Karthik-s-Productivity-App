import { NotificationButton } from '../../core/contributions/Contributions';
import { useState } from 'react';
import { ArrowRight, BellRing, NotebookPen, Timer } from 'lucide-react';
import { m } from 'motion/react';
import { useDailyBriefing } from '../../core/ai/useDailyBriefing';
import { useAuth } from '../../core/auth/AuthContext';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { WORKSPACE_SERVICE_LABELS, WORKSPACE_SERVICE_ORDER } from '../../core/theme/workspaceServices';
import { useEmailReview } from '../gmail/useEmailReview';
import { BriefingCard } from './components/BriefingCard';
import { DoNowCard } from './components/DoNowCard';
import { UniversalSearchBar } from './components/UniversalSearchBar';

type HomeCardId = ServiceKey;

interface ServiceCardItem {
  id: HomeCardId;
  name: string;
  description: string;
  cta: string;
}

const SERVICE_META: Record<HomeCardId, { description: string; cta: string }> = {
  reminder: {
    description: 'Plan tasks, sub-tasks, and repeating alerts by typing or talking.',
    cta: 'Open'
  },
  notes: {
    description: 'Write, talk, or drop files to build checklists with instant search.',
    cta: 'Open'
  },
  pomodoro: {
    description: 'Work in timed blocks with breaks, calm sounds, and daily goal tracking.',
    cta: 'Start'
  }
};

const SERVICES: ServiceCardItem[] = WORKSPACE_SERVICE_ORDER.map((id) => ({
  id,
  name: WORKSPACE_SERVICE_LABELS[id],
  description: SERVICE_META[id].description,
  cta: SERVICE_META[id].cta
}));

function ServiceIcon({ id }: { id: HomeCardId }) {
  if (id === 'pomodoro') return <Timer size={22} aria-hidden="true" />;
  if (id === 'reminder') return <BellRing size={22} aria-hidden="true" />;
  if (id === 'notes') return <NotebookPen size={22} aria-hidden="true" />;
}

export function HomePage({
  prefetchService,
  onSelect,
  onOpenPalette
}: {
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
  onOpenPalette: () => void;
}) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
  // Read once for both cards: "Do this now" and "Today & Tomorrow" always tell the same story.
  const { briefing, doNow, isRefreshing, refresh } = useDailyBriefing();
  // All of Home, from the greeting to the links at the bottom: what moves when a card comes or goes.
  const [pageArea, setPageArea] = useState<HTMLElement | null>(null);
  const greeting = user?.username
    ? `Hey ${user.username}! Let's Get Stuff Done`
    : "Hey! Let's Get Stuff Done";
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric'
  });
  const showGmailReviewBadge =
    status === 'authenticated' &&
    reviewState.items.length > 0;

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      ref={setPageArea}
      className="relative w-full flex flex-col items-center"
      aria-label="Productivity Hub Home"
    >
      <div className="playground-shell">
        <header className="home-hero-header">
          <div>
            <div className="home-date-eyebrow">{todayLabel}</div>
            <h1 className="home-hero-title">{greeting}</h1>
            <p className="home-hero-sub">
              Focus sessions, scheduled tasks and structured notes in one workspace.
            </p>
          </div>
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

        <div className="relative grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {SERVICES.map((service) => (
            <button
              key={service.id}
              type="button"
              data-target={service.id}
              onMouseEnter={() => {
                prefetchService(service.id);
              }}
              onFocus={() => {
                prefetchService(service.id);
              }}
              onClick={() => onSelect(service.id)}
              className="service-btn"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="service-icon">
                  <ServiceIcon id={service.id} />
                </span>
                {service.id === 'reminder' && showGmailReviewBadge && (
                  <span className="home-review-pill">
                    {reviewState.items.length} to review
                  </span>
                )}
              </div>
              <span className="service-card-title">{service.name}</span>
              <span className="service-card-desc">{service.description}</span>
              <span className="service-cta">{service.cta} &rarr;</span>
            </button>
          ))}
        </div>

        <BriefingCard
          briefing={briefing}
          isRefreshing={isRefreshing}
          refresh={refresh}
          prefetchService={prefetchService}
          onOpenService={onSelect}
        />
      </div>

      <div className="home-footer-row">
        <button
          type="button"
          onClick={onOpenPalette}
          className="home-tip-btn text-[0.78rem] text-[#b9dce8]/85 hover:text-white bg-transparent border-none cursor-pointer transition-colors"
        >
          Tip: Press <kbd className="home-tip-kbd">&#8984;K</kbd> / <kbd className="home-tip-kbd">Ctrl+K</kbd> anywhere to quick-switch or capture
        </button>

        <div className="home-footer-links">
          <button
            type="button"
            onClick={() => onSelect('about')}
            className="home-about-btn"
          >
            <img
              src="/karthik-creator.webp"
              alt=""
              aria-hidden="true"
              className="home-about-avatar"
            />
            <span>About the Creator</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>

          <a href="/privacy.html" className="home-privacy-link">
            Privacy Policy
          </a>
          <a href="/why-local-ai.html" className="home-privacy-link">
            Why On-Device AI
          </a>
        </div>
      </div>
    </m.section>
  );
}
