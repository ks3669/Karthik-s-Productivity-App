import { useLayoutEffect, useState, type RefObject } from 'react';

/** True while there is room for two pages side by side. The style sheet decides when, with `--pages`. */
export function useTwoPages(page: RefObject<HTMLElement | null>): boolean {
  const [twoPages, setTwoPages] = useState(false);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const look = () => setTwoPages(getComputedStyle(element).getPropertyValue('--pages').trim() === '2');
    look();
    const watch = new ResizeObserver(look);
    // A narrow page keeps its width while the window around it grows.
    watch.observe(element.closest('.ws-stage-body') ?? element);
    return () => watch.disconnect();
  }, [page]);
  return twoPages;
}
