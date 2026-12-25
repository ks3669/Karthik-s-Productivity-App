import type { DiaryDetails } from '../../domain/diary/actions';
import { taskFacts } from '../../domain/diary/facts';
import type { ReminderItem } from '../../domain/reminders/types';
import { STORAGE_KEYS } from '../storage/keys';
import { getLocalStorageJson } from '../storage/scope';

/** The tasks as they are right now, for places that do not have them at hand. */
export function tasksNow(): ReminderItem[] {
  const saved = getLocalStorageJson<unknown>(STORAGE_KEYS.REMINDERS, []);
  return Array.isArray(saved) ? saved : [];
}

/** Guesses the category of a task that has none. It loads a moment later, together with the keeper. */
let guess: (task: ReminderItem) => DiaryDetails = () => ({});
export const setGuess = (next: typeof guess): void => { guess = next; };

/** How a task stands right now, for a line about it. */
export const factsOf = (task: ReminderItem, all: readonly ReminderItem[] = tasksNow()): DiaryDetails =>
  ({ ...taskFacts(task, all, new Date()), ...guess(task) });

/** The same for an id. `known` is an older copy, for when the task is gone by now. */
export function factsNow(id: string | undefined, known?: ReminderItem): DiaryDetails {
  const all = tasksNow();
  const task = all.find((one) => one.id === id) ?? known;
  return task ? factsOf(task, all) : {};
}
