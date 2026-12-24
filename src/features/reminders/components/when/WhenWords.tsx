import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarDays } from 'lucide-react';
import { Ai } from '../../../../core/ui/Ai';
import { daysToOffer, placeOf, quickDays, withDay } from '../../../../domain/reminders/choosing';
import type { LightDay } from '../../../../domain/reminders/hints';
import { dayName, dayTitle } from '../../../../domain/reminders/inWords';
import { hasActiveSchedule } from '../../../../domain/reminders/schedule';
import type { ReminderSchedule } from '../../../../domain/reminders/types';
import { homeOf } from './opened';

interface WhenWordsProps {
  value: ReminderSchedule | null;
  now: Date;
  /** One press is the whole answer. Null takes the day away, and the time and the rhythm with it. */
  onChoose: (next: ReminderSchedule | null) => void;
  /** Opens the calendar. Left out once it is there: then all days stay, and the chosen one is lit. */
  onPickDate?: () => void;
  /** The near day with less on it than usual. That is said right behind its word. */
  light?: LightDay | null;
  /** There is a day now, so what was said about one steps back. */
  isTold?: boolean;
  /** What else stands at the end of the line. */
  children?: ReactNode;
}

/** The days that can be said in one word, in one line: "Today, Tomorrow, Saturday, Monday, Any day". */
export function WhenWords({ value, now, onChoose, onPickDate, light, isTold, children }: WhenWordsProps) {
  const line = useRef<HTMLDivElement>(null);
  const hint = useId();
  const isAlone = Boolean(onPickDate);
  const hasOne = hasActiveSchedule(value);
  const itsDay = placeOf(value, now).day;
  // Decided when it opens, or the words would jump under the finger that has just pressed one.
  const [offered] = useState(() => ({ days: daysToOffer(value, now), canClear: hasOne }));
  const { days, canClear } = isAlone ? offered : { days: quickDays(now), canClear: true };
  // The light day can be one that is not among them. Then it gets a word as well.
  const named = light && !days.includes(light.day) ? [...days, light.day].sort() : days;

  useLayoutEffect(() => {
    if (!isAlone || !line.current) return;
    beginUnderPress(line.current);
    // Who came with the keyboard goes on right here, and not through all the other signs of the row.
    if (document.activeElement?.matches('button:focus-visible')) {
      line.current.querySelector('button')?.focus({ preventScroll: true });
    }
  }, [isAlone]);

  return (
    <div ref={line} className={`words when-words${isAlone ? ' is-alone' : ''}`}>
      {named.map((day) => {
        const name = dayName(day, now);
        const date = dayTitle(day, now);
        const said = day === light?.day ? light : null;
        return (
          <button
            key={day}
            type="button"
            className={`word${said ? ' ai-near' : ''}`}
            // Which Monday it is may be worth a look. What "Today" means is clear.
            title={[date.startsWith(name) && date, said?.why].filter(Boolean).join('. ') || undefined}
            // Its name is the day. What was found out about it comes after that.
            aria-label={said ? name : undefined}
            aria-describedby={said ? hint : undefined}
            aria-pressed={isAlone ? undefined : day === itsDay}
            onClick={() => onChoose(withDay(value, day, now))}
          >
            {name}{' '}
            {said && (
              <span id={hint} className={`when-room${isTold ? ' is-told' : ''}`}>
                <Ai>{said.words}</Ai>
              </span>
            )}
          </button>
        );
      })}
      {canClear && (
        <button
          type="button"
          className="word"
          aria-pressed={isAlone ? undefined : !hasOne}
          onClick={() => onChoose(null)}
        >
          Any day
        </button>
      )}
      {onPickDate && (
        <button type="button" className="word when-pick" onClick={onPickDate}>
          <CalendarDays size={14} aria-hidden="true" />
          Choose a date
        </button>
      )}
      {children}
    </div>
  );
}

/**
 * The days begin right below what was pressed, so the hand stays where it is: the time of a row or one
 * of its signs. Measured here is where that is, where the words of the line begin, and how much room
 * the days need. The styles never let them begin before that line, or so far on that they do not fit.
 */
function beginUnderPress(days: HTMLElement) {
  const home = homeOf(days);
  const info = home.querySelector('.row-info');
  // Safari gives a button no focus when it is clicked. Then it is the time, which this is about.
  const pressed = info?.contains(document.activeElement) ? document.activeElement : info?.querySelector('.row-when');
  const line = home.querySelector('.row-words, input:not([type="checkbox"])');
  const box = days.parentElement!;
  const start = box.getBoundingClientRect().left + (parseFloat(getComputedStyle(box).paddingLeft) || 0);
  const from = line ? line.getBoundingClientRect().left - start : 0;
  const at = pressed ? pressed.getBoundingClientRect().left - start : from;
  const gap = parseFloat(getComputedStyle(days).columnGap) || 0;
  const wide = [...days.children].reduce((sum, day) => sum + day.getBoundingClientRect().width + gap, 1 - gap);
  for (const [name, value] of Object.entries({ from, at, wide })) days.style.setProperty(`--${name}`, `${value}px`);
}
