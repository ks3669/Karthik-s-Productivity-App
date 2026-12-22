import { describe, expect, it } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import { buildCalendarMonthGrid, buildCalendarWeekDays } from './calendarModel';

function makeScheduled(id: string, title: string, date: string, time?: string): ReminderItem {
  return {
    id,
    title,
    tag: 'General',
    completed: false,
    subReminders: [],
    schedule: { date, time: time ?? null, repeat: 'none' }
  };
}

describe('calendarModel', () => {
  const ref = new Date(2026, 11, 22, 10, 0); // Tue, Dec 22, 2026

  it('builds the full Sun–Sat current week with today highlighted', () => {
    const items: ReminderItem[] = [
      makeScheduled('1', 'Sun prep', '2026-12-20', '09:00'),
      makeScheduled('2', 'Tue standup', '2026-12-22', '10:30'),
      makeScheduled('3', 'Sat hike', '2026-12-26', '08:00'),
      { id: '4', title: 'No date yet', tag: 'General', completed: false, subReminders: [] }
    ];

    const { days, unscheduled } = buildCalendarWeekDays(items, 0, ref);
    expect(days).toHaveLength(7);
    expect(days[0]?.iso).toBe('2026-12-20'); // Sunday
    expect(days[6]?.iso).toBe('2026-12-26'); // Saturday
    expect(days[2]?.isToday).toBe(true);
    expect(days[2]?.items.map((i) => i.id)).toEqual(['2']);
    expect(unscheduled.map((i) => i.id)).toEqual(['4']);
  });

  it('builds a valid month grid with per-day reminder counts', () => {
    const items: ReminderItem[] = [
      makeScheduled('1', 'Morning run', '2026-12-15', '07:00'),
      makeScheduled('2', 'Dentist', '2026-12-15', '14:00'),
      {
        id: '3',
        title: 'Daily vitamins',
        tag: 'General',
        completed: false,
        subReminders: [],
        schedule: { date: '2026-12-14', time: '08:00', repeat: 'daily' }
      }
    ];

    const month = buildCalendarMonthGrid(items, 0, ref);
    expect(month.year).toBe(2026);
    expect(month.monthIndex).toBe(11);
    expect(month.cells.length % 7).toBe(0);

    const dec15 = month.cells.find((c) => c.iso === '2026-12-15');
    expect(dec15?.inCurrentMonth).toBe(true);
    expect(dec15?.items).toHaveLength(3); // 2 scheduled + 1 daily repeat
    expect(dec15?.items.map((i) => i.id)).toEqual(['1', '3', '2']);
  });
});
