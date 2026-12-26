import { cameBefore, continueAfter, occursOnDate, openTurn, scheduleOf } from './occurrence';
import { parseIsoDate, parseTimeMinutes, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

export { parseTimeMinutes };

export type OverdueTarget = 'today' | 'tomorrow' | 'weekend';

/** Where something is moved to: one of the three, or any other day (YYYY-MM-DD). */
export type MoveTarget = OverdueTarget | { day: string };

/** How a reminder was before it was moved, to take that back. */
export interface RescheduleSnapshotEntry {
  id: string;
  schedule: ReminderSchedule | null;
  postponeCount?: number;
  lastPostponedAt?: number;
  updatedAt?: number;
  /** What `moveOpenTurn` made of it. */
  becomes?: readonly ReminderItem[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const minutesOf = (now: Date) => now.getHours() * 60 + now.getMinutes();

/**
 * Is the turn that is open now over? It is from an earlier day, or its time has passed today. That is
 * what a row in the list says about it, for one that repeats as well. Without a time it has the whole
 * day. One that is done, has no day or is damaged is never overdue.
 */
export function isReminderOverdue(reminder: ReminderItem, now: Date = new Date()): boolean {
  if (reminder.completed) return false;
  const schedule = scheduleOf(reminder);
  if (!occursOnDate(schedule, now)) return cameBefore(schedule, now);
  const minutes = parseTimeMinutes(schedule?.time);
  return minutes !== null && minutes < minutesOf(now);
}

/**
 * What is left from earlier, to count it and to move it together. One that repeats only belongs to it
 * when its open turn is from an earlier day. When just its time of today is over, it still is a thing
 * of today, and there is nothing to catch up on.
 */
export function getOverdueReminders(
  reminders: ReminderItem[],
  now: Date = new Date()
): ReminderItem[] {
  return reminders.filter((reminder) => {
    if (!isReminderOverdue(reminder, now)) return false;
    const schedule = scheduleOf(reminder);
    return schedule?.repeat === 'none' || !occursOnDate(schedule, now);
  });
}

/**
 * Resolves a triage destination to a concrete future/current ISO date string (YYYY-MM-DD).
 * Always advances weekend forward (Mon-Fri -> Sat, Sat -> Sun, Sun -> next Sat).
 */
export function resolveOverdueTargetDate(
  target: MoveTarget,
  now: Date = new Date()
): string {
  if (typeof target === 'object') return target.day;
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (target === 'today') {
    return toIsoDate(base);
  }
  if (target === 'tomorrow') {
    base.setDate(base.getDate() + 1);
    return toIsoDate(base);
  }
  const dow = base.getDay();
  const daysToAdd = dow === 6 ? 1 : dow === 0 ? 6 : 6 - dow;
  base.setDate(base.getDate() + daysToAdd);
  return toIsoDate(base);
}

/** The time it keeps on that day. One that is over today is dropped, or it would be overdue at once. */
function timeOn(day: string, time: string | null | undefined, now: Date): string | null {
  const minutes = parseTimeMinutes(time);
  const isOver = day === toIsoDate(now) && minutes !== null && minutes <= minutesOf(now);
  return isOver ? null : time ?? null;
}

/** What is counted when somebody puts one off. */
function putOff(reminder: ReminderItem, now: Date) {
  const at = now.getTime();
  return { postponeCount: (reminder.postponeCount ?? 0) + 1, lastPostponedAt: at, updatedAt: at };
}

/**
 * Reschedules a reminder to `targetDateIso`, increments `postponeCount` & `lastPostponedAt`,
 * and clears an already-passed time if moving to Today so the task stops being immediately overdue.
 *
 * One that repeats goes there with all its turns. `moveOpenTurn` moves only the one that is open.
 */
export function applyPostponeToReminder(
  reminder: ReminderItem,
  targetDateIso: string,
  now: Date = new Date()
): ReminderItem {
  const prev = reminder.schedule;
  const schedule: ReminderSchedule = {
    ...(prev ?? { repeat: 'none' }),
    date: targetDateIso,
    time: timeOn(targetDateIso, prev?.time, now)
  };
  return { ...reminder, schedule, ...putOff(reminder, now) };
}

/**
 * Moves what is open now to another day, and returns what then stands in its place.
 *
 * One that comes once just gets that day. The day and the time of a rhythm are those of all its turns
 * to come, so there only the open one is moved:
 *
 * - It comes on that day anyway: it goes on with its next turn and keeps its time. If another one
 *   comes before that day, it goes on with that one, so that none gets lost.
 * - It does not come on that day: the open turn becomes a reminder of its own for just that day, with
 *   its steps as they are. The rhythm stands behind it and waits for its next turn.
 */
export function moveOpenTurn(reminder: ReminderItem, day: string, now: Date, newId: string): ReminderItem[] {
  const schedule = scheduleOf(reminder);
  const open = schedule && schedule.repeat !== 'none' ? openTurn(schedule, now) : null;
  const next = schedule && open && continueAfter(schedule, open);
  if (!next) return [applyPostponeToReminder(reminder, day, now)];
  if (toIsoDate(open) === day) return [reminder];

  const rhythm: ReminderItem = { ...reminder, schedule: next, ...putOff(reminder, now) };
  if (occursOnDate(next, parseIsoDate(day))) return [rhythm];

  const { title, tag, category, sourceNoteId, sourceNoteTitle, lastPostponedAt, subReminders = [] } = reminder;
  const once: ReminderItem = {
    id: newId,
    title,
    tag,
    ...(category ? { category } : {}),
    ...(sourceNoteId ? { sourceNoteId, sourceNoteTitle } : {}),
    completed: false,
    // Made now, so a day that has no time left does not alert for the hours before.
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
    schedule: { date: day, time: timeOn(day, schedule.time, now), repeat: 'none' },
    // This one knows when it was moved, and the rhythm how often that happened: one move counts once.
    lastPostponedAt: now.getTime(),
    subReminders
  };
  return [once, { ...rhythm, lastPostponedAt, subReminders: subReminders.map((step) => ({ ...step, completed: false })) }];
}

/**
 * The open ones as things to do, for whoever suggests something. A missed turn that was moved stands next
 * to its rhythm, with the same title. That is one thing to do and not two: the one that comes first.
 */
export function thingsToDo(reminders: readonly ReminderItem[]): ReminderItem[] {
  const open = reminders.filter(({ completed }) => !completed);
  const comesOnce = ({ schedule }: ReminderItem) => (schedule?.repeat ?? 'none') === 'none';
  const dayOf = ({ schedule }: ReminderItem) => schedule?.date ?? '';
  const firstOnce = new Map<string, string>();
  const firstTurn = new Map<string, string>();
  for (const reminder of open) {
    const first = comesOnce(reminder) ? firstOnce : firstTurn;
    const known = first.get(reminder.title);
    if (known === undefined || dayOf(reminder) < known) first.set(reminder.title, dayOf(reminder));
  }
  return open.filter((reminder) => {
    const other = (comesOnce(reminder) ? firstTurn : firstOnce).get(reminder.title);
    return other === undefined || dayOf(reminder) < other || (dayOf(reminder) === other && comesOnce(reminder));
  });
}

/** What a reminder for just one day has of its own. Everything else is the same as in its rhythm. */
const ITS_OWN = new Set(['id', 'schedule', 'createdAt', 'updatedAt', 'postponeCount', 'lastPostponedAt', 'subReminders']);

/**
 * The list as if these had never been moved. A turn that had become a reminder of its own goes back into
 * its rhythm, together with everything that was done to it since: a tick, a step, other words.
 */
export function takeBackMoves(
  reminders: readonly ReminderItem[],
  moves: readonly RescheduleSnapshotEntry[],
  at: number
): ReminderItem[] {
  const list = new Map(reminders.map((reminder) => [reminder.id, reminder]));
  const moveOf = new Map(moves.map((move) => [move.id, move]));
  // When its rhythm was deleted meanwhile, this is the last one there is. Then it stays.
  const goesBack = new Set(
    moves.flatMap(({ id, becomes: [once, rhythm] = [] }) => (once && rhythm && list.has(id) ? once.id : []))
  );

  return reminders.flatMap((reminder) => {
    const move = moveOf.get(reminder.id);
    if (!move) return goesBack.has(reminder.id) ? [] : reminder;
    const { schedule, postponeCount, lastPostponedAt, becomes: [once, rhythm] = [] } = move;
    const back = { ...reminder, schedule, postponeCount, lastPostponedAt, updatedAt: at };
    if (!once || !rhythm) return back;

    const is = list.get(once.id) ?? once;
    const changed = Object.entries(is).filter(
      ([field, value]) => !ITS_OWN.has(field) && value !== once[field as keyof ReminderItem]
    );
    const known = new Set(rhythm.subReminders.map(({ id }) => id));
    const added = reminder.subReminders.filter(({ id }) => !known.has(id));
    return { ...back, ...Object.fromEntries(changed), subReminders: [...is.subReminders, ...added] };
  });
}

/** True when a schedule change moved an existing dated reminder to a strictly later date. */
export function isSchedulePostponed(
  prevSchedule: ReminderSchedule | null | undefined,
  nextSchedule: ReminderSchedule | null | undefined
): boolean {
  if (!prevSchedule?.date || !nextSchedule?.date) return false;
  if (!ISO_DATE_RE.test(prevSchedule.date) || !ISO_DATE_RE.test(nextSchedule.date)) return false;
  return nextSchedule.date > prevSchedule.date;
}

export function formatShortCompletedDate(timestampMs: number, now: Date = new Date()): string {
  const dt = new Date(timestampMs);
  if (!Number.isFinite(dt.getTime())) return '';
  if (toIsoDate(dt) === toIsoDate(now)) return 'Done today';
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (toIsoDate(dt) === toIsoDate(yest)) return 'Done yesterday';
  return `Done ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}
