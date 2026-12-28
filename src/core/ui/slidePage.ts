/** As long as something takes to unfold, so that both come to rest together. */
const SLIDE_MS = 320;

/** With these keys somebody scrolls the page. */
const SCROLL_KEYS = ['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '];

/** Whatever moves in one of these parts right now. */
export const isMoving = (...parts: (Element | null | undefined)[]) =>
  parts.some((part) => part?.getAnimations?.().some(({ playState }) => playState === 'running'));

/** Ends the last one. Two at once would pull the page to and fro. */
let endLast = () => {};

/**
 * Moves a page in one go to where `goal` says. That is asked anew on every frame. Whoever presses or scrolls
 * meanwhile has the page: it holds still at once, so that a finger meets what it came down on. Only what still
 * opens above that place pushes it down a little. For something that opens further down, `isOpening` says how
 * long it does, because there is only room to move once the page has grown. Returns how to call it off.
 *
 * The browser's own smooth scrolling stops at the end that the page has when it begins, and goes on under a finger.
 */
export function slidePage(page: HTMLElement, goal: () => number, isOpening: () => boolean = () => false): () => void {
  endLast();
  const from = page.scrollTop;
  const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let isHeld = false;
  let isOver = false;
  let began: number | undefined;
  let frame = 0;

  const hold = () => {
    isHeld = true;
  };
  // Among the days of a calendar the arrows go from day to day, and then they do not scroll.
  const onKey = ({ key, defaultPrevented }: KeyboardEvent) => {
    if (SCROLL_KEYS.includes(key) && !defaultPrevented) hold();
  };
  const stop = () => {
    // Called off late, it must not take away what the next one needs.
    if (isOver) return;
    isOver = true;
    window.cancelAnimationFrame(frame);
    window.removeEventListener('pointerdown', hold, true);
    window.removeEventListener('wheel', hold, true);
    window.removeEventListener('keydown', onKey);
    page.style.overflowAnchor = '';
  };
  const step = (now: number) => {
    began ??= now;
    const left = isStill || isHeld ? 0 : Math.max(0, 1 - (now - began) / SLIDE_MS);
    if (!isHeld) {
      const to = goal();
      page.scrollTop = to + (from - to) * left ** 3;
    }
    if (left > 0 || isOpening()) frame = window.requestAnimationFrame(step);
    else stop();
  };

  // Chromium moves a page by itself while it grows, and at its end that is along with what opens there. So this
  // is off until everything has opened, also under a finger.
  page.style.overflowAnchor = 'none';
  window.addEventListener('pointerdown', hold, true);
  window.addEventListener('wheel', hold, { capture: true, passive: true });
  window.addEventListener('keydown', onKey);
  endLast = stop;
  if (isStill) step(0);
  else frame = window.requestAnimationFrame(step);
  return stop;
}
