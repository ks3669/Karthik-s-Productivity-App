import { useEffect, type RefObject } from 'react';

/** A little longer than something takes to unfold. Before that its end is not where it will be. */
const UNFOLDED_MS = 340;

/**
 * What opens below a row near the end of the window would stay out of sight. So the page moves just
 * far enough to show it, and not at all when it is in sight already.
 */
export function useSeenWhenOpen(row: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      row.current
        ?.querySelector('.rem-under.is-on')
        ?.scrollIntoView?.({ block: 'nearest', behavior: isStill ? 'auto' : 'smooth' });
    }, UNFOLDED_MS);
    return () => window.clearTimeout(timer);
  }, [row, open]);
}
