import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { occursOnDate } from '../../../domain/reminders/occurrence';
import { formatScheduleSummary, formatTime12h, hasActiveSchedule, toIsoDate } from '../../../domain/reminders/schedule';
import {
  CALENDAR_WEEKDAYS,
  buildCalendarMonthGrid,
  buildCalendarWeekDays,
  type CalendarDayBucket
} from './calendarModel';
import './calendar.css';

export interface AgendaDayBucket {
  iso: string;
  date: Date;
  label: string;
  sublabel: string;
  isToday: boolean;
  items: ReminderItem[];
}

export type CalendarViewMode = 'week' | 'month';

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

/**
 * Kept exported for backwards compatibility with existing schedule tests.
 * Groups active reminders into a 7-day rolling agenda window and an unscheduled list.
 */
export function buildWeekAgendaDays(
  reminders: ReminderItem[],
  weekOffset: number,
  refDate = new Date()
): { days: AgendaDayBucket[]; unscheduled: ReminderItem[] } {
  const startDay = addDays(refDate, weekOffset * 7);
  const todayIso = toIsoDate(refDate);
  const tomorrowIso = toIsoDate(addDays(refDate, 1));

  const days: AgendaDayBucket[] = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(startDay, i);
    const iso = toIsoDate(date);
    const isToday = iso === todayIso;
    const isTomorrow = iso === tomorrowIso;
    const weekday = date.toLocaleDateString(undefined, { weekday: 'short' });
    const monthDay = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

    const occurring = reminders
      .filter((rem) => occursOnDate(rem.schedule, date))
      .sort((a, b) => {
        const tA = a.schedule?.time ?? '99:99';
        const tB = b.schedule?.time ?? '99:99';
        return tA.localeCompare(tB);
      });

    days.push({
      iso,
      date,
      label: isToday ? 'Today' : isTomorrow ? 'Tomorrow' : weekday,
      sublabel: isToday || isTomorrow ? `${weekday} · ${monthDay}` : monthDay,
      isToday,
      items: occurring
    });
  }

  const unscheduled = reminders.filter((rem) => !hasActiveSchedule(rem.schedule));
  return { days, unscheduled };
}

interface WeekAgendaViewProps {
  reminders: ReminderItem[];
  weekOffset: number;
  onChangeWeekOffset: (next: number) => void;
  onSelectReminder: (id: string) => void;
  renderReminderCard: (rem: ReminderItem) => ReactNode;
}

const WEEK_CHIP_PREVIEW_LIMIT = 5;
const MONTH_PREVIEW_LIMIT = 2;

export function WeekAgendaView({
  reminders,
  weekOffset,
  onChangeWeekOffset,
  onSelectReminder,
  renderReminderCard
}: WeekAgendaViewProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedIso, setSelectedIso] = useState<string | null>(null);

  const weekData = useMemo(
    () => buildCalendarWeekDays(reminders, weekOffset),
    [reminders, weekOffset]
  );

  const monthData = useMemo(
    () => buildCalendarMonthGrid(reminders, monthOffset),
    [reminders, monthOffset]
  );

  const visibleDays: CalendarDayBucket[] =
    viewMode === 'week' ? weekData.days : monthData.cells;

  const selectedDay = useMemo(
    () => (selectedIso ? visibleDays.find((d) => d.iso === selectedIso) ?? null : null),
    [selectedIso, visibleDays]
  );

  // Close the day below the calendar when the range on show no longer has it.
  useEffect(() => {
    if (selectedIso && !visibleDays.some((d) => d.iso === selectedIso)) {
      setSelectedIso(null);
    }
  }, [selectedIso, visibleDays]);

  // The chosen day opens below the calendar, which can be off the screen on a phone.
  const pickedDay = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selectedIso) pickedDay.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selectedIso]);

  const unscheduled = viewMode === 'week' ? weekData.unscheduled : monthData.unscheduled;

  const rangeLabel = useMemo(() => {
    if (viewMode === 'month') return monthData.monthLabel;
    const first = weekData.days[0]?.date;
    const last = weekData.days[6]?.date;
    if (!first || !last) return '';
    const startText = first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const endText = last.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    return `${startText} – ${endText}`;
  }, [viewMode, weekData.days, monthData.monthLabel]);

  const atCurrent = viewMode === 'week' ? weekOffset === 0 : monthOffset === 0;

  const handleToggleDay = (iso: string) => {
    setSelectedIso((prev) => (prev === iso ? null : iso));
  };

  const move = (by: number) =>
    viewMode === 'week' ? onChangeWeekOffset(weekOffset + by) : setMonthOffset((mOff) => mOff + by);

  const show = (mode: CalendarViewMode) => {
    setViewMode(mode);
    setSelectedIso(null);
  };

  /** The first few reminders of a day. On a phone the month has room for dots and a number only. */
  const dayItems = (day: CalendarDayBucket, limit: number) =>
    day.items.length > 0 && (
      <ul className="cal-items">
        {day.items.slice(0, limit).map((rem) => (
          <li key={`${day.iso}-${rem.id}`} className="cal-item" title={`${rem.title} · ${formatScheduleSummary(rem.schedule)}`}>
            <span className="dot" data-kind={rem.category ?? rem.tag} aria-hidden="true" />
            <span className="cal-item-text">
              {rem.schedule?.time && (
                <span className="count">{formatTime12h(rem.schedule.time).replace(':00 ', '\u00a0')} </span>
              )}
              {rem.title}
            </span>
          </li>
        ))}
        {day.items.length > limit && (
          <li className="cal-more">
            +{day.items.length - limit}
            <span> more</span>
          </li>
        )}
      </ul>
    );

  return (
    <div
      className="cal-shell"
      role="group"
      aria-label={viewMode === 'week' ? 'Current Week Calendar' : 'Month Calendar'}
    >
      <div className="cal-head">
        <h2 className="cal-range">{rangeLabel}</h2>
        <div className="seg" role="group" aria-label="Calendar range">
          <button type="button" aria-pressed={viewMode === 'week'} onClick={() => show('week')}>
            Week
          </button>
          <button type="button" aria-pressed={viewMode === 'month'} onClick={() => show('month')}>
            Month
          </button>
        </div>
        <div className="cal-nav">
          <button
            type="button"
            onClick={() => move(-1)}
            aria-label={viewMode === 'week' ? 'Previous week' : 'Previous month'}
            title={viewMode === 'week' ? 'Previous week' : 'Previous month'}
            className="icon-btn"
          >
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => (viewMode === 'week' ? onChangeWeekOffset(0) : setMonthOffset(0))}
            disabled={atCurrent}
            className="btn btn-ghost"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            aria-label={viewMode === 'week' ? 'Next week' : 'Next month'}
            title={viewMode === 'week' ? 'Next week' : 'Next month'}
            className="icon-btn"
          >
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        </div>
      </div>

      {viewMode === 'week' ? (
        <div className="cal-week">
          {weekData.days.map((day) => (
            <button
              key={day.iso}
              type="button"
              aria-pressed={selectedIso === day.iso}
              aria-label={`${day.label} ${day.sublabel}, ${day.items.length} ${day.items.length === 1 ? 'reminder' : 'reminders'}`}
              onClick={() => handleToggleDay(day.iso)}
              className={`cal-day${day.isToday ? ' is-today' : ''}`}
            >
              <span className="cal-day-head">
                <span className="cal-dow">{day.weekdayShort}</span>
                <span className="cal-num">{day.dayNumber}</span>
              </span>
              {dayItems(day, WEEK_CHIP_PREVIEW_LIMIT)}
            </button>
          ))}
        </div>
      ) : (
        <div className="cal-month">
          {CALENDAR_WEEKDAYS.map((dow) => (
            <div key={dow} className="cal-dow" aria-hidden="true">{dow}</div>
          ))}
          {monthData.cells.map((cell) => (
            <button
              key={cell.iso}
              type="button"
              aria-pressed={selectedIso === cell.iso}
              aria-label={`${cell.date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${cell.items.length} ${cell.items.length === 1 ? 'reminder' : 'reminders'}`}
              onClick={() => handleToggleDay(cell.iso)}
              className={`cal-day${cell.inCurrentMonth ? '' : ' is-outside'}${cell.isToday ? ' is-today' : ''}`}
            >
              <span className="cal-num">{cell.dayNumber}</span>
              {dayItems(cell, MONTH_PREVIEW_LIMIT)}
            </button>
          ))}
        </div>
      )}

      {selectedDay && (
        <section ref={pickedDay} className="cal-picked" aria-label={`Reminders for ${selectedDay.date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`}>
          <div className="cal-picked-head">
            <h3 className="cal-range">
              {selectedDay.date.toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'long',
                day: 'numeric'
              })}
            </h3>
            <button
              type="button"
              onClick={() => setSelectedIso(null)}
              aria-label="Close day reminders"
              title="Close"
              className="icon-btn"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {selectedDay.items.length === 0 ? (
            <p className="hint">Nothing scheduled on this day yet.</p>
          ) : (
            <div className="rem-list">
              {selectedDay.items.map((rem) => (
                <div key={`${selectedDay.iso}-${rem.id}`}>{renderReminderCard(rem)}</div>
              ))}
            </div>
          )}
        </section>
      )}

      {unscheduled.length > 0 && (
        <section aria-label="Unscheduled reminders">
          <h3 className="section-label">
            No date yet <span className="count">{unscheduled.length}</span>
          </h3>
          <div className="cal-undated">
            {unscheduled.map((rem) => (
              <button
                key={rem.id}
                type="button"
                onClick={() => onSelectReminder(rem.id)}
                className="chip chip-fill"
              >
                <span className="truncate">{rem.title}</span>
                {rem.tag !== 'General' && (
                  <span className="rem-tag">
                    <span className="dot" data-kind={rem.tag} aria-hidden="true" />
                    {rem.tag}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
