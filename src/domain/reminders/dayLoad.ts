import { isOpenReminder, planDay } from './dayPlan';
import { occursOnDate, scheduleOf } from './occurrence';
import { parseIsoDate, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/** How much is on a day. It is plain counting, and it only counts what the app knows. */
export interface DayLoad {
  /** Everything that is there. */
  all: number;
  /** Without what comes every day anyway, because that does not make one day fuller than another. */
  special: number;
}

const NOTHING: DayLoad = { all: 0, special: 0 };

/** Daily, on weekdays, or on five and more days of the week. */
export function comesAlmostDaily(schedule: ReminderSchedule | null | undefined): boolean {
  if (!schedule) return false;
  const { repeat, weeklyDays, customEvery, customUnit } = schedule;
  if (repeat === 'daily' || repeat === 'weekdays') return true;
  if (repeat === 'weekly') return Array.isArray(weeklyDays) && new Set(weeklyDays).size >= 5;
  return repeat === 'custom' && (customUnit || 'days') === 'days' && (customEvery || 1) <= 1;
}

/**
 * How much is on each of these days (YYYY-MM-DD). For today that is what the list shows under "Today",
 * because what is late still wants to be done as well. The one that is being moved, `exceptId`, does
 * not count, or every day would look fuller only because it is there itself.
 */
export function loadOfDays(
  reminders: unknown,
  days: readonly string[],
  now: Date,
  exceptId?: string
): Map<string, DayLoad> {
  const load = new Map(days.map((day) => [day, { ...NOTHING }]));
  const count = (day: string, { schedule }: ReminderItem) => {
    const there = load.get(day);
    if (!there) return;
    there.all += 1;
    if (!comesAlmostDaily(schedule)) there.special += 1;
  };

  const all: unknown[] = Array.isArray(reminders) ? reminders : [];
  const others = all.filter(isOpenReminder).filter(({ id }) => id !== exceptId);
  const today = toIsoDate(now);
  if (load.has(today)) {
    const plan = planDay(others, now);
    for (const { reminder } of [...plan.earlier, ...plan.today]) count(today, reminder);
  }
  for (const reminder of others) {
    const schedule = scheduleOf(reminder);
    if (!schedule) continue;
    // One that comes once can only be on its own day. That saves most of the work in a long list.
    for (const day of schedule.repeat === 'none' ? [schedule.date ?? ''] : days) {
      if (day !== today && load.has(day) && occursOnDate(schedule, parseIsoDate(day))) count(day, reminder);
    }
  }
  return load;
}

const things = (count: number) => (count === 1 ? '1 thing' : `${count} things`);

/**
 * "3 things there", for the name of a day. What comes every day is not counted here either, so that
 * all numbers agree. But where there is nothing else, it says so and not "nothing".
 */
export function loadWords({ all, special }: DayLoad = NOTHING): string {
  if (all === 0) return 'nothing there yet';
  return special === 0 ? 'only the daily ones' : `${things(special)} there`;
}

/** The same as a hint, for a day with less on it than usual: "nothing yet", "only 1 thing". */
export function lightWords({ all, special }: DayLoad): string {
  if (all === 0) return 'nothing yet';
  return special === 0 ? 'only the daily ones' : `only ${things(special)}`;
}
