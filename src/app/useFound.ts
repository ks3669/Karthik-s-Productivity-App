import { useCallback, useEffect, useState } from 'react';
import { loadFound, whenIdle } from './prefetch';

/**
 * What falls open below the line on Home. With a mouse it comes as soon as nothing else is to do, so that the line can
 * say how well it finds. A phone gets it when a finger is in the line, and the first letter does not wait for it.
 */
export function useFound() {
  const [Rest, setRest] = useState(() => loadFound.there?.FindRest ?? null);
  const near = useCallback(() => {
    // One that got lost is asked for again with the next letter. The words stay.
    loadFound().then(({ FindRest }) => setRest(() => FindRest), () => {});
  }, []);
  useEffect(() => (window.matchMedia?.('(hover: hover)').matches ? whenIdle(near) : undefined), [near]);
  return { Rest, near };
}
