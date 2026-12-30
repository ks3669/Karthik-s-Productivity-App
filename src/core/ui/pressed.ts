/** A press leads somewhere right away. What was pressed longer ago has nothing to do with what opens now. */
const JUST_NOW_MS = 1500;

/** What reads as one thing on the screen, and so what something grows out of. */
const THINGS = '[data-grows], .cal-ev, .next-day, .row, .hit, button, a, [role="button"], summary, label';

let last: { part: HTMLElement; at: number } | null = null;

const remember = (event: Event) => {
  const part = event.target instanceof Element ? event.target.closest<HTMLElement>(THINGS) : null;
  if (part) last = { part, at: performance.now() };
};

if (typeof document !== 'undefined') {
  document.addEventListener('click', remember, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') remember(event);
  }, true);
}

/** What was pressed just now: what opens comes from there, and goes back to it. */
export function pressed(): HTMLElement | null {
  if (!last || performance.now() - last.at > JUST_NOW_MS) return null;
  return last.part;
}
