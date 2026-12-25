import { factsOf } from '../../../core/diary/tasks';
import { secondsSince, where } from '../../../core/diary/where';
import type { DiaryDetails } from '../../../domain/diary/actions';
import type { SprintState } from '../../../domain/reminders/sprint';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';

/** What the Reminders page shows. The same press can mean something else, depending on this. */
export interface PageNow {
  reminders: ReminderItem[];
  /** The line on top, to add a task. `duplicate` asks what to do with one that is there already. */
  draft: { title: string; voice: { listening: boolean }; duplicate: { existing: ReminderItem } | null };
  filters: { filter: string; active: readonly unknown[]; completed: readonly unknown[] };
  displayMode: 'list' | 'agenda';
  /** The finished ones. Nothing while a search shows them by itself. */
  doneOpen: boolean | null;
  mirrorOpen: boolean;
  binOpen: boolean;
  binCount: number;
  ignitionId: string | null;
  sprint: SprintState | null;
}

interface Draft {
  since: number;
  how: 'typed' | 'voice';
  /** The most there ever was, because it is empty again when it is given up. */
  words: number;
  letters: number;
}

/** What is open below a task, from opening it to closing it. */
interface Part {
  id: string;
  part: 'date' | 'category' | 'step';
  since: number;
  /** How many times something was chosen in it. */
  count: number;
  planWas: ReminderSchedule | null;
  plan: ReminderSchedule | null;
  /** How the task stood when this was opened, and where. */
  facts: DiaryDetails;
}

/**
 * One for the whole app, because the page and the hooks that change tasks are different places that
 * have to know about each other's presses.
 */
export const page = {
  now: null as PageNow | null,
  /** The task that is being written. Whoever saves it takes it. */
  draft: null as Draft | null,
  part: null as Part | null,
  tryFrom: 0,
  sprintFrom: 0,
  /** The last task that was ticked off. */
  doneId: null as string | null
};

export const taskById = (id: string) => page.now?.reminders.find((one) => one.id === id);
export function factsById(id: string, all = page.now?.reminders ?? []): DiaryDetails {
  const task = all.find((one) => one.id === id);
  return task ? factsOf(task, all) : {};
}

/** Where in the app a press on this task was. */
export function placeOf(task: ReminderItem | undefined): DiaryDetails['from'] {
  const { now } = page;
  // The page itself can still be up for a moment, while it fades out.
  if (where.screen === 'home') return 'home';
  if (!now) return undefined;
  if (now.sprint) return 'sprint';
  if (task && now.ignitionId === task.id) return 'ignite';
  if (task?.completed) return 'done_list';
  return now.displayMode === 'agenda' ? 'calendar' : 'list';
}

/** The task they were writing is saved now. How it was written goes with it. */
export function takeDraft(): DiaryDetails {
  const { draft } = page;
  page.draft = null;
  return draft ? { how: draft.how, seconds: secondsSince(draft.since) } : {};
}
