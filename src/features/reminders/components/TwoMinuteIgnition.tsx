import { useEffect, useRef, useState } from 'react';
import { Check, Pause, Play, SkipForward, Timer, X, Zap } from 'lucide-react';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import './focusTools.css';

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
      className={sprint ? 'rem-modal-backdrop sprint-step' : 'rem-modal-backdrop'}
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
      <div className="rem-modal-card ignition-card">
        <div className="ignition-kicker">
          <Zap size={12} aria-hidden="true" />
          <span>{sprint ? `Quick sprint · ${sprint.position} of ${sprint.total}` : '2-Minute Ignition'}</span>
        </div>

        <h2 className="ignition-title">{reminder.title}</h2>
        <p className="ignition-step">
          First tiny step: <strong>{starterLabel}</strong>
        </p>

        <div className="ignition-clock" aria-live="off">
          {formatClock(remaining)}
        </div>
        <div className="ignition-status" role="status">
          {finished
            ? 'You started. Keep going or call it a win?'
            : running
              ? 'Just 2 minutes. Everything else can wait.'
              : 'Paused'}
        </div>

        <div className="ignition-actions">
          {!finished && (
            <button
              type="button"
              className="ignition-btn"
              onClick={() => setRunning((r) => !r)}
            >
              {running ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              <span>{running ? 'Pause' : 'Resume'}</span>
            </button>
          )}
          <button
            type="button"
            className="ignition-btn"
            onClick={() => {
              onComplete(reminder.id);
              if (!sprint) onClose();
            }}
          >
            <Check size={13} aria-hidden="true" />
            <span>Done</span>
          </button>
          {sprint && (
            <button type="button" className="ignition-btn" onClick={sprint.onSkip}>
              <SkipForward size={13} aria-hidden="true" />
              <span>Skip</span>
            </button>
          )}
          {onKeepGoing && (
            <button
              type="button"
              className="ignition-btn"
              onClick={() => {
                onKeepGoing(reminder.title);
                onClose();
              }}
            >
              <Timer size={13} aria-hidden="true" />
              <span>Keep going (25m)</span>
            </button>
          )}
          <button type="button" className="ignition-btn is-ghost" onClick={onClose}>
            <X size={13} aria-hidden="true" />
            <span>{sprint ? 'Stop sprint' : 'Park it'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
