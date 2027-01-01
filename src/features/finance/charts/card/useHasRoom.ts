import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/**
 * Whether some words have room on the page. The page holds them a second time, unseen: in an outer part that is as wide as
 * the room, and in an inner part that is as wide as the words need. So the browser itself says it, with the letters it
 * really has. What is shown never changes the answer, so it can not go back and forth. It is asked again when the words
 * are others, and when the window or the letters get another size.
 */
export function useHasRoom(words: string): [RefObject<HTMLDivElement | null>, boolean] {
  const room = useRef<HTMLDivElement>(null);
  const [hasRoom, setHasRoom] = useState(true);
  useLayoutEffect(() => {
    const outer = room.current;
    const inner = outer?.firstElementChild;
    if (!outer || !inner) return;
    const measure = () => setHasRoom(inner.getBoundingClientRect().width <= outer.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(outer);
    watch.observe(inner);
    return () => watch.disconnect();
  }, [words]);
  return [room, hasRoom];
}
