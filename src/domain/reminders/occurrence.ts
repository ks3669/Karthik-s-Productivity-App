import type { ReminderItem, ReminderSchedule } from './types';
import { parseIsoDate, parseTimeMinutes, toIsoDate } from './schedule';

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
/** Two rhythms that agree this many times agree for good: every weekday and short months are among them. */
const TURNS_TO_COMPARE = 8;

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

/** How many days the month that `day` is in has. */
function daysInMonthOf(day: Date): number {
  return new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
}

/**
 * Is `day` the `wanted` day of its month? A month too short to have it (no 31st in April, no
 * 30th in February) uses its last day instead, so a reminder that repeats by the month never
 * skips one.
 */
function isDayOfMonth(day: Date, wanted: number): boolean {
  return day.getDate() === Math.min(wanted, daysInMonthOf(day));
}

/**
 * The day of the month that a schedule repeating by the month is meant for. That is the day of
 * its start date, unless "Next" had to put the start date on the last day of a shorter month:
 * then `monthDay` carries the day it is really meant for. `monthDay` only counts for the very
 * date it was saved with, so one left behind by a later change of date is ignored.
 */
function wantedDayOfMonth(schedule: ReminderSchedule, start: Date): number {
  const startDay = start.getDate();
  const kept: unknown = schedule.monthDay;
  if (typeof kept !== 'object' || kept === null) return startDay;

  const { day, date } = kept as { day?: unknown; date?: unknown };
  if (typeof day !== 'number' || !Number.isInteger(day) || day <= startDay || day > 31) return startDay;
  // Only the last day of a month can stand in for a later day.
  if (date !== schedule.date || startDay !== daysInMonthOf(start)) return startDay;
  return day;
}

/** True for the two kinds of repeat that count in months. */
function repeatsByMonth(schedule: ReminderSchedule): boolean {
  return (
    schedule.repeat === 'monthly' ||
    (schedule.repeat === 'custom' && (schedule.customUnit || 'days') === 'months')
  );
}

/** A copy of the schedule without the kept day of the month. */
function withoutMonthDay(schedule: ReminderSchedule): ReminderSchedule {
  const copy = { ...schedule };
  delete copy.monthDay;
  return copy;
}

/**
 * Does this schedule fall on this calendar day? The time of day in `day` is ignored.
 *
 * A repeating schedule never falls on a day before its start date. One that repeats by the month
 * on the 29th, 30th or 31st falls on the last day of a month that is too short. A yearly one is
 * not moved: February 29 comes round in leap years only.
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
      return start ? isDayOfMonth(day, wantedDayOfMonth(schedule, start)) : day.getDate() === 1;
    case 'yearly':
      return start ? day.getMonth() === start.getMonth() && day.getDate() === start.getDate() : false;
    case 'custom':
      return occursAtInterval(schedule, day, start);
    default:
      return false;
  }
}

function occursAtInterval(schedule: ReminderSchedule, day: Date, start: Date | null): boolean {
  if (!start) return false;
  const every = customInterval(schedule);
  const unit = schedule.customUnit || 'days';
  if (unit === 'days') return daysBetween(start, day) % every === 0;
  if (unit === 'weeks') return daysBetween(start, day) % (every * 7) === 0;
  if (unit === 'months') {
    if (!isDayOfMonth(day, wantedDayOfMonth(schedule, start))) return false;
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
 * The schedule to ask about a reminder. "Every week" and "every year" could once be saved without any
 * day, and then they fell on none and never alerted. Such a rhythm counts from the day it was made. It
 * is only read like that: what is saved stays as it is, and every other schedule comes back unchanged.
 */
export function scheduleOf(reminder: Pick<ReminderItem, 'schedule' | 'createdAt'>): ReminderSchedule | null {
  const schedule = reminder.schedule ?? null;
  if (!isReadable(schedule) || schedule.date || schedule.repeat === 'none' || fallsOnSomeDay(schedule)) return schedule;
  const made = new Date(typeof reminder.createdAt === 'number' ? reminder.createdAt : Number.NaN);
  return isRealDate(made) ? { ...schedule, date: toIsoDate(made) } : schedule;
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
 * The turn that is open now: today's, or else the last one before today. Null when it has not come yet,
 * or when there is no first day, because then nobody knows whether one was missed.
 *
 * The date of a rhythm is only the day on which it began. Whether something is late, was left over or
 * can be moved depends on this day and never on that one.
 */
export function openTurn(schedule: ReminderSchedule | null | undefined, now: Date): Date | null {
  const today = startOfDay(now);
  if (occursOnDate(schedule, today)) return today;
  return isReadable(schedule) && isRealDate(readStartDay(schedule)) ? lastOccurrenceBefore(schedule, today) : null;
}

/**
 * Has a turn come before `day`? It gives the same answer as looking for the last one, but a long list can
 * ask it for every reminder: it only needs the first turn, and that one is never far from the first day.
 */
export function cameBefore(schedule: ReminderSchedule | null | undefined, day: Date): boolean {
  const start = isReadable(schedule) ? readStartDay(schedule) : null;
  if (!isRealDate(start)) return false;
  const first = occursOnDate(schedule, start) ? start : nextOccurrenceAfter(schedule, start);
  return first !== null && daysBetween(first, day) > 0;
}

/** Do the two come on the same days from now on? It makes no difference when each of them began. */
export function comeOnSameDays(
  one: ReminderSchedule | null | undefined,
  other: ReminderSchedule | null | undefined,
  today: Date
): boolean {
  let day = today;
  for (let turn = 0; turn < TURNS_TO_COMPARE; turn += 1) {
    const next = nextOccurrenceAfter(one, day);
    if (next?.getTime() !== nextOccurrenceAfter(other, day)?.getTime()) return false;
    if (!next) return true;
    day = next;
  }
  return true;
}

/** The same rhythm, beginning with its first turn after `day`, or null when none comes any more. */
export function continueAfter(schedule: ReminderSchedule, day: Date): ReminderSchedule | null {
  const next = nextOccurrenceAfter(schedule, day);
  if (!next) return null;

  const date = toIsoDate(next);
  const moved: ReminderSchedule = { ...withoutMonthDay(schedule), date };
  const start = readStartDay(schedule);
  if (start && repeatsByMonth(schedule)) {
    // Landing on a shorter month's last day must not turn "the 31st" into "the 28th" for good.
    const wanted = wantedDayOfMonth(schedule, start);
    if (wanted > next.getDate()) moved.monthDay = { day: wanted, date };
  }
  return moved;
}

/**
 * Was a tick made at `completedAt` for today's turn? Only when it came at or after the moment
 * today's turn is due: today at the schedule's time of day, or the start of today when it has no
 * usable time. A tick made earlier today was for a turn that was already late (last night's,
 * ticked this morning), and today's is still to come.
 */
function tickWasForToday(schedule: ReminderSchedule, todayStart: Date, completedAt: unknown): boolean {
  if (typeof completedAt !== 'number' || !Number.isFinite(completedAt)) return false;
  const minutes = (isReadable(schedule) ? parseTimeMinutes(schedule.time) : null) ?? 0;
  const dueToday = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate(),
    Math.floor(minutes / 60),
    minutes % 60
  );
  return completedAt >= dueToday.getTime();
}

/**
 * Moves a repeating schedule on to its next day, for the "Next" button on a finished task.
 *
 * The new day is always after the saved one and never before today, so a task that fell behind
 * catches up in one press and never comes back on a day that is gone. The saved date stays the
 * start of the pattern, so "every 3 days" keeps its rhythm.
 *
 * `completedAt` is when the task was ticked, and it decides whether today's turn is still owed.
 * A tick made at or after the time today's turn is due (today at the schedule's time, or any
 * time today when it has none) was for today's turn, so the new day is past today. A tick made
 * before that was for an earlier turn, such as last night's ticked this morning, so the new day
 * can be today. The same goes for a tick on an earlier day and for a tick time that was never
 * saved.
 *
 * A schedule without a usable start date counts from `today`. Gives null when there is no next
 * day to move to: the schedule does not repeat, or its next day is further off than the search
 * looks. The caller then knows to leave the task as it is.
 */
export function computeNextOccurrence(
  schedule: ReminderSchedule,
  today: Date,
  completedAt?: number | null
): ReminderSchedule | null {
  const saved = isReadable(schedule) ? readStartDay(schedule) : null;
  const todayStart = startOfDay(today);
  const start = isRealDate(saved) ? saved : todayStart;
  const pattern: ReminderSchedule = { ...schedule, date: toIsoDate(start) };

  const doneToday = tickWasForToday(schedule, todayStart, completedAt);
  const earliest = doneToday ? todayStart : addDays(todayStart, -1);
  // The search looks at the days after this one: the later of the saved day and `earliest`.
  return continueAfter(pattern, daysBetween(start, earliest) > 0 ? earliest : start);
}

/**
 * For a schedule that is about to take the place of another one on the same reminder, which is
 * what merging a reminder that was typed a second time does. The new schedule is built afresh,
 * so the day of the month that "Next" kept (see `monthDay`) would be lost, and "the 31st" would
 * quietly turn into "the 28th".
 *
 * This hands the new schedule back with that day put in again, but only when it is for the very
 * same date and both schedules repeat by the month. That is also when the date and time picker
 * keeps it. Any other change makes it a new schedule, and it is handed back as it came.
 */
export function keepMonthDay(
  previous: ReminderSchedule | null | undefined,
  next: ReminderSchedule | null
): ReminderSchedule | null {
  if (!next || !isReadable(previous)) return next;
  const date = previous.date;
  if (typeof date !== 'string' || next.date !== date) return next;
  if (!repeatsByMonth(previous) || !repeatsByMonth(next)) return next;

  const start = readStartDay(previous);
  if (!isRealDate(start)) return next;
  const wanted = wantedDayOfMonth(previous, start);
  return wanted > start.getDate() ? { ...next, monthDay: { day: wanted, date } } : next;
}
