import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { Again } from '../../../../core/ui/Again';
import { WEEKDAY_NAMES } from '../../../../domain/reminders/calendarPages';
import { weekdaysOf, withInterval, withRepeat, withWeekday } from '../../../../domain/reminders/choosing';
import type { CustomRepeatUnit, ReminderSchedule, RepeatFrequency } from '../../../../domain/reminders/types';

interface RepeatWordsProps {
  value: ReminderSchedule | null;
  now: Date;
  onChange: (next: ReminderSchedule) => void;
}

const COMMON: Array<[RepeatFrequency, string]> = [
  ['none', 'Once'],
  ['daily', 'Daily'],
  ['weekly', 'Weekly'],
  ['monthly', 'Monthly']
];
const RARE: Array<[RepeatFrequency, string]> = [
  ['weekdays', 'Weekdays'],
  ['yearly', 'Yearly'],
  ['custom', 'Custom']
];
const UNITS: CustomRepeatUnit[] = ['days', 'weeks', 'months', 'years'];
const MOST = 365;

/** How often it comes. The four that are used most come first, and "More" shows the others. */
export function RepeatWords({ value, now, onChange }: RepeatWordsProps) {
  const repeat = value?.repeat ?? 'none';
  const isRare = RARE.some(([one]) => one === repeat);
  const [wantsMore, setWantsMore] = useState(isRare);
  const words = useRef<HTMLDivElement>(null);
  const offered = wantsMore || isRare ? [...COMMON, ...RARE] : COMMON;

  return (
    <section role="group" aria-label="Repeat">
      <h3>
        Repeat
        <span aria-hidden="true">
          <Again />
        </span>
      </h3>
      <div ref={words} className="words when-often">
        {offered.map(([one, name]) => (
          <button
            key={one}
            type="button"
            className="word"
            aria-pressed={one === repeat}
            onClick={() => onChange(withRepeat(value, one, now))}
          >
            {name}
          </button>
        ))}
        {offered === COMMON && (
          <button
            type="button"
            className="word when-more"
            aria-label="More ways to repeat"
            onClick={() => {
              flushSync(() => setWantsMore(true));
              // This button is gone now. The keyboard goes on with the first of the new ones.
              words.current?.querySelectorAll('button')[COMMON.length]?.focus({ preventScroll: true });
            }}
          >
            More
            <ChevronDown size={13} aria-hidden="true" />
          </button>
        )}
      </div>
      {repeat === 'weekly' && <Weekdays value={value} now={now} onChange={onChange} />}
      {repeat === 'custom' && <Interval value={value} now={now} onChange={onChange} />}
    </section>
  );
}

/** The days of a weekly one, as letters. */
function Weekdays({ value, now, onChange }: RepeatWordsProps) {
  const chosen = weekdaysOf(value);
  return (
    <div className="when-weekdays" role="group" aria-label="Repeat on days">
      {WEEKDAY_NAMES.map((name, weekday) => (
        <button
          key={name}
          type="button"
          className="word"
          aria-label={name}
          aria-pressed={chosen.includes(weekday)}
          onClick={() => onChange(withWeekday(value, weekday, now))}
        >
          {name[0]}
        </button>
      ))}
    </div>
  );
}

/** "Every 3 weeks", with a number that can be typed too. */
function Interval({ value, now, onChange }: RepeatWordsProps) {
  // What is missing counts as "every 1 day" everywhere else, so it is shown like that.
  const every = Math.max(1, value?.customEvery || 1);
  const unit = value?.customUnit || 'days';
  /** What stands in the field while it is no number yet. */
  const [typed, setTyped] = useState<string | null>(null);
  const change = (customEvery: number) => {
    if (customEvery >= 1 && customEvery <= MOST) onChange(withInterval(value, { customEvery }, now));
  };

  return (
    <div className="when-every">
      <span>Every</span>
      <button type="button" className="icon-btn" aria-label="One less" aria-disabled={every <= 1} onClick={() => change(every - 1)}>
        <Minus size={14} aria-hidden="true" />
      </button>
      <input
        type="number"
        min={1}
        max={MOST}
        inputMode="numeric"
        aria-label="Custom repeat interval"
        value={typed ?? every}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setTyped(event.target.value);
          change(parseInt(event.target.value, 10));
        }}
        onBlur={() => setTyped(null)}
        onKeyDown={(event) => {
          // In the line to add a reminder it would add it.
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      <button type="button" className="icon-btn" aria-label="One more" aria-disabled={every >= MOST} onClick={() => change(every + 1)}>
        <Plus size={14} aria-hidden="true" />
      </button>
      <div className="words" role="group" aria-label="Custom repeat unit">
        {UNITS.map((one) => (
          <button
            key={one}
            type="button"
            className="word"
            aria-pressed={one === unit}
            onClick={() => onChange(withInterval(value, { customUnit: one }, now))}
          >
            {every === 1 ? one.slice(0, -1) : one}
          </button>
        ))}
      </div>
    </div>
  );
}
