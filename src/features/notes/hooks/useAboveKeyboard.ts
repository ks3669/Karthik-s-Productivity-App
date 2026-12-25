import { useEffect, useRef } from 'react';

/**
 * The keyboard of a phone lies over the page, the page does not get smaller for it. This says in
 * `--keyboard` how much it covers, so the tools can stand right above it and the text ends above them.
 * `onMoved` can then bring the cursor back into sight.
 */
export function useAboveKeyboard(isOn: boolean, onMoved: () => void) {
  const moved = useRef(onMoved);
  moved.current = onMoved;

  useEffect(() => {
    const seen = window.visualViewport;
    const page = document.querySelector('.ws-stage');
    if (!isOn || !seen || !page) return;
    const { style } = document.documentElement;
    let covered = 0;
    const measure = () => {
      // Somebody looks closer with two fingers. That is no keyboard.
      if (seen.scale > 1.01) return;
      const now = Math.max(0, Math.round(page.getBoundingClientRect().bottom - seen.offsetTop - seen.height));
      if (now === covered) return;
      covered = now;
      style.setProperty('--keyboard', `${now}px`);
      moved.current();
    };
    measure();
    seen.addEventListener('resize', measure);
    seen.addEventListener('scroll', measure);
    return () => {
      seen.removeEventListener('resize', measure);
      seen.removeEventListener('scroll', measure);
      style.removeProperty('--keyboard');
    };
  }, [isOn]);
}
