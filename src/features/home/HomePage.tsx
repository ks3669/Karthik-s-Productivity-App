import { Bell, FileText, Mail, Timer } from 'lucide-react';
import { m } from 'motion/react';
import { AuthBadge } from '../../core/auth/AuthBadge';
import { useAuth } from '../../core/auth/AuthContext';
import { ExportMenu } from '../../core/export/ExportMenu';
import type { AppView, ServiceKey } from '../../core/theme/ThemeContext';
import { prefetchService } from '../../core/ui/prefetch';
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
    name: 'Pomodoro',
    description: "Appu's focus timer with intervals and progress ring.",
    cta: 'Launch'
  },
  {
    id: 'reminder',
    name: 'Reminder',
    description: 'Checkbox tasks, strike-off history, and linked sub-reminders.',
    cta: 'Open'
  },
  {
    id: 'notes',
    name: 'Notes',
    description: 'Blank doc-style pages with smart lists and sub-numbering.',
    cta: 'Open'
  },
  {
    id: 'gmail',
    name: 'Gmail Upload',
    description: "Upload a Gmail export (.mbox / .eml) to turn last week's emails into reminders.",
    cta: 'Import'
  }
];

function ServiceIcon({ id }: { id: HomeCardId }) {
  if (id === 'pomodoro') return <Timer size={22} aria-hidden="true" />;
  if (id === 'reminder') return <Bell size={22} aria-hidden="true" />;
  if (id === 'notes') return <FileText size={22} aria-hidden="true" />;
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
  const { user } = useAuth();
  const greeting = user?.username
    ? `Hey ${user.username}! Come lets get stuff done`
    : 'Hey! Come lets get stuff done';

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="Karthik's Playground Home"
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
              <span className="service-icon">
                <ServiceIcon id={service.id} />
              </span>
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

      <button
        type="button"
        onClick={onOpenPalette}
        className="home-tip-btn mt-4 text-[0.78rem] text-[#b9dce8]/85 hover:text-white bg-transparent border-none cursor-pointer transition-colors"
      >
        Tip: Press <kbd className="home-tip-kbd">&#8984;K</kbd> / <kbd className="home-tip-kbd">Ctrl+K</kbd> anywhere to quick-switch or capture
      </button>
    </m.section>
  );
}
