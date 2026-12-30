import { partOf } from '../../../domain/reminders/dayParts';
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
import { parseIsoDate, toIsoDate } from '../../../domain/reminders/schedule';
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

/** One day that is shown on its own, or `ANY_DAY`. */
export interface DayOnShow {
  key: string;
  /** Null for all that has no day. */
  date: Date | null;
  items: readonly ListedReminder[];
  /** Left over from earlier days. Only today has these: it is where they are waiting now. */
  before: readonly ListedReminder[];
  /** What was done of it. */
  done: readonly ListedReminder[];
  isOver: boolean;
}

const NONE: readonly ListedReminder[] = [];
export type DoneByDay = ReadonlyMap<string, readonly ListedReminder[]>;

/**
 * What was done, on the day it was for, or on the day it was done when it had none. So a day that is over still shows
 * what there was. It is never counted: only what is open is.
 */
export function doneByDay(finished: readonly ReminderItem[]): DoneByDay {
  const days = new Map<string, ListedReminder[]>();
  for (const reminder of finished) {
    const { schedule, completedAt } = reminder;
    const day = schedule?.date || (completedAt ? toIsoDate(new Date(completedAt)) : null);
    if (!day) continue;
    const item: ListedReminder = { reminder, group: 'later', day, minutes: parseTimeMinutes(schedule?.time), late: false };
    const others = days.get(day);
    if (others) others.push(item);
    else days.set(day, [item]);
  }
  for (const items of days.values()) items.sort((a, b) => (a.minutes ?? MINUTES_IN_DAY) - (b.minutes ?? MINUTES_IN_DAY));
  return days;
}

/** One day on its own, wherever it is, also when the calendar shows another month. */
export function dayOnShow(
  key: string, reminders: readonly ReminderItem[], now: Date, own: OwnOrder = {}, finished?: DoneByDay
): DayOnShow {
  if (key === ANY_DAY) return { key, date: null, items: withoutDay(reminders, own), before: NONE, done: NONE, isOver: false };
  const { iso, date, isToday, isOver, items } = fillDays([parseIsoDate(key)], reminders, now, own)[0]!;
  // The list and Home count these for today as well, so all three say the same number.
  const before = isToday ? groupByDay(reminders, now).today.filter(({ day }) => day !== null && day < iso) : [];
  return { key, date, items, before, done: finished?.get(key) ?? NONE, isOver };
}

/** The parts of a day, each with what stands in it by the clock. What has no time fits any of them. */
export function partsOfDay(items: readonly ListedReminder[]): Array<{ name: string; items: ListedReminder[] }> {
  const partFor = ({ minutes }: ListedReminder) => (minutes === null ? 'anyTime' : partOf(minutes));
  return PART_NAMES.map(([part, name]) => ({ name, items: items.filter((item) => partFor(item) === part) }))
    .filter((part) => part.items.length > 0);
}

/** How many a day shows, the line with "3 more" counted in. A phone has only room for some dots in a month. */
export const MOST_ON_A_DAY: Record<CalendarView | 'dots', number> = { week: 12, month: 4, dots: 3 };
/** How many without a day stand above the days. All of them are one press away. */
export const MOST_ANY_DAY: Record<CalendarView | 'narrow', number> = { week: 16, month: 6, narrow: 6 };

const MINUTES_IN_DAY = 24 * 60;
const PART_NAMES = [
  ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['night', 'Night'], ['anyTime', 'Any time']
] as const;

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

/** How many weeks or months a day is away from today. The way back from `daysOnShow`. */
export function offsetOf(view: CalendarView, day: Date, now: Date): number {
  if (view === 'month') return (day.getFullYear() - now.getFullYear()) * 12 + day.getMonth() - now.getMonth();
  const sunday = (date: Date) => addDays(startOfDay(date), -date.getDay()).getTime();
  // A day has an hour more or less when the clocks change.
  return Math.round((sunday(day) - sunday(now)) / (7 * 24 * 60 * 60 * 1000));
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
 * that `isKept` says yes to is always among them. Dots have no such line.
 */
export function firstOf<Item>(
  items: readonly Item[],
  most: number,
  isKept: (item: Item) => boolean = () => false,
  hasLine = true
): { shown: readonly Item[]; more: number } {
  if (items.length <= most) return { shown: items, more: 0 };
  const room = hasLine ? most - 1 : most;
  const hidden = items.slice(room).find(isKept);
  const shown = hidden ? [...items.slice(0, room - 1), hidden] : items.slice(0, room);
  return { shown, more: items.length - shown.length };
}
