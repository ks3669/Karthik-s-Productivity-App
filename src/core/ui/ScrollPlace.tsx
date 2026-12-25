import { useLayoutEffect } from 'react';

const scroller = () => document.querySelector('.ws-stage-body');
let shown = '';
let listTop = 0;

/** A new page starts at its top, not where the last one was left. */
export function scrollPageToTop() {
  shown = '';
  listTop = 0;
  scroller()?.scrollTo(0, 0);
}

/**
 * A page shows one thing after the other in the same scrolling area: a list, one note, the Recycle
 * Bin. Put this inside each of them. Then each opens at its top, and the `list` where it was left.
 * Reading and writing a note have the same name, so nothing moves between those two.
 */
export function ScrollPlace({ name }: { name: string }) {
  useLayoutEffect(() => {
    const page = scroller();
    if (!page) return;
    if (name !== shown) page.scrollTop = name === 'list' ? listTop : 0;
    shown = name;
    return () => {
      if (name !== 'list') return;
      listTop = page.scrollTop;
      shown = '';
    };
  }, [name]);
  return null;
}
