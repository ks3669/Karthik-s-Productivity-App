import type { ReminderItem } from '../types';

export const DEFAULT_REMINDERS: ReminderItem[] = [
  {
    id: 'starter_rem_1',
    title: 'Plan your daily workflow',
    tag: 'Today',
    completed: false,
    schedule: null,
    subReminders: [
      { id: 'starter_sub_1', title: 'Run a 25m sprint in Focus Timer', completed: false },
      { id: 'starter_sub_2', title: 'Outline weekly goals in Notes', completed: false }
    ]
  }
];
