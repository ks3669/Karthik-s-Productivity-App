import { useMemo, useState } from 'react';
import {
  getOverdueReminders,
  type OverdueTarget,
  type RescheduleSnapshotEntry
} from '../../../domain/reminders/overdue';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { TriageUndoNotice } from '../components/OverdueTriageBar';
import type { useReminders } from './useReminders';

const TARGET_LABELS: Record<OverdueTarget, string> = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  weekend: 'This weekend'
};

/** All that are late, moved to another day with one press, and back. */
export function useOverdueTogether(
  activeReminders: ReminderItem[],
  { rescheduleReminders, undoReschedule }: Pick<ReturnType<typeof useReminders>, 'rescheduleReminders' | 'undoReschedule'>
) {
  const overdueIds = useMemo(() => getOverdueReminders(activeReminders).map(({ id }) => id), [activeReminders]);
  const [moved, setMoved] = useState<{ notice: TriageUndoNotice; snapshot: RescheduleSnapshotEntry[] } | null>(null);

  return {
    overdueIds,
    movedNotice: moved?.notice ?? null,
    dismissMoved: () => setMoved(null),
    moveAll(target: OverdueTarget) {
      const snapshot = rescheduleReminders(overdueIds, target);
      if (snapshot.length === 0) return;
      setMoved({ notice: { count: snapshot.length, targetLabel: TARGET_LABELS[target] }, snapshot });
    },
    undoMoved() {
      if (!moved) return;
      undoReschedule(moved.snapshot);
      setMoved(null);
    }
  };
}
