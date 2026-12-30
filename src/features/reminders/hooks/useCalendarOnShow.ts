import { useEffect, useState } from 'react';
import { plannedJustNow } from '../../../core/bridge/plannedDay';
import { WEEKS_KEY } from '../../../core/storage/keys';
import { parseIsoDate, toIsoDate } from '../../../domain/reminders/schedule';
import { ANY_DAY, daysOnShow, offsetOf, type CalendarView } from '../components/calendarModel';

const readView = (): CalendarView => {
  try {
    return window.localStorage.getItem(WEEKS_KEY) === '1' ? 'week' : 'month';
  } catch {
    return 'month';
  }
};
/** This device remembers it, because it says something about its window and nothing about anybody. */
const keepView = (view: CalendarView) => {
  try {
    if (view === 'week') window.localStorage.setItem(WEEKS_KEY, '1');
    else window.localStorage.removeItem(WEEKS_KEY);
  } catch {
    // Then it only lasts until the page is left.
  }
};

export type CalendarOnShow = ReturnType<typeof useCalendarOnShow>;
/** So long what somebody has asked for has a light. */
const FOUND_MS = 3000;

/** What the calendar shows: weeks or months, how far away from today, and the day somebody has pressed. */
export function useCalendarOnShow(now: Date) {
  const [view, setView] = useState(readView);
  /** 0 is the week or the month of today. Each of the two stays where it was left. */
  const [offsets, setOffsets] = useState(() => {
    const planned = plannedJustNow();
    const away = (of: CalendarView) => (planned ? offsetOf(of, parseIsoDate(planned.day), now) : 0);
    return { week: away('week'), month: away('month') };
  });
  /** A day as YYYY-MM-DD, `ANY_DAY`, or null as long as nobody has pressed one. */
  const [chosen, setChosen] = useState<string | null>(null);
  const offset = offsets[view];
  /** The reminder that was asked for a moment ago, on its day. */
  const [found, setFound] = useState<{ id: string; day: string } | null>(null);
  useEffect(() => {
    if (!found) return;
    const timer = window.setTimeout(() => setFound(null), FOUND_MS);
    return () => window.clearTimeout(timer);
  }, [found]);

  const turnTo = (next: number) => {
    setOffsets((all) => ({ ...all, [view]: next }));
    // A day that is away now is closed for good, and does not come back with its week.
    if (chosen === null || chosen === ANY_DAY) return;
    if (!daysOnShow(view, next, now).some((date) => toIsoDate(date) === chosen)) setChosen(null);
  };
  /** Turns to a day and opens it. */
  const goTo = (day: string) => {
    setOffsets((all) => ({ ...all, [view]: offsetOf(view, parseIsoDate(day), now) }));
    setChosen(day);
  };
  return {
    view,
    show: (next: CalendarView) => {
      if (next === view) return;
      keepView(next);
      setView(next);
      setChosen(null);
    },
    offset,
    turnTo,
    turn: (way: number) => turnTo(offset + way),
    chosen,
    choose: setChosen,
    goTo,
    found,
    /** Turns to one reminder on its day, and lights it. */
    find: (id: string, day: string) => {
      goTo(day);
      setFound({ id, day });
    }
  };
}
