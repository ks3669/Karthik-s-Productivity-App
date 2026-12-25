import type { DiaryDetails } from '../../domain/diary/actions';
import { countWords, noteFacts, planChange, taskOfLabel } from '../../domain/diary/facts';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem, TrashedReminderItem } from '../../domain/reminders/types';
import { STORAGE_KEYS } from '../storage/keys';
import { getLocalStorageJson } from '../storage/scope';
import { record, safely } from './record';
import { factsNow, factsOf, tasksNow } from './tasks';
import { where } from './where';

/*
 * Lines for what screens hand over to each other, and for tasks and notes that are changed where nobody has
 * the list (core/bridge). Everything there is called by a press, but by presses in different places.
 */

/** They opened something that a search had found. False when it did not come from a search. */
function recordFound(kind: 'task' | 'note', id: string | undefined): boolean {
  const { found } = where;
  const place = found && id ? (kind === 'note' ? found.notes : found.tasks).indexOf(id) + 1 : 0;
  if (!place) return false;
  const results = found!.tasks.length + found!.notes.length;
  record('search.open', id, { kind, place, results, screen: where.screen, from: where.command ? 'command' : undefined });
  return true;
}

/**
 * They opened a shared note, or their own original of one. The Notes page writes down the opening itself.
 * `isJump`: they did not choose it from the list there.
 */
export const recordSharedJump = safely((id?: string, isJump?: boolean) => {
  if (recordFound('note', id) || isJump) where.jumpedAt = Date.now();
});

/** They went to an item: from a search, from the summary on Home, or from another item. */
export const recordJump = safely((to: 'pomodoro' | 'reminder' | 'notes', id?: string) => {
  where.jumpedAt = Date.now();
  // A note that they just began opens by itself.
  if (id && id === where.madeNote) return;
  const kind = to === 'notes' ? 'note' : 'task';
  if (recordFound(kind, id)) return;
  if (where.screen === 'home') return record('summary.open', id, { screen: to });
  // On the same screen it only moves into sight. A note that opens there gets its line from the page.
  if (where.screen === to) return;
  record('link.open', id, { kind, from: where.screen === 'notes' ? 'note' : where.screen === 'reminder' ? 'task' : undefined });
});

/** They took a task, a step or something they typed to the focus timer. */
export const recordFocusAsk = safely((label: string) => {
  where.focusAt = Date.now();
  const task = taskOfLabel(label, tasksNow());
  record('focus.ask', task?.id, {
    ...(task ? factsNow(task.id) : { words: countWords(label) }),
    step: task?.subReminders?.find(({ title }) => label.trim() === `${task.title}: ${title}`)?.id,
    from: where.command ? 'command' : where.screen === 'home' ? 'card' : undefined
  });
});

/** Tasks that were made outside the Reminders page, or from mails. `all` holds them already. */
export function recordedAdded<T extends { id: string }>(made: T[], all: readonly unknown[], how: DiaryDetails['how']): T[] {
  safely(() => {
    const tasks = all as readonly ReminderItem[];
    const from = where.command ? 'command' : where.screen === 'home' ? 'home' : where.screen === 'notes' ? 'note' : undefined;
    for (const { id } of made) {
      const task = tasks.find((one) => one.id === id);
      if (task) record('task.add', id, { ...factsOf(task, tasks), how, from });
    }
  })();
  return made;
}

/**
 * They changed a saved task somewhere else than in the list, such as in a note or in an alert. It has to be
 * called before that is saved, with the same `change`.
 */
export const recordSavedChange = safely((
  id: string, change: (task: ReminderItem) => ReminderItem, from: DiaryDetails['from'], saved: readonly unknown[] = tasksNow()
) => {
  const all = saved as readonly ReminderItem[];
  const was = all.find((one) => one?.id === id);
  if (!was) return;
  const is = change(was);
  const facts = { ...factsOf(was, all), from };
  const plan = planChange(was.schedule, is.schedule);
  if (was.completed && !is.completed && plan) record('task.next', id, { ...facts, ...plan, change: undefined, done: true });
  else if (was.completed !== is.completed) record(is.completed ? 'task.done' : 'task.undone', id, facts);
  else if (plan) record('task.plan', id, { ...facts, ...plan });
});

/** They threw a task away next to the note it came from. It has to be called before that is saved. */
export const recordRemovedInNote = safely((id: string) => {
  if (tasksNow().some((one) => one?.id === id)) record('task.bin', id, { ...factsNow(id), from: 'note' });
});
/** And took it back. */
export const recordBroughtBack = safely((id: string) => {
  const bin = getLocalStorageJson<TrashedReminderItem[]>(STORAGE_KEYS.REMINDERS_TRASH, []);
  const task = bin.find((one) => one?.id === id);
  if (task) record('task.restore', id, { ...factsOf(task), from: 'note' });
});

/** They began a note from Home, with the words they typed there as its title. */
export const recordNoteBegun = safely((note: Pick<NoteItem, 'id' | 'title' | 'html' | 'createdAt'>) => {
  where.madeNote = note.id;
  record('note.add', note.id, { ...noteFacts(note, new Date()), how: 'typed', from: 'home' });
});

/** They had a finished round written into their notes. The question for that is answered in the same press. */
export const recordRoundKept = () => { where.roundKeptAt = Date.now(); };
