import { useCallback, useState } from 'react';
import { onAccountLeft } from '../../core/storage/scope';
import { currentSprintStep, sprintStepKind, sprintSummary, type SprintState, type SprintStepKind } from '../../domain/reminders/sprint';
import type { ReminderItem } from '../../domain/reminders/types';
import { LONGEST_ROUND } from '../../domain/round';

export const TWO_MINUTES = 120_000;
const MINUTE = 60_000;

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
  /** How long the clock is in all, in milliseconds: two minutes, and what somebody added to them. */
  length: number;
}

let running: StartRun | null = null;
onAccountLeft(() => {
  running = null;
});

/** It lives next to the page, so the clock goes on while somebody looks at another one. Nothing is saved. */
export function useStartRun() {
  const [run, setRun] = useState(running);
  const keep = useCallback((next: StartRun | null) => {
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
    left: TWO_MINUTES,
    length: TWO_MINUTES
  };
}

/** What is left, in milliseconds. A clock of the device that was set back never makes it more than the clock is long. */
const leftOf = ({ endsAt, left, length }: StartRun, now: number) =>
  Math.min(length, Math.max(0, endsAt === null ? left : endsAt - now));

/** Whole seconds that are left. */
export const secondsLeft = (run: StartRun, now: number): number => Math.ceil(leftOf(run, now) / 1000);

/** The same run, stopped for a moment or going on. */
export function restOrGoOn(run: StartRun, now: number): StartRun {
  if (run.endsAt === null) return { ...run, endsAt: now + run.left };
  return { ...run, endsAt: null, left: leftOf(run, now) };
}

/**
 * The same run with so many minutes more, or less when they are below zero. One that is over goes on with them. When
 * nothing would be left, or it is as long as it can be, the same run comes back.
 */
export function withMinutes(run: StartRun, minutes: number, now: number): StartRun {
  const more = Math.min(minutes * MINUTE, LONGEST_ROUND * MINUTE - run.length);
  const left = leftOf(run, now) + more;
  if (more === 0 || left <= 0 || run.length + more < TWO_MINUTES) return run;
  return { ...run, length: run.length + more, left, endsAt: run.endsAt === null ? null : now + left };
}

/** At the end of several: "All 3 done", "2 done, 1 skipped". One that was taken back does not count as done. */
export function runSummary(sprint: SprintState, isDone: (id: string) => boolean): string {
  const count = sprint.ids.length;
  if (count < 2) return '';
  const done = Math.min(sprint.done, sprint.ids.filter(isDone).length);
  if (done === count) return count === 2 ? 'Both done' : `All ${count} done`;
  return sprintSummary({ ...sprint, done }).replaceAll(' · ', ', ');
}
