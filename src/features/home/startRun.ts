import { useCallback, useState } from 'react';
import { onAccountLeft } from '../../core/storage/scope';
import { currentSprintStep, sprintStepKind, sprintSummary, type SprintState, type SprintStepKind } from '../../domain/reminders/sprint';
import type { ReminderItem } from '../../domain/reminders/types';
import { recordRun } from './diary/useCardDiary';

export const TWO_MINUTES = 120_000;

/** Two minutes that run in the start card, for one thing or for several, one after the other. */
export interface StartRun {
  sprint: SprintState;
  /** The one that is up. */
  id: string;
  /**
   * A clock, or for one whose time has passed the question whether it is done. Decided when it comes
   * up, so the card does not change under somebody's hands when a time passes meanwhile.
   */
  kind: SprintStepKind;
  /** The moment the clock ends, or null while it rests. */
  endsAt: number | null;
  /** What was left when it was stopped, in milliseconds. */
  left: number;
}

let running: StartRun | null = null;
onAccountLeft(() => {
  running = null;
});

/** It lives next to the page, so the clock goes on while somebody looks at another one. Nothing is saved. */
export function useStartRun() {
  const [run, setRun] = useState(running);
  const keep = useCallback((next: StartRun | null) => {
    recordRun(running, next);
    running = next;
    setRun(next);
  }, []);
  return [run, keep] as const;
}

/** Goes on with the first one that is still open, with a full clock. Null when none is left. */
export function nextRun(sprint: SprintState | null, reminders: readonly ReminderItem[], now: Date): StartRun | null {
  const step = sprint && currentSprintStep(sprint, reminders);
  if (!step) return null;
  return {
    sprint,
    id: step.reminder.id,
    kind: sprintStepKind(step.reminder, now),
    endsAt: now.getTime() + TWO_MINUTES,
    left: TWO_MINUTES
  };
}

/** Whole seconds that are left. A clock of the device that was set back never makes them more than two minutes. */
export function secondsLeft(run: StartRun, now: number): number {
  const left = run.endsAt === null ? run.left : run.endsAt - now;
  return Math.ceil(Math.min(TWO_MINUTES, Math.max(0, left)) / 1000);
}

/** The same run, stopped for a moment or going on. */
export function restOrGoOn(run: StartRun, now: number): StartRun {
  if (run.endsAt === null) return { ...run, endsAt: now + run.left };
  return { ...run, endsAt: null, left: Math.min(TWO_MINUTES, Math.max(0, run.endsAt - now)) };
}

/** At the end of several: "All 3 done", "2 done, 1 skipped". One that was taken back does not count as done. */
export function runSummary(sprint: SprintState, isDone: (id: string) => boolean): string {
  const count = sprint.ids.length;
  if (count < 2) return '';
  const done = Math.min(sprint.done, sprint.ids.filter(isDone).length);
  if (done === count) return count === 2 ? 'Both done' : `All ${count} done`;
  return sprintSummary({ ...sprint, done }).replaceAll(' · ', ', ');
}
