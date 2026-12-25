import { useEffect, useRef } from 'react';
import { getActiveUserScopeId } from '../storage/scope';
import { safely } from './record';

/** So long something has to be there before somebody can have read it. */
const SEEN_MS = 1000;

/**
 * Runs `write` once something has been in front of them for a moment. `key` says what it is, and is empty
 * while there is nothing. What comes up in a tab that nobody looks at is not seen until they come back.
 */
export function useSeen(key: string | null | undefined, write: () => void): void {
  const latest = useRef(write);
  latest.current = write;
  useEffect(() => {
    // Guests have no diary.
    if (!key || !getActiveUserScopeId()) return;
    let timer = 0;
    const wait = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === 'hidden') return;
      timer = window.setTimeout(() => {
        stop();
        safely(latest.current)();
      }, SEEN_MS);
    };
    const stop = () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', wait);
    };
    document.addEventListener('visibilitychange', wait);
    wait();
    return stop;
  }, [key]);
}
