import { useLayoutEffect, useState } from 'react';

/** Where nothing can be measured, as in a test, a drawing is as wide as on a computer. */
const USUAL = 640;

/** How wide the part of the page is that a chart draws in, in whole pixels. It follows the window. */
export function useWidth(): [(part: HTMLElement | null) => void, number] {
  const [part, setPart] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!part) return;
    const measure = () => setWidth(Math.floor(part.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(part);
    return () => watch.disconnect();
  }, [part]);
  return [setPart, width || USUAL];
}
