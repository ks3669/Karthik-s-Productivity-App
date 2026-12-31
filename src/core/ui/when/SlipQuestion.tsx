import { useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { clockTime, dayTitle, onDay as onThatDay } from '../../../domain/reminders/inWords';
import { parseTimeMinutes } from '../../../domain/reminders/overdue';
import type { ReadReminder } from '../../../domain/reminders/readReminder';
import { readTime } from '../../../domain/reminders/readTime';
import { createEmptySchedule } from '../../../domain/reminders/schedule';
import { withAnswer, type SlippedReminder } from '../../../domain/reminders/slips';
import type { ReminderItem } from '../../../domain/reminders/types';
import { DayGrid } from './DayGrid';
import './question.css';

const inWords = (time: string) => clockTime(parseTimeMinutes(time) ?? 0);

interface SlipQuestionProps {
  slipped: SlippedReminder;
  now: Date;
  /** To show how full each day is. */
  reminders: readonly ReminderItem[];
  /** All of it is known now. */
  onAnswer: (read: ReadReminder) => void;
  /** The words were meant as they are. */
  onKeep: () => void;
  /** Only a day was typed, and this is the one. */
  onDay: (day: string) => void;
  /** The keyboard goes back to the line. */
  onBack: () => void;
}

/**
 * "January has no 38. Which day?" What was right is kept and shown, and only the part that is wrong is asked for: the
 * day in a small calendar, or the time. One press answers it. When both are wrong, the day comes first.
 */
export function SlipQuestion({ slipped, now, reminders, onAnswer, onKeep, onDay, onBack }: SlipQuestionProps) {
  const title = useId();
  const whole = useRef<HTMLDivElement>(null);
  /** The day that was pressed, while the time is still open. */
  const [day, setDay] = useState<string | null>(null);
  const read = day ? { ...slipped.read, date: day } : slipped.read;
  const slip = slipped.slips.find(({ kind }) => kind === (day || slipped.slips[0]?.kind === 'time' ? 'time' : 'date'));

  // The button of the day is gone, so the keyboard goes on to the times.
  useEffect(() => {
    if (day) whole.current?.querySelector<HTMLElement>('[data-first-answer]')?.focus({ preventScroll: true });
  }, [day]);

  if (!slip) return null;
  const takeDay = (pressed: string) => {
    if (!read.title) return onDay(pressed);
    if (slipped.slips.some(({ kind }) => kind === 'time')) return setDay(pressed);
    onAnswer(withAnswer(read, { date: pressed }, now));
  };
  const takeTime = (time: string | null) => onAnswer(withAnswer(read, { time }, now));
  const kept = [read.title, read.date && dayTitle(read.date, now), read.time && inWords(read.time)].filter(Boolean).join(', ');

  return (
    <div
      ref={whole}
      role="group"
      aria-labelledby={title}
      className="found-question"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // The words stay. Only the next Escape takes them out.
        event.stopPropagation();
        onBack();
      }}
    >
      <p id={title} className="found-asks">
        {slip.why}. {slip.kind === 'date' ? 'Which day?' : `What time${read.date ? ` ${onThatDay(read.date, now)}` : ''}?`}
      </p>
      {kept && (
        <p className="found-kept">
          <Check size={15} aria-hidden="true" />
          <span>{kept} is kept</span>
        </p>
      )}
      {slip.kind === 'date' ? (
        <>
          {slip.guesses.length > 0 && (
            <div className="found-answers">
              {slip.guesses.map((guess, at) => (
                <button key={guess} type="button" className="btn" data-first-answer={at === 0 || undefined} onClick={() => takeDay(guess)}>
                  {dayTitle(guess, now)}
                </button>
              ))}
            </div>
          )}
          <DayGrid
            value={{ ...createEmptySchedule(), time: read.time }}
            now={now}
            month={slip.month}
            reminders={reminders}
            isAsking={slip.guesses.length === 0}
            onChange={({ date }) => date && takeDay(date)}
          />
        </>
      ) : (
        <>
          <div className="found-answers">
            {slip.guesses.map((guess, at) => (
              <button key={guess} type="button" className="btn" data-first-answer={at === 0 || undefined} onClick={() => takeTime(guess)}>
                {inWords(guess)}
              </button>
            ))}
            <button type="button" className="btn" data-first-answer={slip.guesses.length === 0 || undefined} onClick={() => takeTime(null)}>
              Any time
            </button>
          </div>
          <OwnTime onTime={takeTime} />
        </>
      )}
      {read.title && (
        <button type="button" className="btn btn-ghost found-keep" onClick={onKeep}>
          Keep it the way I typed it
        </button>
      )}
    </div>
  );
}

/** Every other time, with Enter: "3:45 pm", "15:45" or "noon". */
function OwnTime({ onTime }: { onTime: (time: string) => void }) {
  const [typed, setTyped] = useState('');
  const [isUnclear, setIsUnclear] = useState(false);
  const hint = useId();
  return (
    <>
      <input
        type="text"
        className="field"
        value={typed}
        placeholder="Or type it, like 3:45 PM"
        aria-label="Another time"
        aria-invalid={isUnclear || undefined}
        aria-describedby={isUnclear ? hint : undefined}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={12}
        onChange={(event) => {
          setTyped(event.target.value);
          setIsUnclear(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          const time = readTime(typed);
          if (time) onTime(time);
          else setIsUnclear(true);
        }}
      />
      <p id={hint} role="status" className="found-hint">
        {isUnclear && 'That is not a time either. Like 3:45 PM or 15:45'}
      </p>
    </>
  );
}
