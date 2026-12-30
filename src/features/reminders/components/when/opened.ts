import { isMoving, slidePage } from '../../../../core/ui/slidePage';

/** The line that something opened in, with all that belongs to it: a row, or the line to add one. */
export const homeOf = (part: Element) => part.closest('.row, .pill') ?? part;

/** Somebody asked their computer or phone for less movement. */
export const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * What opens near the lower edge comes into sight, along with the opening and not after it. The line
 * it belongs to stays in sight as well. Returns how to call it off.
 */
export function bringIntoSight(part: HTMLElement): () => void {
  const page = part.closest<HTMLElement>('.ws-stage-body, .leaf-body');
  if (!page) return () => {};
  const from = page.scrollTop;
  const goal = () => {
    const edge = page.getBoundingClientRect();
    const missing = part.getBoundingClientRect().bottom + 18 - edge.bottom;
    const room = homeOf(part).getBoundingClientRect().top - edge.top - 12;
    return Math.max(from, page.scrollTop + Math.min(missing, room));
  };
  return slidePage(page, goal, () => isMoving(part.closest('.unfold'), part.firstElementChild));
}
