import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { ChevronRight } from 'lucide-react';
import { useAuth } from '../../core/auth/AuthContext';
import { nameFor } from '../../core/auth/calledName';
import { useOptionalAppTheme, type AppView } from '../../core/theme/ThemeContext';
import { leafKey, openLeaf } from '../../core/ui/leaves';
import { Sky } from '../../core/ui/Sky';
import { useNarrow } from '../../core/ui/useNarrow';
import { dayAtAGlance } from './days';
import type { FindRestProps } from './components/FindBar';
import { Foot } from './components/Foot';
import { HomeBar } from './components/HomeBar';
import type { HomeLine } from './homeLine';
import type { HomeReminders } from './reminders';
import { secondsLeft, type StartRun } from './startRun';
import type { StartCard } from './useStartCard';
import './home.css';

interface HomePageProps {
  reminders: Pick<HomeReminders, 'now' | 'all' | 'isRead' | 'add' | 'addMany' | 'takenBack'>;
  /** What "Start now" begins with. */
  card: StartCard;
  /** Everything for today is done: to the calendar, at tomorrow. */
  onPlanTomorrow: () => void;
  onAbout: () => void;
  onNavigate: (view: AppView) => void;
  /** What falls open below the line. Null until it is there, and asked for when somebody comes near. */
  found: { Rest: ComponentType<FindRestProps> | null; near: () => void };
  /** What is typed in the line. It outlives the page. */
  typed?: HomeLine;
}

function greetingAt(hour: number): string {
  if (hour < 4 || hour >= 17) return 'Good evening';
  return hour < 12 ? 'Good morning' : 'Good afternoon';
}

/**
 * The first page: the date, a greeting, how much there is today, and one button to begin. No single task is named
 * here. Whoever wants to see them presses the number, and everything else about today lies behind it. The line in the
 * middle finds everything and takes everything, for whoever came with something in mind.
 */
export function HomePage({ reminders, card, onPlanTomorrow, onAbout, onNavigate, found, typed }: HomePageProps) {
  const { user, status } = useAuth();
  const { now, all, isRead } = reminders;
  const settings = useOptionalAppTheme()?.settings;
  const hasPicture = (settings?.backdrop ?? 'picture') === 'picture';
  const { count, done, isFree } = useMemo(() => dayAtAGlance(all, now), [all, now]);
  const greeting = greetingAt(now.getHours());
  // On the picture of a phone it stands in the bar, between two signs.
  const isShort = useNarrow() && hasPicture;
  const length = isShort ? 'short' : 'long';
  const name = nameFor(user, settings?.callMe);

  const begin = () => {
    if (!card.run && card.offer) card.start(card.offer.ids);
    openLeaf('start');
  };
  const openToday = () => openLeaf('today');

  const main = (() => {
    if (card.run) return { words: <GoOn run={card.run} />, press: begin };
    if (card.offer) return { words: 'Start now', press: begin };
    if (card.isHidden || !isFree) return null;
    return done > 0 ? { words: 'Plan tomorrow', press: onPlanTomorrow } : { words: 'Plan today', press: openToday };
  })();

  return (
    <section className="page home" aria-label="Productivity Hub Home">
      {hasPicture && <Sky sailed={isRead ? done : 0} />}
      <header className="hello">
        <p className="home-date">
          {now.toLocaleDateString(undefined, { weekday: length, month: length, day: 'numeric' })}
        </p>
        <h1 className="home-greeting">{name ? `${greeting}, ${name}` : greeting}</h1>
      </header>
      {/* Its room is there from the start, so nothing jumps when the reminders have been read. */}
      <div className="home-now">
        {isRead && (
          <>
            <button type="button" className="home-count" data-opens={leafKey('today')} onClick={openToday}>
              <span data-leaf-words>{count}</span>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            {main && (
              <button type="button" className="btn btn-primary home-start" data-opens={leafKey('start')} onClick={main.press}>
                {main.words}
              </button>
            )}
          </>
        )}
      </div>
      <HomeBar reminders={reminders} onNavigate={onNavigate} found={found} typed={typed} />
      {/* As much room as above the line. Whoever does not know the app yet can read here what it does with their data. */}
      <div className="home-below">{status === 'guest' && <Foot onAbout={onAbout} />}</div>
    </section>
  );
}

/** Two minutes run while somebody looks at another page. The button says how long still. */
function GoOn({ run }: { run: StartRun }) {
  const [left, setLeft] = useState(() => secondsLeft(run, Date.now()));
  const isTicking = run.kind === 'timer' && run.endsAt !== null && left > 0;
  useEffect(() => {
    setLeft(secondsLeft(run, Date.now()));
    if (!isTicking) return;
    const timer = window.setInterval(() => setLeft(secondsLeft(run, Date.now())), 500);
    return () => window.clearInterval(timer);
  }, [run, isTicking]);
  if (!isTicking) return 'Go on';
  return (
    <>
      Go on
      <span className="home-left tabular-nums" aria-hidden="true">{clock(left)}</span>
    </>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
