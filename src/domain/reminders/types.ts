export type ReminderTag = 'General' | 'Today' | 'Urgent';

export type ReminderCategory =
  | 'work'
  | 'home'
  | 'errands'
  | 'finance'
  | 'health'
  | 'study'
  | 'travel';

export const REMINDER_CATEGORY_LABELS: Record<ReminderCategory, string> = {
  work: 'Work',
  home: 'Home',
  errands: 'Errands',
  finance: 'Finance',
  health: 'Health',
  study: 'Study',
  travel: 'Travel'
};

export type RepeatFrequency =
  | 'none'
  | 'daily'
  | 'weekdays'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'custom';

export type CustomRepeatUnit = 'days' | 'weeks' | 'months' | 'years';

export interface ReminderSchedule {
  /** ISO date string YYYY-MM-DD, or null if no date chosen */
  date: string | null;
  /** 24-hour HH:MM string, or null if no time chosen */
  time: string | null;
  repeat: RepeatFrequency;
  /** Weekday indices 0 (Sun) - 6 (Sat) when repeat === 'weekly' */
  weeklyDays?: number[];
  /** Custom interval when repeat === 'custom' */
  customEvery?: number;
  customUnit?: CustomRepeatUnit;
}

export interface SubReminder {
  id: string;
  title: string;
  completed: boolean;
}

export interface ReminderItem {
  id: string;
  title: string;
  tag: ReminderTag;
  category?: ReminderCategory | null;
  completed: boolean;
  /** Unix timestamp (ms) when reminder was last marked completed. */
  completedAt?: number | null;
  /** Count of times this reminder was postponed/rescheduled to a later date. */
  postponeCount?: number;
  /** Unix timestamp (ms) of the most recent postpone/reschedule action. */
  lastPostponedAt?: number;
  createdAt?: number;
  updatedAt?: number;
  schedule?: ReminderSchedule | null;
  subReminders: SubReminder[];
  sourceNoteId?: string;
  sourceNoteTitle?: string;
}

export interface TrashedReminderItem extends ReminderItem {
  deletedAt: number;
  purged?: boolean;
  purgedAt?: number;
}
