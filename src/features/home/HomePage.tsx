import { NotificationButton } from '../../core/contributions/Contributions';
import { ArrowRight, BellRing, Mail, NotebookPen, Timer } from 'lucide-react';
import { m } from 'motion/react';
import { AuthBadge } from '../../core/auth/AuthBadge';
import { useAuth } from '../../core/auth/AuthContext';
import { ExportMenu } from '../../core/export/ExportMenu';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { useEmailReview } from '../gmail/useEmailReview';
import { BriefingCard } from './components/BriefingCard';
import { UniversalSearchBar } from './components/UniversalSearchBar';

type HomeCardId = ServiceKey | 'gmail';

interface ServiceCardItem {
  id: HomeCardId;
  name: string;
  description: string;
  cta: string;
}

const SERVICES: ServiceCardItem[] = [
  {
    id: 'pomodoro',
    name: 'Focus Timer',
    description: 'Work in timed blocks with breaks, calm sounds, and daily goal tracking.',
    cta: 'Start'
  },
  {
    id: 'reminder',
    name: 'Reminders',
    description: 'Plan tasks, sub-tasks, and repeating alerts by typing or talking.',
    cta: 'Open'
  },
  {
    id: 'notes',
    name: 'Notes',
    description: 'Write, talk, or drop files to build checklists with instant search.',
    cta: 'Open'
  },
  {
    id: 'gmail',
    name: 'Gmail Import',
    description: "Drop a Gmail file to turn last week's important emails into reminders.",
    cta: 'Upload'
  }
];

function ServiceIcon({ id }: { id: HomeCardId }) {
  if (id === 'pomodoro') return <Timer size={22} aria-hidden="true" />;
  if (id === 'reminder') return <BellRing size={22} aria-hidden="true" />;
  if (id === 'notes') return <NotebookPen size={22} aria-hidden="true" />;
  return <Mail size={22} aria-hidden="true" />;
}

export function HomePage({
  prefetchService,
  onSelect,
  onOpenPalette,
  onOpenSettings
}: {
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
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
    (reviewState.status === 'scanning' || reviewState.items.length > 0);

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="Productivity Hub Home"
    >
      <div className="playground-shell">
        <div className="home-auth-corner">
          <AuthBadge onOpenSettings={onOpenSettings} />
        </div>
        <div className="home-export-corner">
          <ExportMenu mode="all" themeScope="home" />
        </div>

        <header className="home-hero-header">
          <div>
            <div className="home-date-eyebrow">{todayLabel}</div>
            <h1 className="home-hero-title">{greeting}</h1>
            <p className="home-hero-sub">
              Focus sessions, scheduled tasks, structured notes, and email triage in one workspace.
            </p>
          </div>
        </header>

        <UniversalSearchBar onNavigate={onSelect} />
        <NotificationButton placement="home" />

        <div className="relative grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {SERVICES.map((service) => (
            <button
              key={service.id}
              type="button"
              data-target={service.id}
              onMouseEnter={() => {
                if (service.id !== 'gmail') prefetchService(service.id);
              }}
              onFocus={() => {
                if (service.id !== 'gmail') prefetchService(service.id);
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
                    {reviewState.status === 'scanning'
                      ? 'Scanning Gmail...'
                      : `${reviewState.items.length} from Gmail`}
                  </span>
                )}
              </div>
              <span className="service-card-title">{service.name}</span>
              <span className="service-card-desc">{service.description}</span>
              <span className="service-cta">{service.cta} &rarr;</span>
            </button>
          ))}
        </div>

        <BriefingCard prefetchService={prefetchService} onOpenService={onSelect} />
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
        </div>
      </div>
    </m.section>
  );
}
