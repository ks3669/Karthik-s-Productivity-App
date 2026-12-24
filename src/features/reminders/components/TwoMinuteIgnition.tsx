import { useEffect, useRef, useState } from 'react';
import { Said } from '../../../core/ui/Said';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import './moments.css';

const IGNITION_SECONDS = 120;

interface TwoMinuteIgnitionProps {
  reminder: ReminderItem;
  onComplete: (id: string) => void;
  onKeepGoing?: (taskTitle: string) => void;
  onClose: () => void;
  /**
   * Set when the timer is one step of a quick sprint. "Done" then leaves the timer to whoever
   * runs the sprint, which shows the next task, and "Skip" moves on without ticking this one.
   */
  sprint?: { position: number; total: number; onSkip: () => void };
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Anti-freeze "2-Minute Ignition" overlay.
 * Hides every other task and runs a calm wall-clock 2:00 timer so starting feels effortless.
 */
export function TwoMinuteIgnition({
  reminder,
  onComplete,
  onKeepGoing,
  onClose,
  sprint
}: TwoMinuteIgnitionProps) {
  const [remaining, setRemaining] = useState(IGNITION_SECONDS);
  const [running, setRunning] = useState(true);

  const firstOpenSub = reminder.subReminders.find((s) => !s.completed);
  const starterLabel = firstOpenSub ? firstOpenSub.title : suggestStarterStep(reminder);
  const finished = remaining <= 0;

  // As one step of a sprint the timer takes the keyboard when it comes up. The button that was
  // just pressed belonged to the task before and is gone, and a screen reader hears the new task.
  const dialogRef = useRef<HTMLDivElement>(null);
  const inSprint = Boolean(sprint);
  useEffect(() => {
    if (inSprint) dialogRef.current?.focus();
  }, [inSprint]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!running || finished) return;
    const endAt = Date.now() + remaining * 1000;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) setRunning(false);
    }, 250);
    return () => window.clearInterval(id);
  }, [running, finished]);

  return (
    <div
      ref={dialogRef}
      tabIndex={sprint ? -1 : undefined}
      className={sprint ? 'dialog-backdrop sprint-step' : 'dialog-backdrop'}
      role="dialog"
      aria-modal="true"
      aria-label={
        sprint
          ? `Quick sprint, task ${sprint.position} of ${sprint.total}: ${reminder.title}`
          : `2-Minute Ignition for ${reminder.title}`
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog rem-modal-card ignition-card">
        <div className="section-label">
          {sprint ? `Quick sprint · ${sprint.position} of ${sprint.total}` : '2-Minute Ignition'}
        </div>
        <h2 className="dialog-title">{reminder.title}</h2>
        <p className="dialog-text">First tiny step: {starterLabel}</p>

        <div className="ignition-clock" aria-live="off">
          {formatClock(remaining)}
        </div>
        <p className="dialog-text" role="status">
          {finished
            ? 'You started. Keep going or call it a win?'
            : running
              ? 'Just 2 minutes. Everything else can wait.'
              : 'Paused'}
        </p>

        <div className="ignition-actions">
          {!finished && (
            <button type="button" className="btn btn-lg" onClick={() => setRunning((r) => !r)}>
              {running ? 'Pause' : 'Resume'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-lg btn-primary"
            onClick={() => {
              onComplete(reminder.id);
              if (!sprint) onClose();
            }}
          >
            Done
          </button>
          {sprint && (
            <button type="button" className="btn btn-lg" onClick={sprint.onSkip}>
              Skip
            </button>
          )}
          <span className="ignition-break" />
          {onKeepGoing && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                onKeepGoing(reminder.title);
                onClose();
              }}
            >
              Keep going (25m)
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {sprint ? 'Stop sprint' : 'Park it'}
          </button>
        </div>
      </div>
      <Said />
    </div>
  );
}
