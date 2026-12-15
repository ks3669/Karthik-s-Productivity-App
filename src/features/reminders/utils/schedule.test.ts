import { describe, expect, it } from 'vitest';
import {
  createEmptySchedule,
  formatRepeatLabel,
  formatTime12h,
  hasActiveSchedule,
  parseIsoDate,
  toIsoDate
} from './schedule';

describe('schedule utilities', () => {
  it('formats 24h times to 12h AM/PM', () => {
    expect(formatTime12h('00:05')).toBe('12:05 AM');
    expect(formatTime12h('09:30')).toBe('9:30 AM');
    expect(formatTime12h('12:00')).toBe('12:00 PM');
    expect(formatTime12h('18:45')).toBe('6:45 PM');
  });

  it('round-trips ISO dates cleanly', () => {
    const sample = new Date(2026, 6, 9);
    const iso = toIsoDate(sample);
    expect(iso).toBe('2026-07-09');
    const parsed = parseIsoDate(iso);
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(6);
    expect(parsed.getDate()).toBe(9);
  });

  it('detects empty vs active schedules', () => {
    const empty = createEmptySchedule();
    expect(hasActiveSchedule(empty)).toBe(false);
    expect(hasActiveSchedule({ ...empty, time: '14:00' })).toBe(true);
    expect(hasActiveSchedule({ ...empty, repeat: 'daily' })).toBe(true);
  });

  it('formats custom and sorted weekday repeat labels', () => {
    const weekly = { ...createEmptySchedule(), repeat: 'weekly' as const, weeklyDays: [5, 1, 3] };
    expect(formatRepeatLabel(weekly)).toBe('Weekly (Mon, Wed, Fri)');

    const custom = {
      ...createEmptySchedule(),
      repeat: 'custom' as const,
      customEvery: 3,
      customUnit: 'weeks' as const
    };
    expect(formatRepeatLabel(custom)).toBe('Every 3 weeks');
  });
});
