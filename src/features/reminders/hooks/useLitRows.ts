import { useCallback, useEffect, useRef, useState } from 'react';

/** As long as the light of a found row takes to come and go. */
const LIT_MS = 2900;

const NONE: ReadonlySet<string> = new Set();

/**
 * Lights up rows that stand somewhere else now, so that the eye finds them again. `unfolded` are all
 * that were lit or looked for since the page was opened: they are never folded away. `revealed` are only those
 * that somebody asked for or put down by hand. For them a folded group opens. One that was just added must not
 * open a long list, so there the quiet line offers the way to it.
 */
export function useLitRows() {
  const [lit, setLit] = useState(NONE);
  const [unfolded, setUnfolded] = useState(NONE);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const [revealed, setRevealed] = useState(NONE);
  const keep = useCallback((ids: string[]) => setUnfolded((before) => new Set([...before, ...ids])), []);
  const unfold = useCallback(
    (ids: string[]) => {
      keep(ids);
      setRevealed((before) => new Set([...before, ...ids]));
    },
    [keep]
  );
  const light = useCallback(
    (ids: string[]) => {
      window.clearTimeout(timer.current);
      setLit(new Set(ids));
      keep(ids);
      timer.current = window.setTimeout(() => setLit(NONE), LIT_MS);
    },
    [keep]
  );

  return { lit, light, unfolded, revealed, unfold };
}
