import { comesAlmostDaily } from '../../../domain/reminders/dayLoad';
import { groupByDay, type ListedReminder } from '../../../domain/reminders/listGroups';
import {
  addDays,
  fallsOnSomeDay,
  occursOnDate,
  scheduleOf,
  startOfDay
} from '../../../domain/reminders/occurrence';
import { parseTimeMinutes } from '../../../domain/reminders/overdue';
import { inOwnOrder, type OrderKey, type OwnOrder } from '../../../domain/reminders/ownOrder';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';

/**
 * Which days the calendar shows, and what stands on them. Nothing here reads the clock or changes a
 * reminder: the same reminders at the same moment always give the same days.
 */

export type CalendarView = 'week' | 'month';

export interface CalendarDay {
  /** YYYY-MM-DD, as it is saved. */
  iso: string;
  date: Date;
  isToday: boolean;
  isOver: boolean;
  /** By the clock, and last what has no time. What repeats stands on each of its days. */
  items: ListedReminder[];
}

/** Stands for the place on top, where everything waits that has no day. */
export const ANY_DAY = 'anyDay';

/** How many a day shows. A phone shows the month as dots, but as many. */
export const MOST_ON_A_DAY: Record<CalendarView, number> = { week: 12, month: 3 };

const MINUTES_IN_DAY = 24 * 60;

/** The first day of the month that is on show. */
export function monthOnShow(offset: number, now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth() + offset, 1);
}

/**
 * The days from Sunday to Saturday. 0 is the week or the month of today, 1 the next one. A month has
 * whole weeks, so it begins and ends with days of the months around it.
 */
export function daysOnShow(view: CalendarView, offset: number, now: Date): Date[] {
  const start = view === 'week' ? addDays(startOfDay(now), offset * 7) : monthOnShow(offset, now);
  const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const count = view === 'week' ? 7 : Math.ceil((start.getDay() + daysInMonth) / 7) * 7;
  return Array.from({ length: count }, (_, index) => addDays(start, index - start.getDay()));
}

/**
 * Every one of these days with all that falls on it. What has no time can stand in an order somebody gave
 * it. The clock still counts for all others.
 */
export function fillDays(
  dates: readonly Date[],
  reminders: readonly ReminderItem[],
  now: Date,
  own: OwnOrder = {}
): CalendarDay[] {
  const today = toIsoDate(now);
  const days = dates.map((date): CalendarDay => {
    const iso = toIsoDate(date);
    return { iso, date, isToday: iso === today, isOver: iso < today, items: [] };
  });
  const byIso = new Map(days.map((day) => [day.iso, day]));
  // Only one turn of a rhythm can be late, and the list knows which one.
  const late = groupByDay(reminders, now).today.filter((item) => item.late);
  const lateOn = new Map(late.map(({ reminder, day }) => [reminder.id, day]));

  for (const reminder of reminders) {
    const schedule = scheduleOf(reminder);
    if (!schedule) continue;
    const minutes = parseTimeMinutes(schedule.time);
    // One that comes once can only be on its own day. That saves most of the work in a long list.
    const itsDay = byIso.get(schedule.date ?? '');
    for (const day of schedule.repeat !== 'none' ? days : itsDay ? [itsDay] : []) {
      if (!occursOnDate(schedule, day.date)) continue;
      const isLate = lateOn.get(reminder.id) === day.iso;
      day.items.push({ reminder, group: day.isToday ? 'today' : 'later', day: day.iso, minutes, late: isLate });
    }
  }
  for (const day of days) {
    day.items.sort((a, b) => (a.minutes ?? MINUTES_IN_DAY) - (b.minutes ?? MINUTES_IN_DAY));
    const key: OrderKey = day.isToday ? 'today' : `day:${day.iso}`;
    day.items = inOwnOrder(day.items, own[key], { clockCounts: true });
  }
  return days;
}

/** All that falls on no day at all, so that nothing is ever missing in the calendar. */
export function withoutDay(reminders: readonly ReminderItem[], own: OwnOrder = {}): ListedReminder[] {
  const items = reminders
    .filter((reminder) => !fallsOnSomeDay(scheduleOf(reminder)))
    .map((reminder): ListedReminder => ({
      reminder,
      group: 'anyDay',
      day: null,
      minutes: parseTimeMinutes(reminder.schedule?.time),
      late: false
    }));
  return inOwnOrder(items, own.anyDay);
}

/** One that repeats stands on several days. This is one of its turns, and it has the same name on every page. */
export const turnOf = ({ reminder, day }: Pick<ListedReminder, 'reminder' | 'day'>) => `${reminder.id}@${day ?? ''}`;

/** What comes every day anyway makes no day special. A month has little room, so there it stands last. */
export function specialFirst(items: readonly ListedReminder[]): ListedReminder[] {
  const isSpecial = ({ reminder }: ListedReminder) => !comesAlmostDaily(reminder.schedule);
  return [...items.filter(isSpecial), ...items.filter((item) => !isSpecial(item))];
}

/**
 * The first ones, and how many are left. A line with "1 more" would take as much room as the one. The one
 * that `isKept` says yes to is always among them.
 */
export function firstOf<Item>(
  items: readonly Item[],
  most: number,
  isKept: (item: Item) => boolean = () => false
): { shown: readonly Item[]; more: number } {
  if (items.length <= most) return { shown: items, more: 0 };
  const hidden = items.slice(most - 1).find(isKept);
  const shown = hidden ? [...items.slice(0, most - 2), hidden] : items.slice(0, most - 1);
  return { shown, more: items.length - shown.length };
}
