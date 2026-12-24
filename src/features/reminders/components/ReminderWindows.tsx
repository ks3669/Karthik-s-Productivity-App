import { AnimatePresence } from 'motion/react';
import { DeleteConfirmModal } from '../../../core/ui/DeleteConfirmModal';
import { Overlay } from '../../../core/ui/Dialog';
import type { OverdueTarget } from '../../../domain/reminders/overdue';
import type { SprintState } from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { ReminderDraft } from '../hooks/useReminderDraft';
import { DuplicateConflictModal } from './DuplicateConflictModal';
import { QuickSprint } from './QuickSprint';
import { ReminderTrashPreview } from './ReminderTrashPreview';
import { TwoMinuteIgnition } from './TwoMinuteIgnition';

/** What lies on top of the page while it is open: two minutes, one after another, and two questions. */
export function ReminderWindows({
  activeReminders,
  ignitionReminder,
  onCloseIgnition,
  sprint,
  onSprint,
  onDone,
  onMove,
  onKeepGoing,
  draft,
  deleting,
  onDelete,
  onCancelDelete
}: {
  activeReminders: ReminderItem[];
  /** The one to start with two minutes. */
  ignitionReminder: ReminderItem | null;
  onCloseIgnition: () => void;
  sprint: SprintState | null;
  onSprint: (sprint: SprintState | null) => void;
  onDone: (id: string) => void;
  onMove: (id: string, target: OverdueTarget) => void;
  /** Goes on in the focus timer with this task in it. */
  onKeepGoing: (taskTitle: string) => void;
  draft: ReminderDraft;
  /** The one that is about to go to the Recycle Bin. */
  deleting: ReminderItem | null;
  onDelete: (id: string) => void;
  onCancelDelete: () => void;
}) {
  return (
    <Overlay>
      <AnimatePresence>
        {ignitionReminder && (
          <TwoMinuteIgnition
            reminder={ignitionReminder}
            onComplete={onDone}
            onKeepGoing={onKeepGoing}
            onClose={onCloseIgnition}
          />
        )}
        {sprint && (
          <QuickSprint
            key="quick-sprint"
            sprint={sprint}
            reminders={activeReminders}
            onChange={onSprint}
            onDone={onDone}
            onMove={onMove}
            onKeepGoing={onKeepGoing}
            onClose={() => onSprint(null)}
          />
        )}
        {draft.duplicate && (
          <DuplicateConflictModal
            conflict={draft.duplicate}
            onKeepExisting={draft.answerDuplicate.keepExisting}
            onUseIncoming={draft.answerDuplicate.takeNew}
            onKeepBoth={draft.answerDuplicate.keepBoth}
            onCancel={draft.answerDuplicate.cancel}
          />
        )}
        {deleting && (
          <DeleteConfirmModal
            kind="reminder"
            onCancel={onCancelDelete}
            onConfirm={() => onDelete(deleting.id)}
          >
            <ReminderTrashPreview item={deleting} />
          </DeleteConfirmModal>
        )}
      </AnimatePresence>
    </Overlay>
  );
}
