import type { ReminderItem } from './types';
import { addDays, fallsOnSomeDay, occursOnDate, openTurn, scheduleOf, startOfDay } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { toIsoDate } from './schedule';

/** One open task placed on a day. */
export interface PlannedTask {
  reminder: ReminderItem;
  /** The day it is due, as YYYY-MM-DD. For a task from an earlier day: the last day it was due. */
  day: string;
  /** Minutes after midnight (540 is 9:00 AM), or null when the task has no time. */
  minutes: number | null;
  /** True once its time has passed. A task from an earlier day is always late. */
  late: boolean;
}

/** What is on someone's plate at one moment. */
export interface DayPlan {
  /** Not done and due on an earlier day, oldest first. */
  earlier: PlannedTask[];
  /** Due today: tasks with a time in time order, then tasks without one. */
  today: PlannedTask[];
  /** Due tomorrow, in the same order. */
  tomorrow: PlannedTask[];
  /** Open tasks that nothing places on any day. */
  undatedCount: number;
  /** The next task today whose time has not passed, or null when nothing is ahead. */
  nextUp: PlannedTask | null;
  /** When this plan stops being true: the next task's time passing, or midnight. */
  goodUntil: Date;
}

const MINUTES_IN_DAY = 24 * 60;

/** Saved data can be damaged, so only entries that look like an unfinished reminder count. */
export function isOpenReminder(value: unknown): value is ReminderItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ReminderItem).id === 'string' &&
    typeof (value as ReminderItem).title === 'string' &&
    !(value as ReminderItem).completed
  );
}

/** Earlier first. A task without a time comes after the timed tasks of its day. */
function byDayThenTime(a: PlannedTask, b: PlannedTask): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return (a.minutes ?? MINUTES_IN_DAY) - (b.minutes ?? MINUTES_IN_DAY);
}

/** The open reminders that fall on this day, by the clock. For a day that is still to come, so none is late. */
export function dueOn(reminders: unknown, day: Date): PlannedTask[] {
  const due: PlannedTask[] = [];
  for (const reminder of Array.isArray(reminders) ? reminders : []) {
    if (!isOpenReminder(reminder)) continue;
    try {
      const schedule = scheduleOf(reminder);
      if (!occursOnDate(schedule, day)) continue;
      due.push({ reminder, day: toIsoDate(day), minutes: parseTimeMinutes(schedule?.time), late: false });
    } catch {
      // One damaged reminder must not hide all the others.
    }
  }
  return due.sort(byDayThenTime);
}

/**
 * Sorts every open reminder into what is late, what is due today and what is due tomorrow,
 * as seen at the moment `now`. It only looks at what it is given and changes nothing, so the
 * same reminders and the same moment always give the same plan.
 *
 * - A reminder is due today when its schedule falls on today. One with no day of its own that
 *   is tagged Today or Urgent also counts as today's.
 * - A reminder due today is late once its time has passed. Without a time it is never late today.
 * - A reminder that is not due today is late from an earlier day when the turn that is open now
 *   (`openTurn`) fell on a day before today. For a repeating reminder that is the day it was last
 *   missed, not the day it began. One that has not come due even once is not late, whatever its
 *   saved start date says.
 */
export function planDay(reminders: unknown, now: Date): DayPlan {
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const todayIso = toIsoDate(today);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const earlier: PlannedTask[] = [];
  const dueToday: PlannedTask[] = [];
  let undatedCount = 0;

  for (const reminder of Array.isArray(reminders) ? reminders : []) {
    if (!isOpenReminder(reminder)) continue;
    try {
      const schedule = scheduleOf(reminder);
      const minutes = parseTimeMinutes(schedule?.time);
      const todays = (): PlannedTask => ({
        reminder,
        day: todayIso,
        minutes,
        late: minutes !== null && minutes < nowMinutes
      });

      const open = openTurn(schedule, now);
      const day = open && toIsoDate(open);
      if (day === todayIso) {
        dueToday.push(todays());
      } else if (day) {
        earlier.push({ reminder, day, minutes, late: true });
      } else if (!fallsOnSomeDay(schedule)) {
        if (reminder.tag === 'Today' || reminder.tag === 'Urgent') dueToday.push(todays());
        else undatedCount += 1;
      }
    } catch {
      // One damaged reminder must not hide all the others.
    }
  }

  earlier.sort(byDayThenTime);
  dueToday.sort(byDayThenTime);

  const nextUp = dueToday.find((task) => task.minutes !== null && !task.late) ?? null;
  // A task turns late the minute after its time, so that is when the plan must be made again.
  const turnsLateAt = nextUp?.minutes != null ? nextUp.minutes + 1 : MINUTES_IN_DAY;
  const goodUntil =
    turnsLateAt < MINUTES_IN_DAY
      ? new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, turnsLateAt)
      : tomorrow;

  return { earlier, today: dueToday, tomorrow: dueOn(reminders, tomorrow), undatedCount, nextUp, goodUntil };
}
