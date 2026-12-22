import { useEffect } from 'react';
import { X } from 'lucide-react';
import type { DuplicateConflictReason } from '../../../domain/reminders/dedupe';
import { formatScheduleSummary } from '../../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule, ReminderTag } from '../../../domain/reminders/types';
import './duplicateConflictModal.css';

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
  conflict: PendingDuplicateConflict | null;
  onKeepExisting: () => void;
  onUseIncoming: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
}

function describeReason(reason: DuplicateConflictReason): string {
  if (reason === 'conflicting-time') return 'Same reminder already exists with a different time.';
  if (reason === 'conflicting-future-dates') return 'Same reminder already exists on another upcoming date.';
  return 'Same reminder already exists with a different repeat schedule.';
}

export function DuplicateConflictModal({
  conflict,
  onKeepExisting,
  onUseIncoming,
  onKeepBoth,
  onCancel
}: DuplicateConflictModalProps) {
  useEffect(() => {
    if (!conflict) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [conflict, onCancel]);

  if (!conflict) return null;

  const existingSched = formatScheduleSummary(conflict.existing.schedule) || 'Unscheduled';
  const incomingSched = formatScheduleSummary(conflict.incoming.schedule) || 'Unscheduled';
  const subCount = conflict.existing.subReminders.length;

  return (
    <div
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dup-modal-title"
      onClick={onCancel}
    >
      <div
        className="rem-modal-card dup-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dup-modal-head">
          <div>
            <h2 id="dup-modal-title" className="dup-modal-title">
              Duplicate reminder found
            </h2>
            <p className="dup-modal-sub">{describeReason(conflict.reason)}</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel"
            className="dup-modal-close"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="dup-modal-grid">
          <button
            type="button"
            className="dup-option-card"
            onClick={onKeepExisting}
          >
            <span className="dup-option-label">Left · Existing</span>
            <span className="dup-option-title">{conflict.existing.title}</span>
            <span className="dup-option-sched">{existingSched}</span>
            <span className="dup-option-meta">
              Keep this one{subCount > 0 ? ` · ${subCount} sub-task${subCount === 1 ? '' : 's'}` : ''}
            </span>
          </button>

          <button
            type="button"
            className="dup-option-card"
            onClick={onUseIncoming}
          >
            <span className="dup-option-label">Right · New</span>
            <span className="dup-option-title">{conflict.incoming.title}</span>
            <span className="dup-option-sched">{incomingSched}</span>
            <span className="dup-option-meta">
              Replace schedule{subCount > 0 ? ' (keeps sub-tasks)' : ''}
            </span>
          </button>
        </div>

        <div className="dup-modal-actions">
          <button type="button" className="dup-secondary-btn" onClick={onKeepBoth}>
            Keep both
          </button>
          <button type="button" className="dup-secondary-btn is-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
