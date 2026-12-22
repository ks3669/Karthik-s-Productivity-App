import { REMINDER_CATEGORY_LABELS, type ReminderCategory, type ReminderItem } from './types';

export const AVOIDANCE_POSTPONE_THRESHOLD = 3;
const CATEGORY_STALL_MIN_ITEMS = 2;
const CATEGORY_STALL_MIN_ITEM_MOVES = 2;
const CATEGORY_STALL_MIN_TOTAL_MOVES = 4;

export interface AvoidanceState {
  avoided: boolean;
  postponeCount: number;
  message: string;
}

const STARTER_STEPS_BY_CATEGORY: Record<ReminderCategory, string> = {
  finance: 'Open the bill or account page',
  health: 'Put it on the calendar or make a 2-min call',
  study: 'Read just the first 2 pages',
  work: 'Write a 3-bullet rough outline',
  home: 'Set a 5-min timer on one spot',
  errands: 'Check hours and put it by the door',
  travel: 'Open the confirmation or check dates'
};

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
    message: `Moved ${postponeCount}×. Want to shrink it into one tiny step?`
  };
}

export function isAvoidedReminder(reminder: ReminderItem): boolean {
  return getAvoidanceState(reminder).avoided;
}

/**
 * Low-friction 2-minute starter step tailored to the task's local category.
 * Zero cloud calls, zero typing required.
 */
export function suggestStarterStep(reminder: Pick<ReminderItem, 'category'>): string {
  if (reminder.category && STARTER_STEPS_BY_CATEGORY[reminder.category]) {
    return STARTER_STEPS_BY_CATEGORY[reminder.category];
  }
  return 'Open it and spend just 2 minutes';
}

export interface CategoryAvoidanceHint {
  category: ReminderCategory;
  totalMoves: number;
  message: string;
}

/**
 * Hybrid personal-brain signal: spots categories the user repeatedly postpones
 * so new tasks in that category can gently suggest starting with a tiny step.
 */
export function getCategoryAvoidanceHint(
  reminders: readonly ReminderItem[],
  category: ReminderCategory | null | undefined
): CategoryAvoidanceHint | null {
  if (!category) return null;
  let movedItems = 0;
  let totalMoves = 0;
  for (const rem of reminders) {
    if (rem.completed || rem.category !== category) continue;
    const moves = Math.max(0, Math.floor(rem.postponeCount ?? 0));
    if (moves >= CATEGORY_STALL_MIN_ITEM_MOVES) movedItems += 1;
    totalMoves += moves;
  }
  if (movedItems < CATEGORY_STALL_MIN_ITEMS && totalMoves < CATEGORY_STALL_MIN_TOTAL_MOVES) {
    return null;
  }
  return {
    category,
    totalMoves,
    message: `Often moved (${REMINDER_CATEGORY_LABELS[category]}) · start small`
  };
}
