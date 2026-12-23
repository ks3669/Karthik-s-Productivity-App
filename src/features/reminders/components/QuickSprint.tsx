import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Check, SkipForward, X, Zap } from 'lucide-react';
import type { OverdueTarget } from '../../../domain/reminders/overdue';
import { formatScheduleSummary } from '../../../domain/reminders/schedule';
import {
  advanceSprint,
  currentSprintStep,
  sprintStepKind,
  sprintSummary,
  type SprintState,
  type SprintStep
} from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import { TwoMinuteIgnition } from './TwoMinuteIgnition';
import './focusTools.css';

interface QuickSprintProps {
  sprint: SprintState;
  /** The open tasks. A task of the sprint that is no longer among them is passed over. */
  reminders: readonly ReminderItem[];
  /** The sprint moved on to its next task. */
  onChange: (next: SprintState) => void;
  /** Tick this task as done. */
  onDone: (id: string) => void;
  /** Move this task to another day. */
  onMove: (id: string, target: OverdueTarget) => void;
  onKeepGoing?: (taskTitle: string) => void;
  /** Stop the sprint, or close it when it is over. */
  onClose: () => void;
}

const MOVE_TARGETS: Array<{ id: OverdueTarget; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'weekend', label: 'This Weekend' }
];

/**
 * A press this soon after a task comes up was meant for the task before it. The buttons of the
 * next task appear right where the last press was, so a double tap on "Done" would tick two.
 */
const SETTLE_MS = 350;

/** Closes on Escape, like the 2-minute timer does. */
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
}

/**
 * A quick sprint through a few tasks, one at a time: "1 of 3", Done, Skip. Each task gets the
 * 2-minute timer. A late task with a time of day, such as a missed meeting, gets a question
 * instead, because there is nothing left to start: is it done, or should it move?
 */
export function QuickSprint({
  sprint,
  reminders,
  onChange,
  onDone,
  onMove,
  onKeepGoing,
  onClose
}: QuickSprintProps) {
  const step = currentSprintStep(sprint, reminders);
  if (!step) return <SprintEnd sprint={sprint} onClose={onClose} />;

  const { id } = step.reminder;
  return (
    <SprintTask
      key={id}
      step={step}
      onDone={() => {
        onDone(id);
        onChange(advanceSprint(sprint, id, 'done'));
      }}
      onSkip={() => onChange(advanceSprint(sprint, id, 'skipped'))}
      onMove={(target) => {
        onMove(id, target);
        onChange(advanceSprint(sprint, id, 'moved'));
      }}
      onKeepGoing={onKeepGoing}
      onClose={onClose}
    />
  );
}

interface SprintTaskProps {
  step: SprintStep;
  onDone: () => void;
  onSkip: () => void;
  onMove: (target: OverdueTarget) => void;
  onKeepGoing?: (taskTitle: string) => void;
  onClose: () => void;
}

function SprintTask({ step, onDone, onSkip, onMove, onKeepGoing, onClose }: SprintTaskProps) {
  // Decided once, when the task comes up, so the screen does not change under the user's hands
  // if the task's time passes while the timer runs.
  const [kind] = useState(() => sprintStepKind(step.reminder));
  const shownAt = useRef(Date.now());
  /** Lets an answer through only once the task has been on screen long enough to be seen. */
  const settled = () => Date.now() - shownAt.current >= SETTLE_MS;
  const done = () => {
    if (settled()) onDone();
  };
  const skip = () => {
    if (settled()) onSkip();
  };
  const move = (target: OverdueTarget) => {
    if (settled()) onMove(target);
  };

  if (kind === 'decide') {
    return <SprintDecision step={step} onDone={done} onSkip={skip} onMove={move} onClose={onClose} />;
  }
  return (
    <TwoMinuteIgnition
      reminder={step.reminder}
      sprint={{ position: step.position, total: step.total, onSkip: skip }}
      onComplete={done}
      onKeepGoing={onKeepGoing}
      onClose={onClose}
    />
  );
}

function SprintDecision({ step, onDone, onSkip, onMove, onClose }: Omit<SprintTaskProps, 'onKeepGoing'>) {
  const [moving, setMoving] = useState(false);
  useEscape(onClose);
  const { reminder, position, total } = step;

  return (
    <div
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Quick sprint, task ${position} of ${total}: ${reminder.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rem-modal-card ignition-card">
        <div className="ignition-kicker">
          <Zap size={12} aria-hidden="true" />
          <span>{`Quick sprint · ${position} of ${total}`}</span>
        </div>

        <h2 className="ignition-title">{reminder.title}</h2>
        <p className="ignition-step">
          Was due: <strong>{formatScheduleSummary(reminder.schedule)}</strong>
        </p>
        <div className="ignition-status" role="status">
          {moving ? 'Move it to:' : 'Its time has passed. Is it done, or should it move?'}
        </div>

        <div className="ignition-actions">
          {moving ? (
            <>
              {MOVE_TARGETS.map((target) => (
                <button key={target.id} type="button" className="ignition-btn" onClick={() => onMove(target.id)}>
                  {target.label}
                </button>
              ))}
              <button type="button" className="ignition-btn is-ghost" onClick={() => setMoving(false)}>
                Back
              </button>
            </>
          ) : (
            <>
              <button type="button" className="ignition-btn" onClick={onDone}>
                <Check size={13} aria-hidden="true" />
                <span>Done</span>
              </button>
              <button type="button" className="ignition-btn" onClick={() => setMoving(true)}>
                <CalendarClock size={13} aria-hidden="true" />
                <span>Move it</span>
              </button>
              <button type="button" className="ignition-btn" onClick={onSkip}>
                <SkipForward size={13} aria-hidden="true" />
                <span>Skip</span>
              </button>
            </>
          )}
          <button type="button" className="ignition-btn is-ghost" onClick={onClose}>
            <X size={13} aria-hidden="true" />
            <span>Stop sprint</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function SprintEnd({ sprint, onClose }: { sprint: SprintState; onClose: () => void }) {
  useEscape(onClose);

  return (
    <div
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Quick sprint finished"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rem-modal-card ignition-card">
        <div className="ignition-kicker">
          <Zap size={12} aria-hidden="true" />
          <span>Quick sprint</span>
        </div>
        <h2 className="ignition-title">Sprint finished</h2>
        <div className="ignition-status" role="status">
          {sprintSummary(sprint)}
        </div>
        <div className="ignition-actions">
          <button type="button" className="ignition-btn" onClick={onClose}>
            <Check size={13} aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
}
