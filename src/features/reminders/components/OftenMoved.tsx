import { useState } from 'react';
import { Notice } from '../../../core/ui/Notice';
import { getAvoidanceState, suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';

interface OftenMovedProps {
  reminder: ReminderItem;
  onAddStep: (id: string, step: string) => void;
  onLetGo: (id: string) => void;
  onFocusTask?: (taskTitle: string) => void;
}

/** A reminder that was moved three times or more: offers a first step that is small enough to start. */
export function OftenMoved({ reminder, onAddStep, onLetGo, onFocusTask }: OftenMovedProps) {
  const [avoidanceOpen, setAvoidanceOpen] = useState(false);
  const [tinyStepDraft, setTinyStepDraft] = useState('');
  const [dismissedAvoidCount, setDismissedAvoidCount] = useState<number | null>(null);
  const avoidance = getAvoidanceState(reminder);
  const starterStep = suggestStarterStep(reminder);

  /** The tiny-step question is answered: it stays away until the reminder is moved once more. */
  const closeAvoidance = () => {
    setTinyStepDraft('');
    setAvoidanceOpen(false);
    setDismissedAvoidCount(avoidance.postponeCount);
  };

  if (!avoidance.avoided || dismissedAvoidCount === avoidance.postponeCount) return null;
  return (
    <div className="rem-under">
      <Notice
        role="region"
        label="Avoidance Radar"
        onClose={closeAvoidance}
        closeLabel="Dismiss avoidance prompt"
        actions={
          <>
            <button type="button" className="btn" onClick={() => setAvoidanceOpen((v) => !v)}>
              Tiny 2-min step
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => onLetGo(reminder.id)}>
              Let go
            </button>
          </>
        }
      >
        {avoidance.message}
      </Notice>

      {avoidanceOpen && (
        <form
          className="avoidance-step-form"
          onSubmit={(e) => {
            e.preventDefault();
            const step = tinyStepDraft.trim();
            if (!step) return;
            onAddStep(reminder.id, step);
            closeAvoidance();
          }}
        >
          <input
            type="text"
            maxLength={120}
            value={tinyStepDraft}
            onChange={(e) => setTinyStepDraft(e.target.value)}
            placeholder="Smallest 2-min first step (e.g. open the folder)"
            aria-label="Tiny 2-minute first step"
            className="field"
          />
          <button type="submit" className="btn">
            Add step
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onAddStep(reminder.id, starterStep);
              closeAvoidance();
            }}
          >
            Use: {starterStep}
          </button>
          {onFocusTask && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                const step = tinyStepDraft.trim();
                if (step) {
                  onAddStep(reminder.id, step);
                  onFocusTask(`${reminder.title}: ${step}`);
                } else {
                  onFocusTask(reminder.title);
                }
                closeAvoidance();
              }}
            >
              Start focus
            </button>
          )}
        </form>
      )}
    </div>
  );
}
