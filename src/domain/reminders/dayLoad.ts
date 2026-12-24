import { isOpenReminder } from './dayPlan';
import { occursOnDate } from './occurrence';
import { parseIsoDate } from './schedule';
import type { ReminderSchedule } from './types';

/** How much is on a day. It is plain counting, and it only counts what the app knows. */
export interface DayLoad {
  /** Everything that is there. */
  all: number;
  /** Without what comes every day anyway, because that does not make one day fuller than another. */
  special: number;
}

const NOTHING: DayLoad = { all: 0, special: 0 };

/** Daily, on weekdays, or on five and more days of the week. */
function comesAlmostDaily({ repeat, weeklyDays, customEvery, customUnit }: ReminderSchedule): boolean {
  if (repeat === 'daily' || repeat === 'weekdays') return true;
  if (repeat === 'weekly') return Array.isArray(weeklyDays) && new Set(weeklyDays).size >= 5;
  return repeat === 'custom' && (customUnit || 'days') === 'days' && (customEvery || 1) <= 1;
}

/**
 * How much is on each of these days (YYYY-MM-DD). The one that is being moved, `exceptId`, does not
 * count, or every day would look fuller only because it is there itself.
 */
export function loadOfDays(reminders: unknown, days: readonly string[], exceptId?: string): Map<string, DayLoad> {
  const load = new Map(days.map((day) => [day, { ...NOTHING }]));
  for (const reminder of Array.isArray(reminders) ? reminders : []) {
    if (!isOpenReminder(reminder) || reminder.id === exceptId || !reminder.schedule) continue;
    const { schedule } = reminder;
    // One that comes once can only be on its own day. That saves most of the work in a long list.
    for (const day of schedule.repeat === 'none' ? [schedule.date ?? ''] : days) {
      const there = load.get(day);
      if (!there || !occursOnDate(schedule, parseIsoDate(day))) continue;
      there.all += 1;
      if (!comesAlmostDaily(schedule)) there.special += 1;
    }
  }
  return load;
}

/** "3 things there". When there is only what comes every day, it says that and not "nothing". */
export function loadWords({ all, special }: DayLoad = NOTHING): string {
  if (all === 0) return 'nothing there yet';
  if (special === 0) return 'only the daily ones';
  return all === 1 ? '1 thing there' : `${all} things there`;
}
