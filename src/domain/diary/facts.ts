import type { NoteItem } from '../notes/types';
import { isReminderOverdue, parseTimeMinutes } from '../reminders/overdue';
import { hasActiveSchedule } from '../reminders/schedule';
import type { ReminderItem, ReminderSchedule } from '../reminders/types';
import type { DiaryDetails } from './actions';

const HOUR = 3_600_000;

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;
const hoursSince = (then: number | undefined, now: Date) =>
  then ? Math.max(0, (now.getTime() - then) / HOUR) : undefined;

/** A due date as the diary writes it: 2027-01-05, or with a time 2027-01-05T09:30. */
export const dueText = (schedule?: ReminderSchedule | null): string | undefined =>
  schedule?.date ? schedule.date + (schedule.time ? `T${schedule.time}` : '') : undefined;

/** Minutes past the due time. A task without a time is due at the end of its day. */
function minutesLate(schedule: ReminderSchedule | null | undefined, now: Date): number | undefined {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(schedule?.date ?? '');
  if (!day) return undefined;
  const due = new Date(+day[1], +day[2] - 1, +day[3], 0, parseTimeMinutes(schedule?.time) ?? 24 * 60);
  return (now.getTime() - due.getTime()) / 60_000;
}

/**
 * How a task stood at that moment. Each line holds this in full, because the task itself changes
 * later or is deleted, and then nobody could tell any more.
 */
export function taskFacts(task: ReminderItem, all: readonly ReminderItem[], now: Date): DiaryDetails {
  const steps = task.subReminders?.length ?? 0;
  const repeats = hasActiveSchedule(task.schedule) && task.schedule!.repeat !== 'none';
  return {
    words: countWords(task.title),
    category: task.category || 'none',
    tag: task.tag?.toLowerCase() as DiaryDetails['tag'],
    due: dueText(task.schedule),
    late: minutesLate(task.schedule, now),
    repeat: repeats ? task.schedule!.repeat : undefined,
    every: repeats && task.schedule!.repeat === 'custom' ? task.schedule!.customEvery : undefined,
    moves: task.postponeCount || undefined,
    age: hoursSince(task.createdAt, now),
    steps: steps || undefined,
    steps_done: steps ? task.subReminders.filter((step) => step.completed).length : undefined,
    note: task.sourceNoteId,
    ...listFacts(all, now)
  };
}

/** How full the list was, which says how much a choice was worth. */
export function listFacts(all: readonly ReminderItem[], now: Date): DiaryDetails {
  const open = all.filter((task) => !task.completed);
  return { open: open.length, overdue: open.filter((task) => isReminderOverdue(task, now)).length || undefined };
}

/** What changed about the date. Undefined when nothing did. */
export function planChange(
  was: ReminderSchedule | null | undefined, next: ReminderSchedule | null | undefined
): DiaryDetails | undefined {
  const from = dueText(was);
  const to = dueText(next);
  const repeat = { repeat_was: was?.repeat ?? 'none', repeat: next?.repeat ?? 'none' };
  const rhythm = (plan?: ReminderSchedule | null) => !plan || plan.repeat === 'none' ? ''
    : JSON.stringify([plan.repeat, plan.repeat === 'weekly' && plan.weeklyDays,
      plan.repeat === 'custom' && [plan.customEvery, plan.customUnit]]);
  const repeats = rhythm(was) !== rhythm(next);
  if (from === to && !repeats) return undefined;
  // Both dates are always named, also when there is none, so that they win over the facts of before.
  const dates: DiaryDetails = { due_was: from, due: to, ...(repeats ? repeat : {}) };
  if (from === to) return { ...dates, change: 'repeat' };
  if (!from) return { ...dates, change: 'set' };
  if (!to) return { ...dates, change: 'clear' };
  if (was!.date === next!.date) {
    if (!was!.time || !next!.time) return { ...dates, change: 'time' };
    return { ...dates, change: next!.time > was!.time ? 'later' : 'earlier' };
  }
  return { ...dates, change: next!.date! > was!.date! ? 'later' : 'earlier' };
}

/** How many letters a note has, without its layout. */
export const noteLength = (html: string | undefined) =>
  (html ?? '').replace(/<[^>]*>/g, '').replace(/&[#\w]+;/g, '.').trim().length;

/** The lines of a note that can be ticked off, and how many are. */
export function noteTicks(html: string | undefined): { steps: number; steps_done: number } {
  const ticks = (html ?? '').match(/data-checked="(true|false)"/g) ?? [];
  return { steps: ticks.length, steps_done: ticks.filter((tick) => tick.includes('true')).length };
}

export function noteFacts(note: Pick<NoteItem, 'title' | 'html' | 'createdAt' | 'pinned'>, now: Date): DiaryDetails {
  const ticks = noteTicks(note.html);
  return {
    words: countWords(note.title ?? ''), chars: noteLength(note.html), age: hoursSince(note.createdAt, now),
    pinned: note.pinned || undefined, ...(ticks.steps ? ticks : {})
  };
}

/**
 * The open task that a timer label is about. Labels are plain text: the title, or the title and a step
 * ("Pay rent: open the page").
 */
export function taskOfLabel(label: string, all: readonly ReminderItem[]): ReminderItem | undefined {
  const text = label.trim();
  if (!text) return undefined;
  const fits = all.filter(({ title }) => text === title || text.startsWith(`${title}: `));
  // The longest title fits best, and an open task goes before a finished one.
  return fits.sort((a, b) => b.title.length - a.title.length || Number(a.completed) - Number(b.completed))[0];
}
