import { useEffect, useEffectEvent, useState } from 'react';
import { AddTime } from '../../../core/ui/AddTime';
import { TwoMinuteLight } from '../../../core/ui/TwoMinuteLight';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import type { ReminderItem } from '../../../domain/reminders/types';
import { LONGEST_ROUND } from '../../../domain/round';
import { StepWindow } from './StepWindow';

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
 * Two minutes of one thing, so that starting feels easy. Everything else is out of sight, the clock
 * follows the time on the wall, and a light behind the words leaves as slowly as the minutes pass.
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
  /** How long the clock is in all: the two minutes, and what somebody added to them. */
  const [whole, setWhole] = useState(IGNITION_SECONDS);

  const firstOpenSub = reminder.subReminders.find((s) => !s.completed);
  const starterLabel = firstOpenSub ? firstOpenSub.title : suggestStarterStep(reminder);
  const finished = remaining <= 0;
  // Read the clock once at the start or on resume. Ticking must not reset the deadline.
  const deadline = useEffectEvent(() => Date.now() + remaining * 1000);

  useEffect(() => {
    if (!running || finished) return;
    const endAt = deadline();
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) setRunning(false);
    }, 250);
    return () => window.clearInterval(id);
  }, [running, finished, whole]);

  const addMinutes = (minutes: number) => {
    const added = Math.min(minutes * 60, LONGEST_ROUND * 60 - whole);
    if (added === 0 || remaining + added <= 0 || whole + added < IGNITION_SECONDS) return 0;
    setWhole(whole + added);
    setRemaining(remaining + added);
    // One that was over goes on with them.
    if (finished) setRunning(true);
    return added / 60;
  };

  return (
    <StepWindow
      label={
        sprint
          ? `Quick sprint, task ${sprint.position} of ${sprint.total}: ${reminder.title}`
          : `2-Minute Ignition for ${reminder.title}`
      }
      name={sprint ? `Quick sprint · ${sprint.position} of ${sprint.total}` : '2-Minute Ignition'}
      title={reminder.title}
      detail={`First tiny step: ${starterLabel}`}
      light={!finished && <TwoMinuteLight key={whole} isResting={!running} whole={whole} gone={whole - remaining} />}
      isFirst={!sprint || sprint.position === 1}
      onClose={onClose}
      ways={
        <>
          {sprint && (
            <button type="button" className="btn plain" onClick={sprint.onSkip}>
              Skip
            </button>
          )}
          <button type="button" className="btn plain" onClick={onClose}>
            {sprint ? 'Stop sprint' : 'Park it'}
          </button>
        </>
      }
    >
      <div className="ignition-say">
        <span className="ignition-clock" role="timer" aria-live="off" aria-label="Time left">
          {formatClock(remaining)}
        </span>
        <p role="status">
          {finished
            ? 'You started. Keep going or call it a win?'
            : running
              ? `${whole === IGNITION_SECONDS ? 'Just 2 minutes' : 'One thing'}. Everything else can wait.`
              : 'Paused'}
        </p>
      </div>
      <div className="ignition-acts">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            onComplete(reminder.id);
            if (!sprint) onClose();
          }}
        >
          Done
        </button>
        {!finished && (
          <button type="button" className="btn plain is-strong" onClick={() => setRunning((r) => !r)}>
            {running ? 'Pause' : 'Resume'}
          </button>
        )}
        {onKeepGoing && (
          <button
            type="button"
            className="btn plain is-strong"
            onClick={() => {
              onKeepGoing(reminder.title);
              onClose();
            }}
          >
            Keep going (25m)
          </button>
        )}
      </div>
      <AddTime className="ignition-time" onAdd={addMinutes} />
    </StepWindow>
  );
}
