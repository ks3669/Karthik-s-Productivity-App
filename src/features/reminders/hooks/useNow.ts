import { useEffect, useState } from 'react';

const MINUTE = 60_000;

/**
 * The time, new with every full minute and when somebody comes back to the page. So a reminder turns
 * late when its time has passed, and tomorrow becomes today, without loading the page again.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer = 0;
    const look = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      setNow(new Date());
      timer = window.setTimeout(look, MINUTE - (Date.now() % MINUTE));
    };
    timer = window.setTimeout(look, MINUTE - (Date.now() % MINUTE));
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  return now;
}
