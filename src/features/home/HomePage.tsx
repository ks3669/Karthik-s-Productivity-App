import { ArrowRight, BellRing, Mail, NotebookPen, Timer } from 'lucide-react';
import { m } from 'motion/react';
import { AuthBadge } from '../../core/auth/AuthBadge';
import { useAuth } from '../../core/auth/AuthContext';
import { ExportMenu } from '../../core/export/ExportMenu';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { prefetchService } from '../../core/ui/prefetch';
import { useEmailReview } from '../gmail/useEmailReview';
import { BriefingCard } from './components/BriefingCard';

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
  onSelect,
  onOpenPalette,
  onOpenSettings
}: {
  onSelect: (service: AppView) => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}) {
  const { user, status } = useAuth();
  const { reviewState } = useEmailReview();
  const greeting = user?.username
    ? `Hey ${user.username}! Let's Get Stuff Done`
    : "Hey! Let's Get Stuff Done";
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

        <header className="relative text-center mb-6">
          <div className="playground-badge">
            <span className="playground-badge-dot" aria-hidden="true" />
            <span>Productivity Hub</span>
          </div>
          <h1 className="text-2xl sm:text-[1.95rem] font-extrabold tracking-tight text-white mb-2">
            {greeting}
          </h1>
          <p className="text-[0.98rem] text-[#b9dce8]">Choose a service to get started</p>
        </header>

        <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-4">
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
              <span className="text-[1.15rem] font-bold text-[#06344b] tracking-tight">
                {service.name}
              </span>
              <span className="text-[0.84rem] leading-snug text-[#3d6375]">
                {service.description}
              </span>
              <span className="service-cta">{service.cta} &rarr;</span>
            </button>
          ))}
        </div>

        <BriefingCard onOpenService={onSelect} />
      </div>

      <div className="home-footer-row">
        <button
          type="button"
          onClick={onOpenPalette}
          className="home-tip-btn text-[0.78rem] text-[#b9dce8]/85 hover:text-white bg-transparent border-none cursor-pointer transition-colors"
        >
          Tip: Press <kbd className="home-tip-kbd">&#8984;K</kbd> / <kbd className="home-tip-kbd">Ctrl+K</kbd> anywhere to quick-switch or capture
        </button>

        <button
          type="button"
          onClick={() => onSelect('about')}
          className="home-about-btn"
        >
          <img
            src="/karthik-creator.jpg"
            alt=""
            aria-hidden="true"
            className="home-about-avatar"
          />
          <span>About the Creator</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>
      </div>
    </m.section>
  );
}
