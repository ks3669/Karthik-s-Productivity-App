import { Dialog } from '../../../core/ui/Dialog';
import type { DuplicateConflictReason } from '../../../domain/reminders/dedupe';
import { formatScheduleSummary } from '../../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule, ReminderTag } from '../../../domain/reminders/types';
import './moments.css';

export interface PendingDuplicateConflict {
  existing: ReminderItem;
  reason: DuplicateConflictReason;
  incoming: {
    title: string;
    rawTitle: string;
    tag: ReminderTag;
    schedule: ReminderSchedule | null;
  };
}

interface DuplicateConflictModalProps {
  conflict: PendingDuplicateConflict;
  onKeepExisting: () => void;
  onUseIncoming: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
}

const REASONS: Record<DuplicateConflictReason, string> = {
  'conflicting-time': 'The same reminder is already there with a different time.',
  'conflicting-future-dates': 'The same reminder is already there on another upcoming date.',
  'conflicting-repeat': 'The same reminder is already there with a different repeat.'
};

function Option({
  label,
  title,
  schedule,
  note,
  onChoose
}: {
  label: string;
  title: string;
  schedule: ReminderSchedule | null;
  note?: string | false;
  onChoose: () => void;
}) {
  return (
    <button type="button" className="dup-option" onClick={onChoose}>
      <span className="section-label">{label}</span>
      <span className="dup-title">{title}</span>
      <span>{formatScheduleSummary(schedule) || 'No date'}</span>
      {note && <span className="hint">{note}</span>}
    </button>
  );
}

/** Asked when a new reminder has the same words as one in the list but says something else. */
export function DuplicateConflictModal({
  conflict: { existing, incoming, reason },
  onKeepExisting,
  onUseIncoming,
  onKeepBoth,
  onCancel
}: DuplicateConflictModalProps) {
  const steps = existing.subReminders.length;
  return (
    <Dialog title="Which one do you want?" closeLabel="Cancel" onClose={onCancel}>
      <p className="dialog-text">{REASONS[reason]}</p>
      <div className="dup-options">
        <Option
          label="Keep the one you have"
          title={existing.title}
          schedule={existing.schedule ?? null}
          note={steps > 0 && `${steps} ${steps === 1 ? 'step' : 'steps'}`}
          onChoose={onKeepExisting}
        />
        <Option
          label="Use the new one"
          title={incoming.title}
          schedule={incoming.schedule}
          note={steps > 0 && 'Keeps the steps'}
          onChoose={onUseIncoming}
        />
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onKeepBoth}>
          Keep both
        </button>
      </div>
    </Dialog>
  );
}
