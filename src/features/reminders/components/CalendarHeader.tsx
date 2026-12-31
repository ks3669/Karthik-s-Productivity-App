import { useLayoutEffect, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { nameLeaf } from '../../../core/ui/leaves';
import { PageHeader } from '../../../core/ui/PageHeader';
import type { CalendarOnShow } from '../hooks/useCalendarOnShow';
import { useNarrow } from '../../../core/ui/useNarrow';
import { daysOnShow, monthOnShow, type CalendarView } from './calendarModel';
import { monthName, weekTitle } from './calendarWords';

const VIEWS: Array<[CalendarView, string]> = [['week', 'Week'], ['month', 'Month']];
const WAYS = [['Previous', -1, ChevronLeft], ['Next', 1, ChevronRight]] as const;

interface CalendarHeaderProps {
  calendar: CalendarOnShow;
  now: Date;
  /** The line to add one is open. */
  isAdding: boolean;
  onAdd: () => void;
  /** Finding, and the menu of the page. */
  children: ReactNode;
}

/**
 * The top of the calendar: which month or week it is, the ways to others, and one button to add something. On a phone
 * only the name and that button are in the top line, and the others stand below it.
 */
export function CalendarHeader({ calendar, now, isAdding, onAdd, children }: CalendarHeaderProps) {
  const isNarrow = useNarrow();
  const { view, show, offset, turn, turnTo } = calendar;
  const days = daysOnShow(view, offset, now);
  const [first, last] = [days[0]!, days.at(-1)!];
  const month = monthOnShow(offset, now);
  const isWeek = view === 'week';
  const back = isWeek ? 'Week' : monthName(month);
  // What is opened here says that it leads back to "December".
  useLayoutEffect(() => {
    nameLeaf('page', back);
    return () => nameLeaf('page', null);
  }, [back]);

  const today = offset !== 0 && (
    <button type="button" className="btn plain" onClick={() => turnTo(0)}>
      Today
    </button>
  );
  const range = (
    <div className="seg cal-range" role="group" aria-label="Calendar range">
      {VIEWS.map(([one, word]) => (
        <button key={one} type="button" aria-pressed={view === one} onClick={() => show(one)}>
          {word}
        </button>
      ))}
    </div>
  );
  const arrows = (
    <span className="cal-arrows">
      {WAYS.map(([word, by, Sign]) => (
        <button
          key={word}
          type="button"
          className="icon-btn"
          aria-label={`${word} ${view}`}
          title={`${word} ${view}`}
          onClick={() => turn(by)}
        >
          <Sign size={18} aria-hidden="true" />
        </button>
      ))}
    </span>
  );

  return (
    <>
      <PageHeader
        title={
          <span className={`cal-name${isWeek ? ' is-week' : ''}`} aria-live="polite">
            {isWeek ? weekTitle(first, last) : monthName(month)}{' '}
            <span className="cal-year">{(isWeek ? last : month).getFullYear()}</span>
          </span>
        }
      >
        {!isNarrow && <>{children}{today}{range}{arrows}</>}
        <button
          type="button"
          className="icon-btn cal-add"
          aria-expanded={isAdding}
          aria-label="Add a reminder"
          title="Add a reminder"
          onClick={onAdd}
        >
          <Plus size={22} aria-hidden="true" />
        </button>
      </PageHeader>
      {isNarrow && (
        <div className="cal-tools">
          {arrows}
          {today}
          <span className="cal-tools-end">{range}{children}</span>
        </div>
      )}
    </>
  );
}
