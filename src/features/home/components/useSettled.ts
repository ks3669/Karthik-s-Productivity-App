import { useCallback, useLayoutEffect, useRef } from 'react';

/** A press this soon after something else came up was meant for what was there before. */
const SETTLE_MS = 350;

/**
 * Whether a press is meant for what is on the screen now. The page to start with changes right under the finger, so
 * the second press of a double tap would else finish the next one as well.
 */
export function useSettled(view: string): () => boolean {
  const changedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    changedAt.current = Date.now();
  }, [view]);
  return useCallback(() => {
    if (changedAt.current === null) return true;
    const since = Date.now() - changedAt.current;
    // A device clock that was set back must not leave the buttons dead.
    return since >= SETTLE_MS || since < 0;
  }, []);
}
