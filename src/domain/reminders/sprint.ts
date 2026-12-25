import { isReminderOverdue, parseTimeMinutes } from './overdue';
import type { ReminderItem } from './types';

/**
 * A quick sprint: a short list of tasks walked through one at a time, each with the 2-minute
 * timer. It is started from a batch ("Do these now") or from the late bar ("Do it now").
 */
export interface SprintState {
  /** The tasks of the sprint, in the order they are walked. */
  ids: string[];
  /** How far the sprint has come in `ids`. Equal to `ids.length` when it is over. */
  index: number;
  /** How many tasks were ticked as done. */
  done: number;
  /** How many were passed over with "Skip". */
  skipped: number;
  /** How many were moved to another day. */
  moved: number;
}

export type SprintOutcome = 'done' | 'skipped' | 'moved';

/**
 * What a sprint offers for a task. `timer` is the 2-minute timer. `decide` is for a late task
 * that has a time of day, such as a meeting that was missed: there is nothing left to start, so
 * it asks whether the task is done or should move.
 */
export type SprintStepKind = 'timer' | 'decide';

export interface SprintStep {
  reminder: ReminderItem;
  /** Counts from 1, for "1 of 3". */
  position: number;
  total: number;
}

/** Starts a sprint through these tasks, in this order. Null when there is nothing to walk through. */
export function startSprint(ids: readonly string[]): SprintState | null {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return null;
  return { ids: unique, index: 0, done: 0, skipped: 0, moved: 0 };
}

/**
 * The task the sprint is on: the first one from its place onward that is still open. A task that
 * was finished or deleted somewhere else in the meantime is passed over. Null when the sprint is
 * over.
 */
export function currentSprintStep(state: SprintState, open: readonly ReminderItem[]): SprintStep | null {
  for (let at = Math.max(0, state.index); at < state.ids.length; at += 1) {
    const reminder = open.find((item) => item.id === state.ids[at] && !item.completed);
    if (reminder) return { reminder, position: at + 1, total: state.ids.length };
  }
  return null;
}

/** Records what happened to a task of the sprint and moves on to the one after it. */
export function advanceSprint(state: SprintState, id: string, outcome: SprintOutcome): SprintState {
  const at = state.ids.indexOf(id);
  // A task that is not in the sprint changes nothing.
  if (at < 0 || at < state.index) return state;
  return { ...state, index: at + 1, [outcome]: state[outcome] + 1 };
}

/**
 * One that was ticked in the sprint is open again. The sprint goes on from where it is and only counts one less.
 */
export function takeBackDone(state: SprintState): SprintState {
  return { ...state, done: Math.max(0, state.done - 1) };
}

/** Late, and set for a time of day: the sprint asks about it instead of starting the timer. */
export function sprintStepKind(reminder: ReminderItem, now: Date = new Date()): SprintStepKind {
  const hasTime = parseTimeMinutes(reminder.schedule?.time) !== null;
  return hasTime && isReminderOverdue(reminder, now) ? 'decide' : 'timer';
}

/** What a finished sprint did, in a few words. Only what really happened is counted. */
export function sprintSummary(state: SprintState): string {
  const parts = [
    state.done > 0 ? `${state.done} done` : '',
    state.moved > 0 ? `${state.moved} moved` : '',
    state.skipped > 0 ? `${state.skipped} skipped` : ''
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Nothing was changed';
}
