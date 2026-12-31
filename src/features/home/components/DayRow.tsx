import { useMemo } from 'react';
import { dueOn, planDay } from '../../../domain/reminders/dayPlan';
import { dayTitle } from '../../../domain/reminders/inWords';
import { categoryOf } from '../../../domain/reminders/listGroups';
import { addDays } from '../../../domain/reminders/occurrence';
import { parseIsoDate, SHORT_WEEKDAYS, toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';

const DAYS = 7;
/** So many dots stand below a day at most. They say "some" or "much", nobody counts them. */
const DOTS = 3;

interface DayRowProps {
  reminders: readonly ReminderItem[];
  now: Date;
  /** The day it is for (YYYY-MM-DD), which is lit. */
  day: string;
  onPress: (day: string) => void;
}

/** The first day of the row: today, or a little before a day that is further away, so that one is in it as well. */
function firstOf(day: string, today: string): string {
  const last = toIsoDate(addDays(parseIsoDate(today), DAYS - 1));
  return day <= last ? today : toIsoDate(addDays(parseIsoDate(day), -3));
}

/** Seven days of the calendar, with how full they are. The one it goes to is lit, and a press on another one moves it. */
export function DayRow({ reminders, now, day, onPress }: DayRowProps) {
  const today = toIsoDate(now);
  const first = firstOf(day, today);
  const days = useMemo(() => {
    const start = parseIsoDate(first);
    return Array.from({ length: DAYS }, (_, at) => {
      const date = addDays(start, at);
      const its = toIsoDate(date);
      const plan = its === today ? planDay(reminders, now) : null;
      const due = plan ? [...plan.earlier, ...plan.today] : dueOn(reminders, date);
      return { its, date, kinds: due.map(({ reminder }) => categoryOf(reminder)) };
    });
    // The minute does not matter, only the day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reminders, first, today]);

  return (
    <div className="found-days" role="group" aria-label="Which day">
      {days.map(({ its, date, kinds }) => (
        <button
          key={its}
          type="button"
          className="found-day"
          aria-pressed={its === day}
          aria-label={`${its === today ? 'Today' : dayTitle(its, now)}, ${kinds.length || 'nothing'} planned`}
          onClick={() => onPress(its)}
        >
          <span>{its === today ? 'Today' : SHORT_WEEKDAYS[date.getDay()]}</span>
          <b>{date.getDate()}</b>
          <span className="found-dots">
            {kinds.slice(0, DOTS).map((kind, at) => (
              <i key={at} className="dot" data-kind={kind ?? undefined} />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}
