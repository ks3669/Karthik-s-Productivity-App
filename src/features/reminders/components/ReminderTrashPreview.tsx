import type { ReactNode } from 'react';
import { CalendarClock, Repeat } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { formatScheduleSummary, hasActiveSchedule } from '../../../domain/reminders/schedule';

interface ReminderTrashPreviewProps {
  item: ReminderItem;
  deletedAt?: ReactNode;
}

export function ReminderTrashPreview({ item, deletedAt }: ReminderTrashPreviewProps) {
  const ScheduleIcon = item.schedule && item.schedule.repeat !== 'none' ? Repeat : CalendarClock;
  const schedule = hasActiveSchedule(item.schedule) && (
    <span className="rem-schedule-pill">
      <ScheduleIcon size={11} aria-hidden="true" />
      <span>{formatScheduleSummary(item.schedule)}</span>
    </span>
  );
  const titleClass = item.completed
    ? 'rem-title text-[1rem] font-bold break-words line-through opacity-75'
    : 'rem-title text-[1rem] font-bold break-words';

  return (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <span className={deletedAt ? titleClass : 'rem-preview-title'}>{item.title}</span>
        {item.tag && item.tag !== 'General' && (
          <span className="rem-tag" data-tag={item.tag}>{item.tag}</span>
        )}
        {deletedAt && item.completed && <span className="recycle-status-badge">Was completed</span>}
        {!deletedAt && schedule}
      </div>
      {deletedAt && (
        <div className="flex items-center gap-2 flex-wrap mt-2">
          {deletedAt}
          {schedule}
        </div>
      )}
      {item.subReminders.length > 0 && (
        <ul className={deletedAt ? 'recycle-subs-list' : 'rem-preview-subs'}>
          {item.subReminders.map((sub) => (
            <li key={sub.id} className={sub.completed ? 'line-through opacity-65' : ''}>
              {sub.title}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
