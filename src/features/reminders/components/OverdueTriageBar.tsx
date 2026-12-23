import { ClockAlert, RotateCcw, X } from 'lucide-react';
import type { OverdueTarget } from '../../../domain/reminders/overdue';
import './overdueTriageBar.css';

export interface TriageUndoNotice {
  count: number;
  targetLabel: string;
}

interface OverdueTriageBarProps {
  overdueCount: number;
  onMoveAll: (target: OverdueTarget) => void;
  /** Starts a quick sprint through the late tasks. Every other button on the bar postpones. */
  onDoNow?: () => void;
  undoNotice?: TriageUndoNotice | null;
  onUndo?: () => void;
  onDismissUndo?: () => void;
}

const TARGET_BUTTONS: Array<{ id: OverdueTarget; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'weekend', label: 'This Weekend' }
];

export function OverdueTriageBar({
  overdueCount,
  onMoveAll,
  onDoNow,
  undoNotice,
  onUndo,
  onDismissUndo
}: OverdueTriageBarProps) {
  if (overdueCount === 0 && !undoNotice) return null;

  if (overdueCount === 0 && undoNotice) {
    return (
      <div className="overdue-triage-bar is-done" role="status" aria-live="polite">
        <span className="overdue-triage-lead">
          <RotateCcw size={14} className="overdue-triage-icon" aria-hidden="true" />
          <span>
            Moved {undoNotice.count} overdue {undoNotice.count === 1 ? 'reminder' : 'reminders'} to{' '}
            <strong>{undoNotice.targetLabel}</strong>
          </span>
        </span>
        <div className="overdue-triage-actions">
          {onUndo && (
            <button type="button" className="overdue-triage-btn" onClick={onUndo}>
              Undo
            </button>
          )}
          {onDismissUndo && (
            <button
              type="button"
              className="overdue-triage-dismiss"
              onClick={onDismissUndo}
              aria-label="Dismiss reschedule notice"
              title="Dismiss"
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="overdue-triage-bar" role="region" aria-label="Overdue reminders triage">
      <span className="overdue-triage-lead">
        <ClockAlert size={14} className="overdue-triage-icon" aria-hidden="true" />
        <span>
          <strong>{overdueCount}</strong> overdue {overdueCount === 1 ? 'reminder' : 'reminders'}
        </span>
      </span>

      <div className="overdue-triage-actions">
        {onDoNow && (
          <button type="button" className="overdue-triage-btn" onClick={onDoNow}>
            Do it now
          </button>
        )}
        <span className="overdue-triage-label">Move all to:</span>
        {TARGET_BUTTONS.map((btn) => (
          <button
            key={btn.id}
            type="button"
            className="overdue-triage-btn"
            onClick={() => onMoveAll(btn.id)}
          >
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}
