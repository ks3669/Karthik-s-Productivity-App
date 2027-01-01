import { useCallback, useEffect, useState } from 'react';

type Next = () => HTMLElement | null | undefined;

/**
 * Many buttons go away with their answer, and then the keyboard is nowhere. Call this after such an answer: once the page
 * is drawn again, the keyboard goes on with what `next` finds. When it is still somewhere, it stays there.
 */
export function useGoesOn(): (next: Next) => void {
  const [todo, setTodo] = useState<{ next: Next } | null>(null);
  useEffect(() => {
    if (!todo || (document.activeElement && document.activeElement !== document.body)) return;
    todo.next()?.focus({ preventScroll: true });
  }, [todo]);
  return useCallback((next: Next) => setTodo({ next }), []);
}
