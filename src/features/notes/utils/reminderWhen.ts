import { scheduleWords, whenInFull } from '../../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import type { ReminderItem } from '../../../domain/reminders/types';

/** When a reminder comes, in the words of the list of reminders: "Today", "Tomorrow, 10:00 AM". */
export function reminderWhen(reminder: ReminderItem, now: Date): string {
  const [item] = inOneList(groupByDay([reminder], now));
  // A finished one stands in no group. It says the day it was meant for.
  return item ? whenInFull(item, now) : scheduleWords(reminder.schedule, now);
}
