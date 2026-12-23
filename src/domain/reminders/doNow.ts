import { getBestBatchCluster } from './batchMode';
import { isOpenReminder, planDay, type DayPlan, type PlannedTask } from './dayPlan';
import { addDays, startOfDay } from './occurrence';
import { formatShortDate, formatTime12h, parseIsoDate, toIsoDate } from './schedule';
import { sprintStepKind } from './sprint';

/** One thing Home can offer to do right now. */
export interface DoNowSuggestion {
  /** Stays the same for as long as the suggestion is the same one, so they can be told apart. */
  key: string;
  kind: 'late' | 'batch' | 'next';
  /** The task's name, or the batch with its count ("3 Quick Calls"). */
  title: string;
  /** One line: when the task is due or since when it is overdue, or which tasks the batch holds. */
  detail: string;
  /** The tasks to start, in order: the one task, or the tasks of the batch. */
  ids: string[];
  /**
   * A late task that has a time of day, such as a missed meeting. There is nothing left to
   * start, so it is offered "Done or move it" and never "Start 2 minutes".
   */
  missed: boolean;
}

/** How many tasks of a batch are named before the rest is counted. */
const NAMES_SHOWN = 3;

/** "today", "yesterday", or the day itself ("Dec 20"). */
function dayInWords(day: string, now: Date): string {
  const today = startOfDay(now);
  if (day === toIsoDate(today)) return 'today';
  if (day === toIsoDate(addDays(today, -1))) return 'yesterday';
  return formatShortDate(parseIsoDate(day), today.getFullYear());
}

/** "8:00 AM", or null for a task with no time of day. */
function timeInWords(task: PlannedTask): string | null {
  return task.minutes === null ? null : formatTime12h(task.reminder.schedule?.time ?? '');
}

/** The largest group of open tasks that go together, such as three calls. */
function bestBatch(reminders: unknown): DoNowSuggestion | null {
  const open = (Array.isArray(reminders) ? reminders : []).filter(isOpenReminder);
  const batch = getBestBatchCluster(open);
  if (!batch) return null;

  const tasks = open.filter((reminder) => batch.matchedIds.has(reminder.id));
  const names = tasks.slice(0, NAMES_SHOWN).map((reminder) => reminder.title.trim());
  const more = tasks.length - names.length;
  return {
    key: `batch:${batch.id}`,
    kind: 'batch',
    title: `${batch.count} ${batch.label}`,
    detail: more > 0 ? `${names.join(', ')} and ${more} more` : names.join(', '),
    ids: tasks.map((reminder) => reminder.id),
    missed: false
  };
}

/**
 * An overdue task: left over from an earlier day, or from earlier today. One with a time is a
 * missed one, such as a meeting, and a quick sprint asks about it instead of starting it.
 *
 * Null for a missed time that a quick sprint would still start the timer for. That is a task
 * with a time but no day of its own: Home counts it as today's, the Reminders page does not
 * call it overdue. "Start 2 minutes" is never offered for a time that has passed, and "Done
 * or move it" would not match the window that opens, so it is not offered at all.
 */
function overdueTask(task: PlannedTask, now: Date): DoNowSuggestion | null {
  const missed = sprintStepKind(task.reminder, now) === 'decide';
  if (task.minutes !== null && !missed) return null;

  const time = timeInWords(task);
  return {
    key: `late:${task.reminder.id}`,
    kind: 'late',
    title: task.reminder.title,
    detail: `Overdue · ${dayInWords(task.day, now)}${time ? ` at ${time}` : ''}`,
    ids: [task.reminder.id],
    missed
  };
}

/**
 * The first of today's tasks that is not overdue. One that a quick sprint would ask about
 * instead of starting (a repeating task with an earlier turn still open) is passed over, so
 * the offer always matches the window that opens.
 */
function nextTask(plan: DayPlan, now: Date): DoNowSuggestion | null {
  const next = plan.today.find((task) => !task.late && sprintStepKind(task.reminder, now) === 'timer');
  if (!next) return null;
  const time = timeInWords(next);
  return {
    key: `next:${next.reminder.id}`,
    kind: 'next',
    title: next.reminder.title,
    detail: time ? `Next up today at ${time}` : 'Due today',
    ids: [next.reminder.id],
    missed: false
  };
}

/**
 * What Home offers to do right now, in the order "Pick another" goes through it: the most
 * pressing overdue task, then the best batch of tasks that go together, then the next task of
 * today, and after those the other overdue tasks. Empty when nothing is worth offering. It
 * only looks at what it is given and changes nothing, and it never makes up a number: no guess
 * at how long anything takes.
 *
 * - Overdue is what the Home summary calls overdue, in the order it lists them: left over from
 *   an earlier day (oldest first), then today's tasks whose time has passed.
 * - A single task is offered what the window that opens for it does: `missed` is true exactly
 *   when a quick sprint asks "is it done, or should it move?", and a time that has passed is
 *   never offered a timer. A task where the two cannot both hold is left out.
 * - A batch is always offered "Start 2 minutes", as on the Reminders page. It keeps a task
 *   whose time has passed: the sprint asks about that one when its turn comes, which can be
 *   first. That task is also offered on its own, as an overdue one.
 * - A task with no name is not offered: there would be nothing to show.
 */
export function suggestDoNow(
  reminders: unknown,
  now: Date,
  plan: DayPlan = planDay(reminders, now)
): DoNowSuggestion[] {
  /** One damaged task must not hide all the others. */
  const safely = (make: () => DoNowSuggestion | null): DoNowSuggestion | null => {
    try {
      const offer = make();
      return offer && offer.title.trim() ? offer : null;
    } catch {
      return null;
    }
  };

  const [mostPressing, ...otherOverdue] = [...plan.earlier, ...plan.today.filter((task) => task.late)].flatMap(
    (task) => safely(() => overdueTask(task, now)) ?? []
  );
  const inOrder = [
    mostPressing,
    safely(() => bestBatch(reminders)),
    safely(() => nextTask(plan, now)),
    ...otherOverdue
  ];

  const offers: DoNowSuggestion[] = [];
  for (const offer of inOrder) {
    // Two saved tasks can share an id. One offer for it is enough.
    if (offer && !offers.some((kept) => kept.key === offer.key)) offers.push(offer);
  }
  return offers;
}
