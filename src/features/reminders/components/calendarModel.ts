import type { ReminderItem } from '../../../domain/reminders/types';
import { hasActiveSchedule, toIsoDate } from '../../../domain/reminders/schedule';
import { doesScheduleOccurOnDate } from '../utils/notifications';

export interface CalendarDayBucket {
  iso: string;
  date: Date;
  dayNumber: number;
  weekdayShort: string;
  weekdayIndex: number; // 0 = Sun ... 6 = Sat
  label: string;
  sublabel: string;
  isToday: boolean;
  inCurrentMonth: boolean;
  items: ReminderItem[];
}

export interface MonthCalendarGrid {
  monthLabel: string;
  year: number;
  monthIndex: number;
  cells: CalendarDayBucket[];
  unscheduled: ReminderItem[];
}

export const CALENDAR_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function addDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
}

function getOccurringReminders(reminders: readonly ReminderItem[], date: Date): ReminderItem[] {
  return reminders
    .filter((rem) => rem.schedule && doesScheduleOccurOnDate(rem.schedule, date))
    .sort((a, b) => {
      const tA = a.schedule?.time ?? '99:99';
      const tB = b.schedule?.time ?? '99:99';
      return tA.localeCompare(tB);
    });
}

function makeDayBucket(
  date: Date,
  reminders: readonly ReminderItem[],
  todayIso: string,
  tomorrowIso: string,
  inCurrentMonth: boolean
): CalendarDayBucket {
  const iso = toIsoDate(date);
  const isToday = iso === todayIso;
  const isTomorrow = iso === tomorrowIso;
  const weekdayShort = date.toLocaleDateString(undefined, { weekday: 'short' });
  const monthDay = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return {
    iso,
    date,
    dayNumber: date.getDate(),
    weekdayShort,
    weekdayIndex: date.getDay(),
    label: isToday ? 'Today' : isTomorrow ? 'Tomorrow' : weekdayShort,
    sublabel: isToday || isTomorrow ? `${weekdayShort} · ${monthDay}` : monthDay,
    isToday,
    inCurrentMonth,
    items: getOccurringReminders(reminders, date)
  };
}

/**
 * Builds the Sun–Sat calendar week containing `refDate + weekOffset * 7` days,
 * so the entire current week is visible cleanly side-by-side by default.
 */
export function buildCalendarWeekDays(
  reminders: readonly ReminderItem[],
  weekOffset: number,
  refDate = new Date()
): { days: CalendarDayBucket[]; unscheduled: ReminderItem[] } {
  const anchor = addDays(refDate, weekOffset * 7);
  const weekStart = addDays(anchor, -anchor.getDay()); // Sunday
  const todayIso = toIsoDate(refDate);
  const tomorrowIso = toIsoDate(addDays(refDate, 1));

  const days: CalendarDayBucket[] = [];
  for (let i = 0; i < 7; i += 1) {
    days.push(makeDayBucket(addDays(weekStart, i), reminders, todayIso, tomorrowIso, true));
  }

  const unscheduled = reminders.filter((rem) => !hasActiveSchedule(rem.schedule));
  return { days, unscheduled };
}

/**
 * Builds a compact Sunday–Saturday month grid (35 or 42 cells) reusing
 * `doesScheduleOccurOnDate` so recurring tasks count on every matching day.
 */
export function buildCalendarMonthGrid(
  reminders: readonly ReminderItem[],
  monthOffset: number,
  refDate = new Date()
): MonthCalendarGrid {
  const firstOfMonth = new Date(refDate.getFullYear(), refDate.getMonth() + monthOffset, 1);
  const targetYear = firstOfMonth.getFullYear();
  const targetMonth = firstOfMonth.getMonth();
  const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const startOffset = firstOfMonth.getDay(); // 0 = Sun
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const gridStart = addDays(firstOfMonth, -startOffset);

  const todayIso = toIsoDate(refDate);
  const tomorrowIso = toIsoDate(addDays(refDate, 1));

  const cells: CalendarDayBucket[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const date = addDays(gridStart, i);
    const inCurrentMonth = date.getMonth() === targetMonth && date.getFullYear() === targetYear;
    cells.push(makeDayBucket(date, reminders, todayIso, tomorrowIso, inCurrentMonth));
  }

  const unscheduled = reminders.filter((rem) => !hasActiveSchedule(rem.schedule));
  return {
    monthLabel: firstOfMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    year: targetYear,
    monthIndex: targetMonth,
    cells,
    unscheduled
  };
}
