import type { ReactNode } from 'react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';

interface ReminderTrashPreviewProps {
  item: ReminderItem;
  deletedAt?: ReactNode;
}

/** A reminder as it is shown before it is deleted and in the Recycle Bin: words only, no buttons. */
export function ReminderTrashPreview({ item, deletedAt }: ReminderTrashPreviewProps) {
  return (
    <>
      <div className={`trash-title${deletedAt && item.completed ? ' is-done' : ''}`}>{item.title}</div>
      <div className="trash-meta">
        {deletedAt}
        {hasActiveSchedule(item.schedule) && <span>{formatScheduleSummary(item.schedule)}</span>}
        {item.tag && item.tag !== 'General' && <span>{item.tag}</span>}
        {deletedAt && item.completed && <span>Was completed</span>}
      </div>
      {item.subReminders.length > 0 && (
        <ul className="trash-steps">
          {item.subReminders.map((sub) => (
            <li key={sub.id} className={sub.completed ? 'is-done' : ''}>
              {sub.title}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
