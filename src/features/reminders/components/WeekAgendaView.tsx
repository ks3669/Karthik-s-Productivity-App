import { CalendarDays, ChevronLeft, ChevronRight, FileText, Repeat } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { doesScheduleOccurOnDate } from '../utils/notifications';
import { formatTime12h, hasActiveSchedule, toIsoDate } from '../../../domain/reminders/schedule';

export interface AgendaDayBucket {
  iso: string;
  date: Date;
  label: string;
  sublabel: string;
  isToday: boolean;
  items: ReminderItem[];
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return next;
}

/**
 * Groups active reminders into a 7-day rolling agenda window and an unscheduled list,
 * reusing `doesScheduleOccurOnDate` so recurring tasks appear on every matching day.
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
  onToggleReminder: (id: string) => void;
  onSelectReminder: (id: string) => void;
  onOpenNote?: (noteId: string) => void;
}

export function WeekAgendaView({
  reminders,
  weekOffset,
  onChangeWeekOffset,
  onToggleReminder,
  onSelectReminder,
  onOpenNote
}: WeekAgendaViewProps) {
  const { days, unscheduled } = buildWeekAgendaDays(reminders, weekOffset);
  const rangeStart = days[0]?.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const rangeEnd = days[6]?.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  return (
    <div className="agenda-wrap" aria-label="7-Day Week Agenda">
      <div className="agenda-header-bar">
        <div className="flex items-center gap-2">
          <CalendarDays size={16} aria-hidden="true" />
          <span className="font-bold text-[0.9rem]">
            {rangeStart} &ndash; {rangeEnd}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeWeekOffset(weekOffset - 1)}
            aria-label="Previous 7 days"
            className="sched-nav-btn"
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onChangeWeekOffset(0)}
            disabled={weekOffset === 0}
            className="doc-tool-btn text-[0.75rem]"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => onChangeWeekOffset(weekOffset + 1)}
            aria-label="Next 7 days"
            className="sched-nav-btn"
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="agenda-grid">
        {days.map((day) => (
          <section
            key={day.iso}
            className={`agenda-day-card${day.isToday ? ' is-today' : ''}`}
            aria-label={`${day.label} ${day.sublabel}`}
          >
            <header className="agenda-day-head">
              <div>
                <div className="agenda-day-title">{day.label}</div>
                <div className="agenda-day-sub">{day.sublabel}</div>
              </div>
              <span className="agenda-count-badge">{day.items.length}</span>
            </header>

            {day.items.length === 0 ? (
              <div className="agenda-day-empty">No scheduled reminders</div>
            ) : (
              <ul className="agenda-day-list">
                {day.items.map((rem) => {
                  const isRecurring = Boolean(rem.schedule && rem.schedule.repeat !== 'none');
                  return (
                    <li key={`${day.iso}-${rem.id}`} className="agenda-item-row">
                      <input
                        type="checkbox"
                        checked={rem.completed}
                        onChange={() => onToggleReminder(rem.id)}
                        aria-label={`Toggle reminder: ${rem.title}`}
                        className="rem-check agenda-item-check"
                      />
                      <button
                        type="button"
                        onClick={() => onSelectReminder(rem.id)}
                        className="agenda-item-btn"
                        title="View in list"
                      >
                        <span className="agenda-item-title">{rem.title}</span>
                        <span className="agenda-item-meta">
                          {rem.schedule?.time && <span>{formatTime12h(rem.schedule.time)}</span>}
                          {isRecurring && <Repeat size={10} aria-hidden="true" />}
                          {rem.tag !== 'General' && (
                            <span className="rem-tag" data-tag={rem.tag}>
                              {rem.tag}
                            </span>
                          )}
                        </span>
                      </button>
                      {rem.sourceNoteId && onOpenNote && (
                        <button
                          type="button"
                          onClick={() => onOpenNote(rem.sourceNoteId!)}
                          title={`Open source note: ${rem.sourceNoteTitle || 'Note'}`}
                          className="agenda-note-chip"
                        >
                          <FileText size={10} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>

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
