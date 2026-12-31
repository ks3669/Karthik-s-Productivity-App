import { useLayoutEffect, useRef, type RefObject } from 'react';

/** The styles have this many sizes for the words, from 0, the biggest, on. */
const SMALLEST = 4;

/**
 * Words of any length, all of them in sight. They get smaller step by step until they fit into the room that the
 * styles leave them (`max-height`, and `[data-fit]` for the sizes). Only what is too long for the smallest size is
 * scrolled, in its own place. A text field does not grow by itself, so it is made as high as its words.
 */
export function useFitted<Box extends HTMLElement>(words: string, onFit?: (box: Box) => void): RefObject<Box | null> {
  const box = useRef<Box>(null);
  const tell = useRef(onFit);
  tell.current = onFit;

  useLayoutEffect(() => {
    const one = box.current;
    if (!one) return;
    const isField = one instanceof HTMLTextAreaElement;
    const fit = () => {
      if (isField) one.style.height = 'auto';
      for (let size = 0; size <= SMALLEST; size += 1) {
        one.dataset.fit = String(size);
        // The smallest letters can have more room than the others, so it is asked for each time.
        if (one.scrollHeight <= (parseFloat(getComputedStyle(one).maxHeight) || Infinity)) break;
      }
      if (isField) one.style.height = `${one.scrollHeight}px`;
      tell.current?.(one);
    };
    fit();
    // The words also break anew when the menu beside the page opens, or a phone is turned. And the room gets smaller
    // when something else comes in, like a card of a reminder, or when the styles arrive after the words.
    const around = one.parentElement;
    const room = () => `${around?.clientWidth} ${getComputedStyle(one).maxHeight}`;
    let last = room();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (room() === last) return;
      fit();
      last = room();
    });
    watch?.observe(one);
    if (around) watch?.observe(around);
    window.addEventListener('resize', fit);
    return () => {
      watch?.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [words]);

  return box;
}
