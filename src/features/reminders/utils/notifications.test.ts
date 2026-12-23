import { describe, expect, it } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import { getDueOccurrence } from './notifications';

describe('getDueOccurrence', () => {
  const baseReminder: ReminderItem = {
    id: 'rem-1',
    title: 'Pay rent',
    tag: 'Today',
    completed: false,
    createdAt: new Date(2026, 4, 1, 7, 0).getTime(),
    subReminders: [],
    schedule: { date: '2026-05-10', time: '09:30', repeat: 'none' }
  };

  it('returns null before the scheduled time and fires once past due', () => {
    const early = new Date(2026, 4, 10, 9, 15);
    expect(getDueOccurrence(baseReminder, early)).toBeNull();

    // Also verifies catch-up behavior when checked later that same day.
    const later = new Date(2026, 4, 10, 14, 0);
    const due = getDueOccurrence(baseReminder, later);
    expect(due).not.toBeNull();
    expect(due?.occurrenceKey).toBe('rem-1:2026-05-10:09:30');
  });

  it('skips completed reminders and retroactively created past-time items', () => {
    const done = { ...baseReminder, completed: true };
    expect(getDueOccurrence(done, new Date(2026, 4, 10, 14, 0))).toBeNull();

    const createdLate = {
      ...baseReminder,
      createdAt: new Date(2026, 4, 10, 10, 5).getTime()
    };
    expect(getDueOccurrence(createdLate, new Date(2026, 4, 10, 14, 0))).toBeNull();
  });
});
