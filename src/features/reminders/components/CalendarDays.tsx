import { leafKey } from '../../../core/ui/leaves';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import { whileCarried } from '../carry/calendarPlace';
import type { CalendarCarry } from '../carry/useCarryInCalendar';
import { CalendarEntry, CalendarGap } from './CalendarEntry';
import { MOST_ON_A_DAY, firstOf, specialFirst, turnOf, type CalendarDay, type CalendarView, type DoneByDay } from './calendarModel';
import { dayLabel, howMany, weekdayName } from './calendarWords';

interface EntriesProps extends CalendarCarry {
  /** Their day, or null for "Any day", and its number on the page. */
  day: string | null;
  slot: number;
  items: readonly ListedReminder[];
  /** What was done of it. It stands below the others, as far as there is room. */
  done?: readonly ListedReminder[];
  /** Puts them in another order than that of the clock. */
  arrange?: typeof specialFirst;
  /** How many there is room for. */
  most: number;
  /** Only dots, which cannot say how many more there are. */
  isDots?: boolean;
  now: Date;
  isCut?: (item: ListedReminder) => boolean;
  /** Shows all of them. */
  onMore: (from: HTMLElement) => void;
}

const NONE: readonly ListedReminder[] = [];

/** Reminders below each other, or as many as there is room for and how many more there are. */
export function CalendarEntries({
  day,
  slot,
  items,
  done = NONE,
  arrange = (all) => [...all],
  most,
  isDots = false,
  now,
  isCut,
  onMore,
  inHand,
  held,
  landed
}: EntriesProps) {
  const here = whileCarried(day, items, inHand);
  const isHeld = held?.slot === slot;
  if (here.items.length + done.length === 0 && !isHeld) return null;
  const isGap = (item: ListedReminder) => item.reminder.id === here.gap;
  const isLanded = (item: ListedReminder) => turnOf(item) === landed?.turn;
  const all = [...arrange(here.items), ...done];
  const { shown, more } = firstOf(all, most, (item) => isGap(item) || isLanded(item), !isDots);
  const line = (item: ListedReminder, className?: string) => (
    <li key={turnOf(item)} className={className}>
      <CalendarEntry item={item} now={now} isCut={isCut?.(item) ?? false} isDone={done.includes(item)} />
    </li>
  );
  const lines = shown.map((item) =>
    isGap(item) ? (
      <li key="gap" className="cal-gap" aria-hidden="true">
        <CalendarGap item={item} />
      </li>
    ) : (
      line(item, landed?.isLit && isLanded(item) ? 'cal-lit' : undefined)
    )
  );
  if (isHeld) lines.splice(held.at, 0, line(held.item, 'cal-held'));
  return (
    <ul className="cal-items">
      {lines}
      {more > 0 && !isDots && (
        <li>
          <button type="button" className="cal-more" tabIndex={-1} onClick={(event) => onMore(event.currentTarget)}>
            {more}
            <span> more</span>
          </button>
        </li>
      )}
    </ul>
  );
}

interface CalendarDaysProps extends CalendarCarry {
  view: CalendarView;
  days: readonly CalendarDay[];
  done: DoneByDay;
  /** The first day of the month on show. Days of the months around it are paler. */
  month: Date;
  now: Date;
  /** On a phone the names of the days are one letter, and a day opens on its own. */
  isNarrow: boolean;
  /** The day that is open beside them. */
  openDay: string | null;
  onDay: (iso: string, from: HTMLElement) => void;
}

/** It may have more words than a day of the week shows. */
const isLong = ({ reminder }: ListedReminder) => reminder.title.length > 40;
const always = () => true;

/**
 * The days next to each other. The whole of a day can be pressed. Its number is the button, so the
 * keyboard and a screen reader have one for each day. A day keeps its place on the page when the week turns.
 */
export function CalendarDays({
  view,
  days,
  done,
  month,
  now,
  isNarrow,
  openDay,
  onDay,
  ...carried
}: CalendarDaysProps) {
  const isMonth = view === 'month';
  /** The day around a part of it. The page of a day grows out of all of it. */
  const press = (iso: string, part: Element) => onDay(iso, part.closest<HTMLElement>('.cal-day')!);
  return (
    <>
      {isMonth &&
        days.slice(0, 7).map(({ date }, weekday) => (
          <span key={`weekday-${weekday}`} className="cal-dow" aria-hidden="true">
            {weekdayName(date, undefined, isNarrow ? 'narrow' : 'short')}
          </span>
        ))}
      {days.map((day, place) => {
        const { iso, date, isToday, isOver, items } = day;
        const here = whileCarried(iso, items, carried.inHand);
        const is = {
          'is-today': isToday,
          'is-past': isOver,
          'is-outside': isMonth && date.getMonth() !== month.getMonth(),
          'is-open': openDay === iso,
          'is-under': here.gap !== undefined
        };
        return (
          <div
            key={place}
            data-day={iso}
            data-opens={isNarrow ? leafKey('day', iso) : undefined}
            className={['cal-day', ...Object.entries(is).flatMap(([name, isSo]) => (isSo ? [name] : []))].join(' ')}
            onClick={(event) => {
              if (!(event.target as Element).closest('button')) press(iso, event.currentTarget);
            }}
          >
            <div className="cal-day-head">
              {!isMonth && <span aria-hidden="true">{weekdayName(date)}</span>}
              <button
                type="button"
                className="cal-num"
                aria-pressed={isNarrow ? undefined : openDay === iso}
                aria-label={dayLabel(day, view, now, done.get(iso)?.length)}
                data-tooltip={items.length > 0 ? howMany(items.length) : undefined}
                data-leaf-words
                onClick={(event) => press(iso, event.currentTarget)}
              >
                {date.getDate()}
              </button>
            </div>
            <CalendarEntries
              {...carried}
              day={iso}
              slot={place}
              items={items}
              done={done.get(iso)}
              arrange={isMonth ? specialFirst : undefined}
              isDots={isMonth && isNarrow}
              most={MOST_ON_A_DAY[isMonth && isNarrow ? 'dots' : view]}
              now={now}
              isCut={isMonth ? always : isLong}
              onMore={(from) => press(iso, from)}
            />
            {!isMonth && !isOver && here.items.length === 0 && !done.has(iso) && (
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
