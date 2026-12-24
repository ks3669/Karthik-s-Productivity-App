import { useEffect, useState } from 'react';

const MINUTE = 60_000;
const BEAT = 10_000;
const minuteOf = (date: Date) => Math.floor(date.getTime() / MINUTE);

/**
 * The time, new with every full minute, as `useNow` gives it. The timers of a page stand still while the
 * computer sleeps. So the clock is read every ten seconds, and when somebody comes back to the window:
 * Home does not show the evening before for a minute in the morning.
 */
export function useHomeNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer = 0;
    const wait = () => {
      timer = window.setTimeout(look, Math.min(BEAT, MINUTE - (Date.now() % MINUTE)));
    };
    const look = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      setNow((was) => (minuteOf(was) === minuteOf(new Date()) ? was : new Date()));
      wait();
    };
    wait();
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    };
  }, []);

  return now;
}
