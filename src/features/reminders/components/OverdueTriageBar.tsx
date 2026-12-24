import { Notice } from '../../../core/ui/Notice';
import type { OverdueTarget } from '../../../domain/reminders/overdue';
import './moments.css';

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

const TARGETS: Array<{ id: OverdueTarget; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'weekend', label: 'This weekend' }
];

const reminders = (count: number) => (count === 1 ? 'reminder' : 'reminders');

export function OverdueTriageBar({
  overdueCount,
  onMoveAll,
  onDoNow,
  undoNotice,
  onUndo,
  onDismissUndo
}: OverdueTriageBarProps) {
  if (overdueCount === 0 && undoNotice) {
    return (
      <Notice
        onClose={onDismissUndo}
        closeLabel="Dismiss reschedule notice"
        actions={
          onUndo && (
            <button type="button" className="btn" onClick={onUndo}>
              Undo
            </button>
          )
        }
      >
        Moved {undoNotice.count} overdue {reminders(undoNotice.count)} to {undoNotice.targetLabel}
      </Notice>
    );
  }
  if (overdueCount === 0) return null;

  return (
    <div className="notice overdue-bar" role="region" aria-label="Overdue reminders triage">
      <div className="notice-text">
        {overdueCount} overdue {reminders(overdueCount)}
      </div>
      {onDoNow && (
        <div className="notice-actions">
          <button type="button" className="btn" onClick={onDoNow}>
            Do it now
          </button>
        </div>
      )}
      <div className="notice-actions overdue-move">
        <span>{overdueCount === 1 ? 'Move it to' : 'Move all to'}</span>
        {TARGETS.map((target) => (
          <button key={target.id} type="button" className="btn btn-ghost" onClick={() => onMoveAll(target.id)}>
            {target.label}
          </button>
        ))}
      </div>
    </div>
  );
}
