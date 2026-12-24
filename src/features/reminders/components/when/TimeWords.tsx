import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Ai } from '../../../../core/ui/Ai';
import { QUICK_TIMES, isOver, placeOf, repeats, withTime } from '../../../../domain/reminders/choosing';
import { clockTime } from '../../../../domain/reminders/inWords';
import { parseTimeMinutes } from '../../../../domain/reminders/overdue';
import { readTime } from '../../../../domain/reminders/readTime';
import { toIsoDate } from '../../../../domain/reminders/schedule';
import type { ReminderSchedule } from '../../../../domain/reminders/types';

interface TimeWordsProps {
  value: ReminderSchedule | null;
  now: Date;
  onChange: (next: ReminderSchedule) => void;
  /** A quick time with nothing else near it on that day, when that is worth saying. */
  free?: string | null;
}

const inWords = (time: string, short = false) => clockTime(parseTimeMinutes(time) ?? 0, { short });

/** "Any time, 9 AM, 1 PM, 6 PM, 9 PM", and a field for every other time. */
export function TimeWords({ value, now, onChange, free }: TimeWordsProps) {
  const time = parseTimeMinutes(value?.time) === null ? null : value!.time;
  const choose = (next: string | null) => onChange(withTime(value, next, now));
  // On today a time that is over could only mean another day. That day comes first then.
  const isToday = !repeats(value) && placeOf(value, now).day === toIsoDate(now);
  const [isUnclear, setUnclear] = useState(false);
  const hint = useId();
  const words = useRef<HTMLDivElement>(null);

  return (
    <section role="group" aria-label="Time">
      <div className="when-asks">
        <h3>Time</h3>
        {free && (
          <button
            type="button"
            className="word when-tip ai-near"
            title={`Choose ${inWords(free, true)}`}
            onClick={() => {
              flushSync(() => choose(free));
              // These words are gone now. The keyboard goes on with the time they were about.
              words.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
            }}
          >
            <Ai>nothing else at {inWords(free, true)}</Ai>
          </button>
        )}
      </div>
      <div ref={words} className="words">
        <button type="button" className="word" aria-pressed={time === null} onClick={() => choose(null)}>
          Any time
        </button>
        {QUICK_TIMES.map((quick) => (
          <button
            key={quick}
            type="button"
            className="word"
            aria-pressed={quick === time}
            disabled={isToday && quick !== time && isOver(quick, now)}
            // Pressed again it is taken off.
            onClick={() => choose(quick === time ? null : quick)}
          >
            {inWords(quick, true)}
          </button>
        ))}
        <OwnTime
          time={time !== null && !QUICK_TIMES.includes(time) ? time : null}
          onChoose={choose}
          hint={isUnclear ? hint : undefined}
          onUnclear={setUnclear}
        />
      </div>
      <p id={hint} role="status" className="when-hint">
        {isUnclear && 'Like 3:30 pm or 15:30'}
      </p>
    </section>
  );
}

interface OwnTimeProps {
  time: string | null;
  onChoose: (time: string | null) => void;
  /** The hint how a time can be written, while what stands here is none. */
  hint?: string;
  onUnclear: (isUnclear: boolean) => void;
}

/** Reads what somebody types, "3", "3:30 pm", "15:30" or "noon", with Enter or when they go on. */
function OwnTime({ time, onChoose, hint, onUnclear }: OwnTimeProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const saved = time === null ? '' : inWords(time);

  const forget = () => {
    setTyped(null);
    onUnclear(false);
  };
  /** False when it is no time. An emptied field takes the time off. */
  const take = (): boolean => {
    const words = typed?.trim() ?? saved;
    const next = readTime(words);
    if (words && !next) return false;
    forget();
    if (words !== saved && next !== time) onChoose(next);
    return true;
  };

  return (
    <input
      type="text"
      className={`when-own${time !== null && typed !== '' ? ' is-set' : ''}`}
      value={typed ?? saved}
      placeholder="Other, like 3:30 pm"
      aria-label="Another time"
      aria-invalid={hint ? true : undefined}
      aria-describedby={hint}
      autoComplete="off"
      enterKeyHint="done"
      maxLength={12}
      onFocus={(event) => event.target.select()}
      onChange={(event) => {
        setTyped(event.target.value);
        onUnclear(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          // In the line to add a reminder it would add it.
          event.preventDefault();
          onUnclear(!take());
        }
        if (event.key === 'Escape' && typed !== null && typed !== saved) {
          // First what was typed goes back. Only the next Escape closes everything.
          event.stopPropagation();
          forget();
        }
      }}
      onBlur={() => {
        if (!take()) forget();
      }}
    />
  );
}
