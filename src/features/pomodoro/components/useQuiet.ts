import { useEffect, useState } from 'react';

/** So long nobody touches anything before the buttons go. */
const QUIET_AFTER = 4000;
/** So long the first press only brings them back. Else it would land on a button nobody saw. */
const BACK_FOR = 350;

/** `away`: only the picture, the task and the time are left. `back`: the rest comes again, but takes no press yet. */
export type Quiet = 'here' | 'away' | 'back';

/** Whoever has a menu or a question open, or writes, is not looking at the picture. */
const isBusy = () =>
  Boolean(document.querySelector('.menu, .add-times, dialog[open], [role=dialog]')) ||
  Boolean(document.activeElement?.matches('input, textarea, select'));

/**
 * While the clock runs, everything that can be pressed goes away after a moment, and comes back with the first
 * move of the mouse, touch or key. It only cannot be seen: somebody who hears the page still finds all of it.
 */
export function useQuiet(isRunning: boolean): Quiet {
  const [quiet, setQuiet] = useState<Quiet>('here');

  useEffect(() => {
    if (!isRunning) return;
    let timer = 0;
    let isAway = false;
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (isBusy()) return wait();
        isAway = true;
        setQuiet('away');
      }, QUIET_AFTER);
    };
    const wake = () => {
      isAway = false;
      setQuiet((was) => (was === 'away' ? 'back' : was));
      wait();
    };
    // The button the keyboard is on cannot be seen either. So its first press only shows it again.
    let isSwallowed = false;
    const pressed = (event: KeyboardEvent) => {
      const isPress = event.key === 'Enter' || event.key === ' ';
      if (event.type === 'keydown') isSwallowed = isAway && isPress && Boolean(document.activeElement?.matches('button'));
      // One browser presses a button only when the key goes up.
      if (isSwallowed && isPress) event.preventDefault();
      if (event.type === 'keydown') wake();
    };
    // A browser also says "moved" when only the page below the mouse has changed.
    let place = '';
    const moved = ({ clientX, clientY }: PointerEvent) => {
      const now = `${clientX} ${clientY}`;
      if (place && now !== place) wake();
      place = now;
    };
    const signs = ['pointerdown', 'wheel', 'focusin'] as const;
    const keys = ['keydown', 'keyup'] as const;
    wait();
    document.addEventListener('pointermove', moved);
    for (const sign of signs) document.addEventListener(sign, wake, { passive: true });
    // Before the page itself hears the key.
    for (const key of keys) document.addEventListener(key, pressed, { capture: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointermove', moved);
      for (const sign of signs) document.removeEventListener(sign, wake);
      for (const key of keys) document.removeEventListener(key, pressed, { capture: true });
      setQuiet('here');
    };
  }, [isRunning]);

  useEffect(() => {
    if (quiet !== 'back') return;
    const timer = window.setTimeout(() => setQuiet('here'), BACK_FOR);
    return () => window.clearTimeout(timer);
  }, [quiet]);

  return quiet;
}
