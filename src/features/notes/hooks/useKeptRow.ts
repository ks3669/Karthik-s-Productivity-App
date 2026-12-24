import { useLayoutEffect, useRef } from 'react';

/**
 * For a list whose rows can go or move while the keyboard is on one of them: the keyboard stays where
 * it was, and does not fall back to the top of the page. `order` says which rows there are.
 */
export function useKeptRow(order: string) {
  const list = useRef<HTMLDivElement>(null);
  const rows = () => Array.from(list.current?.children ?? []) as HTMLElement[];
  // Looked up while drawing. Once the page has changed it is too late.
  const before = rows();
  const focused = document.activeElement as HTMLElement | null;
  const at = before.findIndex((row) => row.contains(focused));

  useLayoutEffect(() => {
    if (at < 0 || document.activeElement !== document.body) return;
    const now = rows();
    // A row that moved keeps the button that was pressed. Where one is gone, the next row has the
    // keyboard, and not a button in it, or Space (to scroll) would press that button.
    [focused, before[at], now[Math.min(at, now.length - 1)]]
      .find((place) => place?.isConnected)
      ?.focus({ preventScroll: true });
  }, [order]);

  return list;
}
