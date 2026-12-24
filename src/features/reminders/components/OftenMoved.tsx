import { useRef, useState } from 'react';
import { Notice } from '../../../core/ui/Notice';
import { Unfold } from '../../../core/ui/Unfold';
import { getAvoidanceState, suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import './moments.css';

interface OftenMovedProps {
  reminder: ReminderItem;
  /** Something else is open below the row, like the calendar. The offer waits until that is closed. */
  isBusy?: boolean;
  onAddStep: (id: string, step: string) => void;
  onLetGo: (id: string) => void;
  onFocusTask?: (taskTitle: string) => void;
}

/**
 * A reminder that was moved three times or more: one quiet line offers a first step that is small
 * enough to start. It never says how often it was moved. Counting helps nobody to begin.
 */
export function OftenMoved({ reminder, isBusy = false, onAddStep, onLetGo, onFocusTask }: OftenMovedProps) {
  const { id, title } = reminder;
  const [isAsking, setAsking] = useState(false);
  const [step, setStep] = useState('');
  /** An answer keeps the offer away until the reminder is moved once more. */
  const [answeredAt, setAnsweredAt] = useState<number | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const { avoided, postponeCount } = getAvoidanceState(reminder);
  const ready = suggestStarterStep(reminder);

  const answer = (run?: () => void) => () => {
    run?.();
    setStep('');
    setAsking(false);
    setAnsweredAt(postponeCount);
  };
  const ask = () => {
    setAsking(!isAsking);
    // On a phone the keyboard would cover the step that is ready to press.
    if (!isAsking && !window.matchMedia?.('(pointer: coarse)').matches) {
      window.requestAnimationFrame(() => field.current?.focus({ preventScroll: true }));
    }
  };

  if (!avoided) return null;
  return (
    <Unfold open={!isBusy && answeredAt !== postponeCount} className="often-moved">
      <Notice
        bare
        role="region"
        label="Avoidance Radar"
        onClose={answer()}
        closeLabel="Dismiss avoidance prompt"
        actions={
          <>
            <button type="button" className="btn plain is-strong" aria-expanded={isAsking} onClick={ask}>
              Tiny 2-min step
            </button>
            <button type="button" className="btn plain" onClick={() => onLetGo(id)}>
              Let go
            </button>
          </>
        }
      >
        Start smaller?
      </Notice>
      <Unfold open={isAsking}>
        <form
          className="avoidance-step-form"
          onSubmit={(event) => {
            event.preventDefault();
            const own = step.trim();
            if (own) answer(() => onAddStep(id, own))();
          }}
        >
          <input
            ref={field}
            type="text"
            maxLength={120}
            value={step}
            onChange={(event) => setStep(event.target.value)}
            placeholder="Smallest 2-min first step (e.g. open the folder)"
            aria-label="Tiny 2-minute first step"
            className="field"
          />
          <button type="submit" className="btn plain is-strong">
            Add step
          </button>
          <button type="button" className="btn plain" onClick={answer(() => onAddStep(id, ready))}>
            Use: {ready}
          </button>
          {onFocusTask && (
            <button
              type="button"
              className="btn plain"
              onClick={answer(() => {
                const own = step.trim();
                if (own) onAddStep(id, own);
                onFocusTask(own ? `${title}: ${own}` : title);
              })}
            >
              Start focus
            </button>
          )}
        </form>
      </Unfold>
    </Unfold>
  );
}
