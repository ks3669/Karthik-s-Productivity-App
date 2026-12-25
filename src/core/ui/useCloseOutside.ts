import { useEffect, useLayoutEffect, useRef } from 'react';
import { theWord } from './useSay';

/** A press here is for something else: the quiet line with its Undo, an alert, a window on top. */
const BESIDE = '.said, .alert-toast-stack, .alert-toast-rest, [role="dialog"]';

interface Closing {
  /** With Escape, so the keyboard is in use. */
  byKey?: boolean;
  /** The press has said something itself. That keeps the last word, with its Undo. */
  isQuiet?: boolean;
}

/**
 * Closes what is open in place when somebody presses anywhere else, or Escape. What was pressed comes
 * first: closing moves the page, and a circle that is drawn anew in the middle of a press loses it.
 */
export function useCloseOutside(
  open: boolean,
  isInside: (part: HTMLElement) => boolean,
  close: (how: Closing) => void
) {
  const latest = useRef({ isInside, close });
  useLayoutEffect(() => {
    latest.current = { isInside, close };
  });

  useEffect(() => {
    if (!open) return;
    const press = (event: MouseEvent) => {
      const pressed = event.composedPath().filter((part) => part instanceof HTMLElement);
      const said = theWord.now();
      window.setTimeout(() => {
        if (pressed.some((part) => part.matches(BESIDE) || latest.current.isInside(part))) return;
        latest.current.close({ isQuiet: theWord.now() !== said });
      });
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') latest.current.close({ byKey: true });
    };
    // It hears a press before anybody else, because a row keeps some of them for itself.
    document.addEventListener('click', press, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', press, true);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
}
