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
      const words = row.current?.querySelector<HTMLElement>('.row-line');
      const opened = row.current?.querySelector<HTMLElement>('.rem-under.is-on');
      if (!words || !opened) return;
      // The words above it stay in sight as well. On a phone they can take several lines.
      opened.style.scrollMarginTop = `${words.offsetHeight + 8}px`;
      const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      opened.scrollIntoView?.({ block: 'nearest', behavior: isStill ? 'auto' : 'smooth' });
    }, UNFOLDED_MS);
    return () => window.clearTimeout(timer);
  }, [row, open]);
}
