import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Repeat, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { formatTime12h, hasActiveSchedule, toIsoDate } from '../../../domain/reminders/schedule';
import { doesScheduleOccurOnDate } from '../utils/notifications';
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
      .filter((rem) => rem.schedule && doesScheduleOccurOnDate(rem.schedule, date))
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

const WEEK_CHIP_PREVIEW_LIMIT = 3;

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

  // Close the thought panel if the user navigates away to a range that doesn't include that day.
  useEffect(() => {
    if (selectedIso && !visibleDays.some((d) => d.iso === selectedIso)) {
      setSelectedIso(null);
    }
  }, [selectedIso, visibleDays]);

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

  return (
    <div
      className="cal-shell"
      aria-label={viewMode === 'week' ? 'Current Week Calendar' : 'Month Calendar'}
    >
      <div className="agenda-header-bar">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2">
            <CalendarDays size={16} aria-hidden="true" />
            <span className="font-bold text-[0.9rem]">{rangeLabel}</span>
          </div>

          <div className="cal-mode-switch" role="group" aria-label="Calendar range">
            <button
              type="button"
              aria-pressed={viewMode === 'week'}
              onClick={() => {
                setViewMode('week');
                setSelectedIso(null);
              }}
              className={`cal-mode-btn${viewMode === 'week' ? ' active' : ''}`}
            >
              Week
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'month'}
              onClick={() => {
                setViewMode('month');
                setSelectedIso(null);
              }}
              className={`cal-mode-btn${viewMode === 'month' ? ' active' : ''}`}
            >
              Month
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              viewMode === 'week'
                ? onChangeWeekOffset(weekOffset - 1)
                : setMonthOffset((mOff) => mOff - 1)
            }
            aria-label={viewMode === 'week' ? 'Previous week' : 'Previous month'}
            className="sched-nav-btn"
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (viewMode === 'week') onChangeWeekOffset(0);
              else setMonthOffset(0);
            }}
            disabled={atCurrent}
            className="doc-tool-btn text-[0.75rem]"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() =>
              viewMode === 'week'
                ? onChangeWeekOffset(weekOffset + 1)
                : setMonthOffset((mOff) => mOff + 1)
            }
            aria-label={viewMode === 'week' ? 'Next week' : 'Next month'}
            className="sched-nav-btn"
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Connected "thought" expansion rising above the calendar grid when a day is clicked */}
      <AnimatePresence initial={false}>
        {selectedDay && (
          <m.div
            key="cal-thought-panel"
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="cal-thought-wrap"
            style={{ '--connector-col': selectedDay.weekdayIndex } as CSSProperties}
            role="region"
            aria-label={`Reminders for ${selectedDay.date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`}
          >
            <div className="cal-thought-card">
              <div className="cal-thought-head">
                <div className="cal-thought-title">
                  <span>
                    {selectedDay.date.toLocaleDateString(undefined, {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric'
                    })}
                  </span>
                  <span className="cal-thought-count">
                    {selectedDay.items.length} {selectedDay.items.length === 1 ? 'reminder' : 'reminders'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIso(null)}
                  aria-label="Close day reminders"
                  className="cal-thought-close"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>

              {selectedDay.items.length === 0 ? (
                <div className="cal-thought-empty">Nothing scheduled on this day yet.</div>
              ) : (
                <div className="cal-thought-list">
                  {selectedDay.items.map((rem) => (
                    <div key={`${selectedDay.iso}-${rem.id}`}>
                      {renderReminderCard(rem)}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="cal-thought-stem-track" aria-hidden="true">
              <div className="cal-thought-stem">
                <span className="cal-thought-stem-line" />
                <span className="cal-thought-stem-dot" />
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {viewMode === 'week' ? (
        <div className="cal-week-grid">
          {weekData.days.map((day) => {
            const isSelected = selectedIso === day.iso;
            const visibleItems = day.items.slice(0, WEEK_CHIP_PREVIEW_LIMIT);
            const overflowCount = day.items.length - visibleItems.length;
            return (
              <button
                key={day.iso}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${day.label} ${day.sublabel}, ${day.items.length} ${day.items.length === 1 ? 'reminder' : 'reminders'}`}
                onClick={() => handleToggleDay(day.iso)}
                className={`cal-week-day${day.isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
              >
                <div className="cal-week-head">
                  <div>
                    <div className="cal-week-dow">{day.weekdayShort}</div>
                    <div className="cal-week-num">{day.dayNumber}</div>
                  </div>
                  {day.items.length > 0 && (
                    <span className="agenda-count-badge">{day.items.length}</span>
                  )}
                </div>

                {day.items.length === 0 ? (
                  <span className="cal-week-empty">Free</span>
                ) : (
                  <ul className="cal-week-items">
                    {visibleItems.map((rem) => {
                      const isRecurring = Boolean(rem.schedule && rem.schedule.repeat !== 'none');
                      return (
                        <li key={`${day.iso}-${rem.id}`} className="cal-week-chip" title={rem.title}>
                          {rem.schedule?.time && (
                            <span className="cal-week-chip-time">
                              {formatTime12h(rem.schedule.time).replace(':00 ', '')}
                            </span>
                          )}
                          {isRecurring && <Repeat size={9} className="inline mr-1 opacity-70" aria-hidden="true" />}
                          <span>{rem.title}</span>
                        </li>
                      );
                    })}
                    {overflowCount > 0 && (
                      <li className="cal-week-more">+{overflowCount} more</li>
                    )}
                  </ul>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="cal-month-weekdays" aria-hidden="true">
            {CALENDAR_WEEKDAYS.map((dow) => (
              <div key={dow} className="cal-month-dow">{dow}</div>
            ))}
          </div>

          <div className="cal-month-grid">
            {monthData.cells.map((cell) => {
              const isSelected = selectedIso === cell.iso;
              const count = cell.items.length;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${cell.date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${count} ${count === 1 ? 'reminder' : 'reminders'}`}
                  onClick={() => handleToggleDay(cell.iso)}
                  className={`cal-month-cell${cell.inCurrentMonth ? '' : ' is-outside'}${cell.isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
                >
                  <span className="cal-month-daynum">{cell.dayNumber}</span>
                  {count > 0 ? (
                    <span className="cal-month-badge">{count}</span>
                  ) : (
                    <span className="cal-month-badge-empty" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {unscheduled.length > 0 && (
        <section className="agenda-unscheduled-box" aria-label="Unscheduled reminders">
          <div className="agenda-unscheduled-head">
            <span>Unscheduled ({unscheduled.length})</span>
            <span className="text-[0.72rem] opacity-75">No date set yet</span>
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            {unscheduled.map((rem) => (
              <button
                key={rem.id}
                type="button"
                onClick={() => onSelectReminder(rem.id)}
                className="agenda-unscheduled-pill"
              >
                <span>{rem.title}</span>
                {rem.tag !== 'General' && (
                  <span className="rem-tag" data-tag={rem.tag}>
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
