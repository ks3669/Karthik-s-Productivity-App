import { describe, expect, it } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import { doesScheduleOccurOnDate, getDueOccurrence } from './notifications';

describe('doesScheduleOccurOnDate', () => {
  it('matches one-off scheduled dates only on that exact day', () => {
    const sched = { date: '2026-05-14', time: '10:00', repeat: 'none' as const };
    expect(doesScheduleOccurOnDate(sched, new Date(2026, 4, 14))).toBe(true);
    expect(doesScheduleOccurOnDate(sched, new Date(2026, 4, 15))).toBe(false);
  });

  it('respects weekday and custom multi-day intervals from anchor date', () => {
    const weekdaySched = { date: '2026-05-11', time: '09:00', repeat: 'weekdays' as const };
    // May 11, 2026 is Monday; May 16 is Saturday.
    expect(doesScheduleOccurOnDate(weekdaySched, new Date(2026, 4, 11))).toBe(true);
    expect(doesScheduleOccurOnDate(weekdaySched, new Date(2026, 4, 16))).toBe(false);

    const everyThreeDays = {
      date: '2026-05-01',
      time: '08:00',
      repeat: 'custom' as const,
      customEvery: 3,
      customUnit: 'days' as const
    };
    expect(doesScheduleOccurOnDate(everyThreeDays, new Date(2026, 4, 1))).toBe(true);
    expect(doesScheduleOccurOnDate(everyThreeDays, new Date(2026, 4, 3))).toBe(false);
    expect(doesScheduleOccurOnDate(everyThreeDays, new Date(2026, 4, 4))).toBe(true);
    expect(doesScheduleOccurOnDate(everyThreeDays, new Date(2026, 3, 28))).toBe(false);
  });

  it('matches yearly and custom monthly anchors cleanly', () => {
    const yearly = { date: '2025-11-20', time: '12:00', repeat: 'yearly' as const };
    expect(doesScheduleOccurOnDate(yearly, new Date(2026, 10, 20))).toBe(true);
    expect(doesScheduleOccurOnDate(yearly, new Date(2026, 10, 21))).toBe(false);

    const biMonthly = {
      date: '2026-01-15',
      time: '09:00',
      repeat: 'custom' as const,
      customEvery: 2,
      customUnit: 'months' as const
    };
    expect(doesScheduleOccurOnDate(biMonthly, new Date(2026, 1, 15))).toBe(false);
    expect(doesScheduleOccurOnDate(biMonthly, new Date(2026, 2, 15))).toBe(true);
  });
});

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
