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
  /**
   * The day of the month a reminder that repeats by the month is meant for (29, 30 or 31). The
   * "Next" button sets it when `date` had to be put on the last day of a shorter month, so the
   * 31st stays the 31st. Merging a reminder that was typed a second time carries it over
   * (`keepMonthDay`). Nothing else writes it.
   *
   * It counts only while `date` is still the date it was saved with. Anything else that changes
   * the date switches it off without having to know about it.
   */
  monthDay?: { day: number; date: string };
}

export interface SubReminder {
  id: string;
  title: string;
  completed: boolean;
}

export type CategoryFeedbackAction =
  | 'applied'
  | 'corrected'
  | 'removed'
  | 'dismissed'
  | 'ignored';

/**
 * Tiny (~40 byte) synced preference signal riding inside existing ReminderItem records.
 * No vectors are ever sent to Supabase; each device rebuilds local embeddings on demand.
 */
export interface ReminderCategoryFeedback {
  /** Feedback action */
  s: CategoryFeedbackAction;
  /** Category referenced by the action */
  c: ReminderCategory;
  /** Unix timestamp (ms) for recency weighting */
  t: number;
}

export interface ReminderItem {
  id: string;
  title: string;
  tag: ReminderTag;
  category?: ReminderCategory | null;
  categoryFeedback?: ReminderCategoryFeedback | null;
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
