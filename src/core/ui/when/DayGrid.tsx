import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type SyntheticEvent
} from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  WEEKDAY_NAMES,
  dayByKey,
  dayNumber,
  isOnPage,
  pageName,
  pageOf,
  pageWith,
  turnedPage,
  weeksOf,
  type CalendarPage
} from '../../../domain/reminders/calendarPages';
import { placeOf, repeats, withDay } from '../../../domain/reminders/choosing';
import { loadOfDays, loadWords } from '../../../domain/reminders/dayLoad';
import { dayTitle } from '../../../domain/reminders/inWords';
import { occursOnDate } from '../../../domain/reminders/occurrence';
import { parseIsoDate, toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { isStill } from '../isStill';
import { MonthChoice } from './MonthChoice';
import './dayGrid.css';

interface DayGridProps {
  value: ReminderSchedule | null;
  now: Date;
  /** All reminders, to show how much is on a day already. Without them there are only the days. */
  reminders?: readonly ReminderItem[];
  /** The one that gets the day. It does not count, or its own day would look fuller because of it. */
  reminderId?: string;
  /** The month it opens at, as YYYY-MM, while no day is chosen. Else it begins with this week. */
  month?: string;
  /** It is the answer to a question, so the keyboard comes in here (`data-first-answer`). */
  isAsking?: boolean;
  onChange: (next: ReminderSchedule) => void;
}

const dayUnder = (event: SyntheticEvent) =>
  (event.target as Element).closest<HTMLElement>('[data-date]')?.dataset.date ?? null;

/** A finger points at nothing, it presses. A phone can still tell of a mouse where it has pressed last. */
const isPointing = ({ pointerType }: PointerEvent) =>
  pointerType !== 'touch' && (window.matchMedia?.('(hover: hover)').matches ?? true);

/**
 * Six weeks, beginning with this one, because what is over needs no room. The line under a day gets
 * longer the more is on it, so a full day shows before it is chosen. The name on top leads to every
 * other month.
 */
export function DayGrid({ value, now, reminders, reminderId, month, isAsking = false, onChange }: DayGridProps) {
  const today = toIsoDate(now);
  const { day: chosen } = placeOf(value, now);
  const [page, setPage] = useState<CalendarPage>(() => {
    if (chosen) return pageWith(chosen, now);
    return month && month > today.slice(0, 7) ? month : null;
  });
  /** The year whose months are offered, or null while the days are there. */
  const [year, setYear] = useState<number | null>(null);
  /** The day the keyboard went to, and the one the mouse or the keyboard is on right now. */
  const [reached, setReached] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const name = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);

  // A day that was chosen in words, or with a time, can lie on another page.
  const [followed, setFollowed] = useState(chosen);
  if (chosen !== followed) {
    setFollowed(chosen);
    setReached(null);
    if (chosen && !isOnPage(chosen, page, now)) {
      setPage(pageWith(chosen, now));
      setYear(null);
    }
  }

  const weeks = useMemo(() => weeksOf(page, parseIsoDate(today)), [page, today]);
  const load = useMemo(
    () => (reminders ? loadOfDays(reminders, weeks.flat(), now, reminderId) : null),
    [reminders, reminderId, weeks, now]
  );
  // The keyboard comes in at one day and goes on from there with the arrows.
  const first = page && `${page}-01`;
  const entry = [reached, chosen, ...(isAsking ? [first, today] : [today, first])].find((day) => day && isOnPage(day, page, now));
  const told = pointed ?? chosen;
  /** A day with its year is written short, or it would not fit below the calendar. */
  const inOneLine = (day: string) => dayTitle(day, now, { short: dayTitle(day, now).endsWith(day.slice(0, 4)) });
  /** What is there only helps with a day that is still to come. */
  const thingsOn = (day: string) => (load && day >= today ? loadWords(load.get(day)) : '');

  const press = (day: string, clicks: number) => {
    if (day !== chosen) return onChange(withDay(value, day, now));
    // Pressed again it is taken off, but not by a double click. A rhythm cannot be without its day.
    if (value && !repeats(value) && clicks < 2) onChange({ ...value, date: null });
  };

  const turn = (step: 1 | -1) => {
    if (year !== null) setYear(year + step);
    else setPage(turnedPage(page, step, now));
    if (isStill()) return;
    body.current?.animate?.(
      [
        { opacity: 0, transform: `translateX(${step * 10}px)` },
        { opacity: 1, transform: 'none' }
      ],
      { duration: 220, easing: 'cubic-bezier(0.3, 0.6, 0.25, 1)' }
    );
  };

  const goByKey = (event: KeyboardEvent) => {
    const from = dayUnder(event);
    const hasModifier = event.altKey || event.ctrlKey || event.metaKey;
    const to = from && !hasModifier && dayByKey(from, event.key, event.shiftKey);
    if (!to) return;
    event.preventDefault();
    flushSync(() => {
      setReached(to);
      if (!isOnPage(to, page, now)) setPage(pageWith(to, now));
    });
    body.current?.querySelector<HTMLElement>(`[data-date="${to}"]`)?.focus();
  };

  /** From the months back to the days. */
  const showDays = () => {
    setYear(null);
    name.current?.focus();
  };

  const of = year === null ? 'month' : 'year';
  return (
    <div
      className="when-cal"
      onKeyDown={(event) => {
        // Among the months, Escape goes back to the days. Only the next one closes everything.
        if (event.key !== 'Escape' || year === null) return;
        event.stopPropagation();
        showDays();
      }}
    >
      <div className="when-top">
        <button
          ref={name}
          type="button"
          className="when-name"
          title="Another month or year"
          aria-expanded={year !== null}
          onClick={() => {
            const next = page ?? toIsoDate(new Date(now.getFullYear(), now.getMonth() + 1, 1));
            setYear(year === null ? Number(next.slice(0, 4)) : null);
          }}
        >
          <span aria-live="polite">{year === null ? pageName(page, now) : 'Which month?'}</span>
        </button>
        <button type="button" className="icon-btn" aria-label={`Previous ${of}`} title={`Previous ${of}`} onClick={() => turn(-1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <button type="button" className="icon-btn" aria-label={`Next ${of}`} title={`Next ${of}`} onClick={() => turn(1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>

      <div ref={body} className={`when-body${year === null ? '' : ' is-away'}`}>
        <div
          role="grid"
          aria-label="Days"
          className="when-grid"
          onKeyDown={goByKey}
          onFocus={(event) => setPointed(dayUnder(event))}
          onBlur={() => setPointed(null)}
          onPointerOver={(event) => isPointing(event) && setPointed(dayUnder(event))}
          onPointerLeave={() => setPointed(null)}
        >
          <div role="row" className="when-week">
            {WEEKDAY_NAMES.map((weekday) => (
              <span key={weekday} role="columnheader" aria-label={weekday}>
                {weekday[0]}
              </span>
            ))}
          </div>
          {weeks.map((week, row) => (
            <div key={week[0]} role="row" className="when-week">
              {week.map((day, column) => {
                const number = Number(day.slice(8));
                const special = (day >= today && load?.get(day)?.special) || 0;
                const comesToo = day !== chosen && day >= today && repeats(value) && occursOnDate(value, parseIsoDate(day));
                const classes = [
                  'when-day',
                  day < today && 'is-over',
                  comesToo && 'comes-too',
                  number === 1 && column > 0 && 'begins-month',
                  number <= 7 && row > 0 && 'under-month'
                ];
                return (
                  <button
                    key={day}
                    type="button"
                    role="gridcell"
                    data-date={day}
                    className={classes.filter(Boolean).join(' ')}
                    aria-label={[dayTitle(day, now), thingsOn(day)].filter(Boolean).join(', ')}
                    aria-selected={day === chosen}
                    aria-current={day === today ? 'date' : undefined}
                    tabIndex={day === entry ? 0 : -1}
                    data-first-answer={(isAsking && day === entry) || undefined}
                    onClick={(event) => press(day, event.detail)}
                  >
                    <b>{dayNumber(day)}</b>
                    {special > 0 && <i style={{ '--n': Math.min(special, 4) } as CSSProperties} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        {year !== null && (
          <MonthChoice
            year={year}
            shown={page ?? today.slice(0, 7)}
            now={now}
            onChoose={(month) => {
              setPage(pageOf(month, now));
              setReached(null);
              showDays();
            }}
          />
        )}
      </div>
      {/* The name of every day says the same to a screen reader. */}
      <p className="when-tell" aria-hidden="true">
        {told && [inOneLine(told), thingsOn(told)].filter(Boolean).join(' · ')}
      </p>
    </div>
  );
}
