import { forgetQuiet, record, recordWhenQuiet, safely } from '../../../core/diary/record';
import { secondsSince } from '../../../core/diary/where';
import type { DiaryDetails } from '../../../domain/diary/actions';
import { planChange } from '../../../domain/diary/facts';
import type { ReminderItem } from '../../../domain/reminders/types';
import { factsById, page, placeOf, taskById } from './page';

const LOOK = 'task-look';

/**
 * The calendar, the categories or the line for a step opened below a task, or closed again. In the
 * calendar every press counts at once, but only what came out of it is worth a line.
 */
export const recordRowPart = safely((next: { id: string; part: 'date' | 'category' | 'step' } | null) => {
  closePart();
  if (next) openPart(next.id, next.part);
});

export function openPart(id: string, part: 'date' | 'category' | 'step', all: ReminderItem[] = page.now?.reminders ?? []) {
  const task = all.find((one) => one.id === id);
  const plan = task?.schedule ?? null;
  if (!task) return;
  const facts = { ...factsById(id, all), from: placeOf(task) };
  page.part = { id, part, since: Date.now(), count: 0, planWas: plan, plan, facts };
}

export function closePart(): void {
  const { part: open } = page;
  page.part = null;
  if (!open) return;
  const { id, part, count, facts } = open;
  const seconds = secondsSince(open.since);
  const change = part === 'date' ? planChange(open.planWas, open.plan) : undefined;
  if (change) record('task.plan', id, { ...facts, ...change, seconds, count });
  // Another category and a new step have a line of their own.
  else if (part === 'date' || !count) {
    const look = { ...facts, part, seconds, count: count || undefined };
    recordWhenQuiet(LOOK, () => record('task.look', id, look), 50);
  }
}

let words: { since: number; facts: DiaryDetails } | null = null;
const recordWords = safely((id: string, isOpen: boolean) => {
  const was = words;
  words = isOpen ? { since: Date.now(), facts: { ...factsById(id), from: placeOf(taskById(id)) } } : null;
  if (isOpen || !was) return;
  const look: DiaryDetails = { ...was.facts, part: 'title', seconds: secondsSince(was.since) };
  recordWhenQuiet(LOOK, () => record('task.look', id, look), 50);
});

/** The words of a task were pressed, so that they can be changed, or they are done with it. */
export const recordedWords = (id: string, edit: (isOpen: boolean) => void) => (isOpen: boolean) => {
  edit(isOpen);
  recordWords(id, isOpen);
};

/** The press that closed it also changed something, so it was more than a look. */
export const wasNoLook = () => forgetQuiet(LOOK);
