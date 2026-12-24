import { useEffect, useLayoutEffect, useState, type MouseEvent } from 'react';
import { Unfold } from '../../../core/ui/Unfold';
import { daysToOffer } from '../../../domain/reminders/choosing';
import { dayName } from '../../../domain/reminders/inWords';
import type { ReminderItem } from '../../../domain/reminders/types';

/** A little longer than it takes to unfold. */
const UNFOLDED_MS = 340;

/** A press with the mouse leaves the cursor in the text. */
export const keepCursor = (event: MouseEvent) => event.preventDefault();

interface ChoicesProps {
  reminder?: ReminderItem;
  isWriting: boolean;
  onDay: (day: string) => void;
  onRemove: () => void;
}

function Choices({ reminder, isWriting, onDay, onRemove }: ChoicesProps) {
  // What is offered stays the same until this closes, or the words would change places after a press.
  const [now] = useState(() => new Date());
  const [days] = useState(() => daysToOffer(reminder?.schedule, now).slice(0, 3));
  const [chosen, setChosen] = useState<string>();
  // While somebody writes, the Tab key belongs to the text.
  const tabIndex = isWriting ? -1 : undefined;

  return (
    <div className="words" role="group" aria-label="When" onMouseDown={keepCursor}>
      {days.map((day) => (
        <button
          key={day}
          type="button"
          className="word"
          aria-pressed={day === chosen}
          tabIndex={tabIndex}
          onClick={() => {
            setChosen(day);
            onDay(day);
          }}
        >
          {dayName(day, now)}
        </button>
      ))}
      <button type="button" className="word" tabIndex={tabIndex} onClick={onRemove}>
        Remove
      </button>
    </div>
  );
}

interface AskWhenProps extends ChoicesProps {
  isOpen: boolean;
  /** The place below the line that this stands in. */
  place: HTMLElement;
}

/** Asks below a line when its reminder should come. Nobody has to answer: the reminder is there already. */
export function AskWhen({ isOpen, place, ...choices }: AskWhenProps) {
  const [isDrawn, setDrawn] = useState(false);
  const open = isOpen && isDrawn && Boolean(choices.reminder);

  // Drawn closed first, or it would be open all at once and what is below would jump.
  useLayoutEffect(() => {
    void place.offsetHeight;
    setDrawn(true);
  }, [place]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      place.scrollIntoView?.({ block: 'nearest', behavior: isStill ? 'auto' : 'smooth' });
    }, UNFOLDED_MS);
    return () => window.clearTimeout(timer);
  }, [open, place]);

  return (
    <Unfold open={open}>
      <Choices {...choices} />
    </Unfold>
  );
}
