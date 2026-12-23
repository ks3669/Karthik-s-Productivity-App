import type { ReminderSchedule } from './types';
import { parseIsoDate, toIsoDate } from './schedule';

/**
 * The one place that knows which days a reminder falls on. Home, the alerts, the calendars and
 * the "Next" button all ask here, so they cannot disagree.
 *
 * Nothing in this file reads the clock, storage or the network: every answer comes from what is
 * passed in. Saved data can be damaged or come from another version of the app, so nothing here
 * trusts its shape and nothing here throws.
 *
 * The Mac helper in `local-notifier/scheduler.mjs` runs outside the browser and cannot load this
 * file, so it keeps its own copy. `tests/schedulerParity.test.mjs` fails if the two disagree.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_NUMBERS = [0, 1, 2, 3, 4, 5, 6];
/** How far the search for a next or an earlier day looks: 100 years. */
const SEARCH_LIMIT_DAYS = 36_525;

/** The same calendar day with the time of day removed. */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The calendar day `count` days after `day`. Month ends and leap years are handled by Date. */
export function addDays(day: Date, count: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + count);
}

/**
 * Whole calendar days from `from` to `to`, negative when `to` is the earlier day. It compares
 * dates, not hours, so a day made 23 or 25 hours long by a clock change still counts as one.
 */
function daysBetween(from: Date, to: Date): number {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((end - start) / DAY_MS);
}

function isRealDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/** True when saved data is a schedule whose date is either empty or text. */
function isReadable(schedule: unknown): schedule is ReminderSchedule {
  if (typeof schedule !== 'object' || schedule === null) return false;
  const date: unknown = (schedule as ReminderSchedule).date;
  return !date || typeof date === 'string';
}

/** The day a schedule starts from, or null when it has none. */
function readStartDay(schedule: ReminderSchedule): Date | null {
  return schedule.date ? parseIsoDate(schedule.date) : null;
}

/** The days a weekly schedule was told to repeat on. Empty when none were chosen. */
function chosenWeekdays(schedule: ReminderSchedule): number[] {
  return Array.isArray(schedule.weeklyDays) ? schedule.weeklyDays : [];
}

/** How many days, weeks, months or years pass between two turns of a custom repeat. */
function customInterval(schedule: ReminderSchedule): number {
  return Math.max(1, schedule.customEvery || 1);
}

/**
 * Does this schedule fall on this calendar day? The time of day in `day` is ignored.
 *
 * A repeating schedule never falls on a day before its start date.
 */
export function occursOnDate(schedule: ReminderSchedule | null | undefined, day: Date): boolean {
  if (!isReadable(schedule) || !isRealDate(day)) return false;

  const start = readStartDay(schedule);
  if (start && daysBetween(start, day) < 0) return false;

  const weekday = day.getDay();
  switch (schedule.repeat) {
    case 'none':
      return schedule.date === toIsoDate(day);
    case 'daily':
      return true;
    case 'weekdays':
      return weekday >= 1 && weekday <= 5;
    case 'weekly': {
      const chosen = chosenWeekdays(schedule);
      if (chosen.length > 0) return chosen.includes(weekday);
      return start ? weekday === start.getDay() : false;
    }
    case 'monthly':
      return start ? day.getDate() === start.getDate() : day.getDate() === 1;
    case 'yearly':
      return start ? day.getMonth() === start.getMonth() && day.getDate() === start.getDate() : false;
    case 'custom': {
      if (!start) return false;
      const every = customInterval(schedule);
      const unit = schedule.customUnit || 'days';
      if (unit === 'days') return daysBetween(start, day) % every === 0;
      if (unit === 'weeks') return daysBetween(start, day) % (every * 7) === 0;
      if (unit === 'months') {
        if (day.getDate() !== start.getDate()) return false;
        const months =
          (day.getFullYear() - start.getFullYear()) * 12 + (day.getMonth() - start.getMonth());
        return months >= 0 && months % every === 0;
      }
      if (unit === 'years') {
        if (day.getMonth() !== start.getMonth() || day.getDate() !== start.getDate()) return false;
        const years = day.getFullYear() - start.getFullYear();
        return years >= 0 && years % every === 0;
      }
      return false;
    }
    default:
      return false;
  }
}

/**
 * True when there is at least one day this schedule falls on. A reminder without one has
 * "no date": it never alerts and never shows on a calendar.
 */
export function fallsOnSomeDay(schedule: ReminderSchedule | null | undefined): boolean {
  if (!isReadable(schedule)) return false;

  const start = readStartDay(schedule);
  const startIsRealDay = isRealDate(start);
  switch (schedule.repeat) {
    case 'none':
      // Only a real calendar day written as YYYY-MM-DD can ever be matched.
      return startIsRealDay && toIsoDate(start) === schedule.date;
    case 'daily':
    case 'weekdays':
      return true;
    case 'weekly': {
      const chosen = chosenWeekdays(schedule);
      if (chosen.length > 0) return WEEKDAY_NUMBERS.some((weekday) => chosen.includes(weekday));
      return startIsRealDay;
    }
    case 'monthly':
      // Without a start date it falls on the 1st of each month.
      return start ? startIsRealDay : true;
    case 'yearly':
      return startIsRealDay;
    case 'custom': {
      const unit = schedule.customUnit || 'days';
      const knownUnit = unit === 'days' || unit === 'weeks' || unit === 'months' || unit === 'years';
      return startIsRealDay && knownUnit && !Number.isNaN(customInterval(schedule));
    }
    default:
      return false;
  }
}

/**
 * The first day after `after` that the schedule falls on, or null when there is none in the
 * next 100 years. It asks `occursOnDate` about one day at a time, so the two always agree.
 */
export function nextOccurrenceAfter(
  schedule: ReminderSchedule | null | undefined,
  after: Date
): Date | null {
  if (!schedule || !fallsOnSomeDay(schedule) || !isRealDate(after)) return null;

  const start = readStartDay(schedule);
  if (schedule.repeat === 'none') {
    return start && daysBetween(after, start) > 0 ? start : null;
  }

  // Nothing falls before the start date, so the search can begin right in front of it.
  const from = isRealDate(start) && daysBetween(after, start) > 0 ? addDays(start, -1) : startOfDay(after);
  for (let step = 1; step <= SEARCH_LIMIT_DAYS; step += 1) {
    const day = addDays(from, step);
    if (occursOnDate(schedule, day)) return day;
  }
  return null;
}

/**
 * The most recent day before `before` that the schedule fell on, or null when it has not fallen
 * on any day yet. It asks `occursOnDate` about one day at a time, so the two always agree.
 */
export function lastOccurrenceBefore(
  schedule: ReminderSchedule | null | undefined,
  before: Date
): Date | null {
  if (!schedule || !fallsOnSomeDay(schedule) || !isRealDate(before)) return null;

  const start = readStartDay(schedule);
  if (schedule.repeat === 'none') {
    return start && daysBetween(start, before) > 0 ? start : null;
  }

  // Nothing falls before the start date, so the search stops there.
  const daysToSearch = isRealDate(start)
    ? Math.min(daysBetween(start, before), SEARCH_LIMIT_DAYS)
    : SEARCH_LIMIT_DAYS;
  const from = startOfDay(before);
  for (let step = 1; step <= daysToSearch; step += 1) {
    const day = addDays(from, -step);
    if (occursOnDate(schedule, day)) return day;
  }
  return null;
}

/**
 * Moves a repeating schedule on to its next day, for the "Next" button on a finished task.
 * A schedule without a usable start date counts from `today`. Gives null when there is no next
 * day to move to: the schedule does not repeat, or its next day is further off than the search
 * looks. The caller then knows to leave the task as it is.
 */
export function computeNextOccurrence(schedule: ReminderSchedule, today: Date): ReminderSchedule | null {
  const saved = isReadable(schedule) ? readStartDay(schedule) : null;
  const start = isRealDate(saved) ? saved : startOfDay(today);
  const next = nextOccurrenceAfter({ ...schedule, date: toIsoDate(start) }, start);
  return next ? { ...schedule, date: toIsoDate(next) } : null;
}
