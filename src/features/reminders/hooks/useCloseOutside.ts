import { useEffect, useLayoutEffect, useRef } from 'react';

/** A press here is for something else: the quiet line with its Undo, an alert, a window on top. */
const BESIDE = '.said, .alert-toast-stack, [role="dialog"]';

/**
 * Closes what is open in place when somebody presses anywhere else, or Escape (`byKey`). It waits
 * for the end of the press, because closing moves the page, and the press would miss its goal.
 */
export function useCloseOutside(
  open: boolean,
  isInside: (part: HTMLElement) => boolean,
  close: (byKey: boolean) => void
) {
  const latest = useRef({ isInside, close });
  useLayoutEffect(() => {
    latest.current = { isInside, close };
  });

  useEffect(() => {
    if (!open) return;
    const press = (event: MouseEvent) => {
      // What was pressed can be gone by now, so this asks where it stood when it was pressed.
      const stood = event.composedPath().filter((part) => part instanceof HTMLElement);
      if (stood.some((part) => part.matches(BESIDE) || latest.current.isInside(part))) return;
      latest.current.close(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') latest.current.close(true);
    };
    document.addEventListener('click', press);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', press);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
}
