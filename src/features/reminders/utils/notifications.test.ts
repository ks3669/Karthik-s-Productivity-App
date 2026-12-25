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

  it('rings for a rhythm that was saved without any day, on the weekday or the date it was made', () => {
    // Made on Friday May 1, before anybody wrote a day into such a rhythm.
    const weekly = { ...baseReminder, schedule: { date: null, time: '09:30', repeat: 'weekly' as const } };
    expect(getDueOccurrence(weekly, new Date(2026, 4, 15, 10, 0))?.occurrenceKey).toBe('rem-1:2026-05-15:09:30');
    expect(getDueOccurrence(weekly, new Date(2026, 4, 16, 10, 0))).toBeNull();
    const yearly = { ...baseReminder, schedule: { date: null, time: null, repeat: 'yearly' as const } };
    expect(getDueOccurrence(yearly, new Date(2027, 4, 1, 10, 0))?.occurrenceKey).toBe('rem-1:2027-05-01:09:00');
    expect(getDueOccurrence(yearly, new Date(2027, 4, 2, 10, 0))).toBeNull();
    // Nothing is written into what is saved.
    expect(getDueOccurrence(weekly, new Date(2026, 4, 15, 10, 0))?.reminder).toBe(weekly);
  });
});
