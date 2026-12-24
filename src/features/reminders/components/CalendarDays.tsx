import type { ListedReminder } from '../../../domain/reminders/listGroups';
import { CalendarEntry } from './CalendarEntry';
import { MOST_ON_A_DAY, firstOf, specialFirst, type CalendarDay, type CalendarView } from './calendarModel';
import { dayLabel, howMany, weekdayName } from './calendarWords';

interface EntriesProps {
  items: readonly ListedReminder[];
  /** How many there is room for. */
  most: number;
  now: Date;
  isCut?: (item: ListedReminder) => boolean;
  onEntry: (id: string) => void;
  /** Shows all of them. */
  onMore: () => void;
}

/** Reminders below each other, or as many as there is room for and how many more there are. */
export function CalendarEntries({ items, most, now, isCut, onEntry, onMore }: EntriesProps) {
  if (items.length === 0) return null;
  const { shown, more } = firstOf(items, most);
  return (
    <ul className="cal-items">
      {shown.map((item) => (
        <li key={`${item.reminder.id}@${item.day}`}>
          <CalendarEntry
            item={item}
            now={now}
            isCut={isCut?.(item) ?? false}
            onPress={() => onEntry(item.reminder.id)}
          />
        </li>
      ))}
      {more > 0 && (
        <li>
          <button type="button" className="cal-more" tabIndex={-1} onClick={onMore}>
            {more}
            <span> more</span>
          </button>
        </li>
      )}
    </ul>
  );
}

interface CalendarDaysProps {
  view: CalendarView;
  days: readonly CalendarDay[];
  /** The first day of the month on show. Days of the months around it are paler. */
  month: Date;
  now: Date;
  /** The day that is open below. */
  openDay: string | null;
  onDay: (iso: string) => void;
  onEntry: (iso: string, id: string) => void;
}

/** It may have more words than a day of the week shows. */
const isLong = ({ reminder }: ListedReminder) => reminder.title.length > 40;
const always = () => true;

/**
 * The days next to each other. The whole of a day can be pressed. Its number is the button, so the
 * keyboard and a screen reader have one for each day. A day keeps its place on the page when the week turns.
 */
export function CalendarDays({ view, days, month, now, openDay, onDay, onEntry }: CalendarDaysProps) {
  const isMonth = view === 'month';
  return (
    <>
      {isMonth &&
        days.slice(0, 7).map(({ date }, weekday) => (
          <span key={`weekday-${weekday}`} className="cal-dow" aria-hidden="true">
            {weekdayName(date)}
          </span>
        ))}
      {days.map((day, place) => {
        const { iso, date, isToday, isOver, items } = day;
        const isOutside = isMonth && date.getMonth() !== month.getMonth();
        const isOpen = openDay === iso;
        return (
          <div
            key={place}
            data-day={iso}
            className={`cal-day${isToday ? ' is-today' : ''}${isOutside ? ' is-outside' : ''}${isOpen ? ' is-open' : ''}`}
            onClick={(event) => {
              if (!(event.target as Element).closest('button')) onDay(iso);
            }}
          >
            <div className="cal-day-head">
              {!isMonth && <span aria-hidden="true">{weekdayName(date)}</span>}
              <button
                type="button"
                className="cal-num"
                aria-pressed={isOpen}
                aria-label={dayLabel(day, view, now)}
                data-tooltip={items.length > 0 ? howMany(items.length) : undefined}
                onClick={() => onDay(iso)}
              >
                {date.getDate()}
              </button>
            </div>
            <CalendarEntries
              items={isMonth ? specialFirst(items) : items}
              most={MOST_ON_A_DAY[view]}
              now={now}
              isCut={isMonth ? always : isLong}
              onEntry={(id) => onEntry(iso, id)}
              onMore={() => onDay(iso)}
            />
            {!isMonth && !isOver && items.length === 0 && (
              <span className="cal-free" aria-hidden="true">
                Free
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}
