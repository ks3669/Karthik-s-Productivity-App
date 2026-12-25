import { AnimatePresence } from 'motion/react';
import { Overlay } from '../../../core/ui/Dialog';
import type { OverdueTarget } from '../../../domain/reminders/overdue';
import type { SprintState } from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import { QuickSprint } from './QuickSprint';
import { TwoMinuteIgnition } from './TwoMinuteIgnition';

/** What lies on top of the page while it is open: two minutes, and one after another. */
export function ReminderWindows({
  activeReminders,
  ignitionReminder,
  onCloseIgnition,
  sprint,
  onSprint,
  onDone,
  onMove,
  onKeepGoing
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
      </AnimatePresence>
    </Overlay>
  );
}
