/** A press leads somewhere right away. What was pressed longer ago has nothing to do with what opens now. */
const JUST_NOW_MS = 1500;
/** The second press of a double tap comes this soon after the first one, and at most so far away from it. */
const SECOND_MS = 380;
const SECOND_PX = 32;

/** What reads as one thing on the screen, and so what something grows out of. */
const THINGS = '[data-grows], .cal-ev, .next-day, .row, .hit, button, a, [role="button"], summary, label';

/** Where a finger or the mouse has pressed. A key has no place. */
interface Press {
  at: number;
  x: number;
  y: number;
  isKey: boolean;
}

let last: { part: HTMLElement; at: number } | null = null;
let press: Press | null = null;
/** Its second half does nothing. */
let first: Press | null = null;
/** The last time Enter or the space bar went down, and whether it only was still held. */
let key = { at: -Infinity, isHeld: false };

const isWithin = (ms: number, at: number) => {
  const since = performance.now() - at;
  return since >= 0 && since <= ms;
};

const remember = (event: Event) => {
  const part = event.target instanceof Element ? event.target.closest<HTMLElement>(THINGS) : null;
  if (part) last = { part, at: performance.now() };
};

/** What kind of press this is. Null for one of a screen reader or of the app itself: those never come twice by accident. */
function pressOf({ detail, clientX: x, clientY: y }: MouseEvent): Press | null {
  const at = performance.now();
  if (detail > 0) return x === 0 && y === 0 ? null : { at, x, y, isKey: false };
  if (!isWithin(JUST_NOW_MS, key.at)) return null;
  // Each time a key goes down it presses once.
  key = { ...key, at: -Infinity };
  return { at, x, y, isKey: true };
}

function isSecond(now: Press | null): boolean {
  if (!first || !now || first.isKey !== now.isKey) return false;
  if (now.isKey && key.isHeld) return true;
  if (isWithin(SECOND_MS, first.at) && (now.isKey || Math.hypot(now.x - first.x, now.y - first.y) <= SECOND_PX)) return true;
  first = null;
  return false;
}

if (typeof window !== 'undefined') {
  // Before all others, also those of React.
  window.addEventListener('click', (event) => {
    const now = pressOf(event);
    if (isSecond(now)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    press = now;
    remember(event);
  }, true);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    key = { at: performance.now(), isHeld: event.repeat };
    remember(event);
  }, true);
}

/** What was pressed just now: what opens comes from there, and goes back to it. */
export function pressed(): HTMLElement | null {
  return last && isWithin(JUST_NOW_MS, last.at) ? last.part : null;
}

/**
 * Call it when a press has put something else under the finger. The second press of a double tap, and Enter that is
 * held down, were still meant for what was there before. So they do nothing.
 */
export function ignoreSecond(): void {
  if (press && isWithin(SECOND_MS, press.at)) first = press;
}
