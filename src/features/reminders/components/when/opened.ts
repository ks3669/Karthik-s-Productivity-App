/** The line that something opened in, with all that belongs to it: a row, or the line to add one. */
export const homeOf = (part: Element) => part.closest('.row, .pill') ?? part;

/** Somebody asked their computer or phone for less movement. */
export const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * What opens near the lower edge comes into sight, along with the opening and not after it. The line
 * it belongs to stays in sight as well.
 */
export function bringIntoSight(part: HTMLElement) {
  const page = part.closest<HTMLElement>('.ws-stage-body');
  if (!page) return;
  const look = () => {
    const edge = page.getBoundingClientRect();
    const missing = part.getBoundingClientRect().bottom + 18 - edge.bottom;
    const room = homeOf(part).getBoundingClientRect().top - edge.top - 12;
    const up = Math.min(missing, room);
    if (up > 0) page.scrollBy({ top: up, behavior: isStill() ? 'auto' : 'smooth' });
  };
  look();
  // The last line of a page has nothing below it yet. There is only room to move once it has opened.
  const opening = part.closest('.unfold')?.getAnimations() ?? [];
  void Promise.allSettled(opening.map((movement) => movement.finished)).then(look);
}
