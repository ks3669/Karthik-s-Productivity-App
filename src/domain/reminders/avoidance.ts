import type { ReminderItem } from './types';

export const AVOIDANCE_POSTPONE_THRESHOLD = 3;

export interface AvoidanceState {
  avoided: boolean;
  postponeCount: number;
  message: string;
}

/**
 * Pure detector for reminders a user repeatedly postpones.
 * Uses deterministic postpone history (never guesses or calls external AI).
 */
export function getAvoidanceState(reminder: ReminderItem): AvoidanceState {
  const postponeCount = Math.max(0, Math.floor(reminder.postponeCount ?? 0));
  if (reminder.completed || postponeCount < AVOIDANCE_POSTPONE_THRESHOLD) {
    return { avoided: false, postponeCount, message: '' };
  }
  return {
    avoided: true,
    postponeCount,
    message: `Moved ${postponeCount}× — want to shrink it into one tiny step?`
  };
}

export function isAvoidedReminder(reminder: ReminderItem): boolean {
  return getAvoidanceState(reminder).avoided;
}
