import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Unfold } from '../../../core/ui/Unfold';
import { theWord } from '../../../core/ui/useSay';
import { placeOf } from '../../../domain/reminders/choosing';
import { asksForDay, freeTime, lightDay } from '../../../domain/reminders/hints';
import { createEmptySchedule, hasActiveSchedule, toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { useNarrow } from '../../../core/ui/useNarrow';
import { DayGrid } from '../../../core/ui/when/DayGrid';
import { useNow } from '../hooks/useNow';
import { bringIntoSight } from './when/opened';
import { RepeatWords } from './when/RepeatWords';
import { TimeWords } from './when/TimeWords';
import { WhenWords } from './when/WhenWords';
import './when.css';

interface SchedulePickerProps {
  value: ReminderSchedule | null;
  onChange: (next: ReminderSchedule) => void;
  onClear: () => void;
  onClose: () => void;
  /** All reminders. From them comes how much is on a day already, and what is worth a hint. */
  reminders?: readonly ReminderItem[];
  /** The one this is about, when it exists already. */
  reminderId?: string;
  /**
   * With the words first, one press is the whole answer and closes it again. The calendar with the
   * time and the rhythm comes with "Choose a date" and stays open. In the line to add a reminder the
   * calendar is there at once, because a day in words can simply be typed there.
   */
  opensWith?: 'words' | 'calendar';
}

/**
 * When: a day, a time and how often. Everything is optional, and every press counts at once. It opens
 * inside the line it belongs to, and the words of that line say back what was chosen.
 */
export function SchedulePicker(props: SchedulePickerProps) {
  const now = useNow();
  // What was said about the last one lies at the lower edge, and so do the times on a phone.
  useEffect(() => theWord.clear(), []);
  // Left open over night it begins anew, or the word for today would be yesterday's.
  return <Picker key={toIsoDate(now)} now={now} {...props} />;
}

function Picker({
  now,
  value,
  onChange,
  onClear,
  onClose,
  reminders,
  reminderId,
  opensWith = 'words'
}: SchedulePickerProps & { now: Date }) {
  const isNarrow = useNarrow();
  const [wantsCalendar, setWantsCalendar] = useState(false);
  const wayOut = useRef<HTMLButtonElement>(null);
  const hasWords = opensWith === 'words';
  // Hints are for what has no day, or is late, when this opens. What is said about a day stays where it
  // is until this closes, or the words would jump. In the line to add one there are no such words.
  const [opened] = useState(() => ({
    asks: !hasWords || asksForDay(reminders, reminderId, now),
    light: hasWords ? lightDay(reminders, reminderId, now) : null
  }));
  // One hint at a time: first which day, and once there is one, which time of it.
  const { day, late } = placeOf(value, now);
  const hasDay = day !== null && !late;
  const free = opened.asks && hasDay ? freeTime(reminders, value, now, reminderId) : null;

  const save = (next: ReminderSchedule | null) => {
    if (!next) return onClear();
    // "Weekly" for one that is weekly, or "Any time" where nothing is chosen yet, changes nothing.
    const isEmpty = !hasActiveSchedule(next) && !hasActiveSchedule(value);
    if (!isEmpty && JSON.stringify(next) !== JSON.stringify(value)) onChange(next);
  };
  const answer = (next: ReminderSchedule | null) => {
    // The page has to know it before this closes, because closing is when it says what has changed.
    flushSync(() => save(next));
    onClose();
  };
  // On a phone the calendar can be longer than the window. There the way out stands on top, as a word.
  const isDoneOnTop = hasWords && isNarrow;
  const done = (
    <button
      ref={wayOut}
      type="button"
      className={`btn when-done ${isDoneOnTop ? 'plain is-strong' : 'btn-primary'}`}
      onClick={onClose}
    >
      Done
    </button>
  );
  const calendar = (
    <Calendar>
      <DayGrid value={value} now={now} reminders={reminders} reminderId={reminderId} onChange={save} />
      <div className="when-side">
        <TimeWords value={value} now={now} onChange={save} free={free} />
        <RepeatWords value={value} now={now} onChange={save} />
        {!isDoneOnTop && (
          <div className="when-end">
            {done}
            {!hasWords && hasActiveSchedule(value) && (
              <button
                type="button"
                className="btn plain"
                onClick={() => {
                  // It counts instead of a day in the typed words, so it is a choice as well.
                  onChange(createEmptySchedule());
                  // There is nothing left to take off, so this button goes. The keyboard stays here.
                  wayOut.current?.focus({ preventScroll: true });
                }}
              >
                Any day
              </button>
            )}
          </div>
        )}
      </div>
    </Calendar>
  );

  return (
    <div className="sched" role="group" aria-label="Schedule reminder">
      {hasWords ? (
        <>
          <WhenWords
            value={value}
            now={now}
            onChoose={wantsCalendar ? save : answer}
            onPickDate={wantsCalendar ? undefined : () => setWantsCalendar(true)}
            light={opened.light}
          >
            {wantsCalendar && isDoneOnTop && done}
          </WhenWords>
          <Unfold open={wantsCalendar}>{calendar}</Unfold>
        </>
      ) : (
        calendar
      )}
    </div>
  );
}

/** The days on one side, the time and how often on the other. On a phone they stand below each other. */
function Calendar({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const calendar = box.current!;
    const callOff = bringIntoSight(calendar);
    // "Choose a date" is gone now, and with it the place of the keyboard. In the line to add a
    // reminder the button that opened this is still there. Then only a keyboard comes along.
    const from = document.activeElement;
    if (from === document.body || from?.matches('button:focus-visible')) {
      calendar.querySelector<HTMLElement>('[data-date][tabindex="0"]')?.focus({ preventScroll: true });
    }
    return callOff;
  }, []);

  return (
    <div ref={box} className="when-parts">
      {children}
    </div>
  );
}
