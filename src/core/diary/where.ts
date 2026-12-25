import type { DiaryDetails } from '../../domain/diary/actions';

/**
 * Where the person is right now. Some things can be used from several places, and the diary says from
 * which one. `useDiary` keeps it up to date.
 */
export const where = {
  screen: 'home' as NonNullable<DiaryDetails['screen']>,
  /** The quick command window is open. */
  command: false,
  /** What the running search shows, in the order on the screen. */
  found: null as { tasks: string[]; notes: string[] } | null,
  /** When they last went from one item straight to another. */
  jumpedAt: 0,
  /** When they last took a task to the timer. */
  focusAt: 0,
  /** When they last had a finished round written into their notes. */
  roundKeptAt: 0,
  /** The note they just made. The app opens it by itself, so nobody opened it. */
  madeNote: ''
};

/** Something that happened in the same press, or right after it. */
export const justNow = (at: number, withinMs = 1000) => Math.abs(Date.now() - at) < withinMs;
export const secondsSince = (at: number) => Math.max(0, (Date.now() - at) / 1000);

let hiddenAt = 0;
let hiddenMs = 0;
/** Another tab or app is in front, or the app is back. Gives the seconds that they were gone. */
export function setHidden(hidden: boolean): number {
  if (hidden) {
    hiddenAt ||= Date.now();
    return 0;
  }
  const gone = hiddenAt ? Date.now() - hiddenAt : 0;
  hiddenMs += gone;
  hiddenAt = 0;
  return gone / 1000;
}
/** A clock that stands still while the app is hidden, for how long something was really on the screen. */
export const screenClock = () => (hiddenAt || Date.now()) - hiddenMs;
export const secondsOnScreen = (from: number) => Math.max(0, (screenClock() - from) / 1000);
