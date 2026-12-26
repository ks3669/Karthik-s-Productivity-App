import { useSyncExternalStore } from 'react';
import { onAccountLeft } from '../../core/storage/scope';

/** The reminder, or one step of it, that somebody pressed "Focus" on. */
export interface FocusTask {
  id: string;
  /** What the clock says it is for. For a step it is "Move flat: Call the landlord". */
  title: string;
  /** The words of the step, when it is one. */
  step?: string;
}

/** One finished round, as the timer remembers it. Only compared, never read here. */
type Round = object | null;

export interface FocusRoom {
  task: FocusTask | null;
  /** The card lies over the page. Closed, a clock that goes on shows as a small pill. */
  isOpen: boolean;
  /** Another one was pressed while a clock was going. The card asks which one it should be. */
  asks: FocusTask | null;
  /** The last round that was answered already, so the card does not ask about it again. */
  seen: Round;
}

const EMPTY: FocusRoom = { task: null, isOpen: false, asks: null, seen: null };

let room = EMPTY;
const listeners = new Set<() => void>();
export const setRoom = (change: Partial<FocusRoom>) => {
  room = { ...room, ...change };
  listeners.forEach((listen) => listen());
};
export const leaveRoom = (seen: Round = room.seen) => setRoom({ ...EMPTY, seen });
onAccountLeft(() => setRoom(EMPTY));

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** It lives next to the page, so it is still there when somebody comes back from another one. Nothing is saved. */
export const useFocusRoom = () => useSyncExternalStore(listen, () => room);

/** A press starts the first one. Holding goes on to the next, at these moments in milliseconds. */
export const HOLD_AT = [0, 500, 1250, 2150];

/** What the button offers. Whoever set rounds of 40 minutes in the timer gets those as the longest. */
export const holdLengths = (round: number) => [2, 5, 15, round > 15 ? round : 25];

/** Which of the lengths it is after holding for so long. */
export const heldFor = (ms: number) => HOLD_AT.reduce((found, at, index) => (ms >= at ? index : found), 0);

interface OpenReminder {
  id: string;
  title: string;
  subReminders?: readonly { title: string }[];
}

/** Finds what a clock is for by its words alone: after the page was loaded again nothing else is left. */
export function taskOf(label: string, reminders: readonly OpenReminder[]): FocusTask | null {
  const words = label.trim();
  if (!words) return null;
  for (const { id, title, subReminders = [] } of reminders) {
    if (title === words) return { id, title };
    const step = subReminders.find((one) => `${title}: ${one.title}` === words);
    if (step) return { id, title: words, step: step.title };
  }
  return null;
}
