import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useAuth } from '../../core/auth/AuthContext';
import { NotificationButton } from '../../core/contributions/Contributions';
import type { AppView } from '../../core/theme/ThemeContext';
import { InLeaf } from '../../core/ui/LeafPlaces';
import { useEmailReview } from '../gmail/useEmailReview';
import { Days } from './components/Days';
import { Foot } from './components/Foot';
import { Ideas } from './components/Ideas';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import { dayAtAGlance } from './days';
import type { HomeLine } from './homeLine';
import type { HomeReminders } from './reminders';
import './today.css';
import './days.css';

interface TodayPageProps {
  /** The leaf it stands in. */
  at: string;
  reminders: HomeReminders;
  /** How long one round of the focus timer is. */
  focusMinutes: number;
  prefetchService: (view: AppView) => void;
  onNavigate: (view: AppView) => void;
  /** What is typed in the white line. It outlives the page. */
  typed?: HomeLine;
}

/**
 * What lies behind the number on Home: today from morning to night, the line to find or add anything, and the next
 * days. Somebody who only wants to begin never has to see it.
 */
export function TodayPage({ at, reminders, focusMinutes, prefetchService, onNavigate, typed }: TodayPageProps) {
  const { status } = useAuth();
  const { reviewState } = useEmailReview();
  const { now, all } = reminders;
  const { count, said, isFree } = useMemo(() => dayAtAGlance(all, now), [all, now]);
  const toReview = status === 'authenticated' ? reviewState.items.length : 0;
  const near = () => prefetchService('reminder');

  return (
    <InLeaf
      at={at}
      name={count}
      ends={
        <button type="button" className="icon-btn" aria-label="Open in Reminders" title="Open in Reminders" onMouseEnter={near} onClick={() => onNavigate('reminder')}>
          <ArrowUpRight size={19} aria-hidden="true" />
        </button>
      }
    >
      <div className="today">
        <h1 className="leaf-title" data-leaf-title>{count}</h1>
        <p className="today-said">{said}</p>
        <UniversalSearchBar
          reminders={all}
          onNavigate={onNavigate}
          onAdd={reminders.add}
          onAddMany={reminders.addMany}
          takenBack={reminders.takenBack}
          typed={typed}
        />
        {isFree && <Ideas focusMinutes={focusMinutes} prefetchService={prefetchService} onSelect={onNavigate} />}
        <NotificationButton placement="home" />
        {toReview > 0 && (
          <button type="button" className="btn plain is-strong home-mails" onClick={() => onNavigate('reminder')}>
            {toReview === 1 ? 'One reminder' : `${toReview} reminders`} found in your mails, to keep or not
          </button>
        )}
        <Days reminders={reminders} onOpenAll={() => onNavigate('reminder')} onNear={near} />
        <Foot onAbout={() => onNavigate('about')} />
      </div>
    </InLeaf>
  );
}
