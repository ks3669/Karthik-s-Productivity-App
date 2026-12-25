import { describe, expect, it } from 'vitest';
import { addSpoken } from './spokenWords';
import type { ReminderSchedule } from './types';

/** Thursday December 24, 2026, ten in the morning. */
const NOW = new Date(2026, 11, 24, 10, 0);
const on = (date: string, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date,
  time,
  repeat: 'none',
  ...more
});
const say = (title: string, spoken: string, schedule: ReminderSchedule | null = null) =>
  addSpoken({ title, schedule }, spoken, NOW);

describe('what was said is added to the words that are there', () => {
  it('goes on in the same sentence', () => {
    expect(say('Buy', 'milk and eggs').title).toBe('Buy milk and eggs');
    expect(say('  Meet ', ' Anna at the station ').title).toBe('Meet Anna at the station');
  });

  it('never changes what was typed', () => {
    expect(say('iPhone case tomorrow', 'and a charger').title).toBe('iPhone case tomorrow and a charger');
    expect(say('Ask the ER nurse', 'about the bill').title).toBe('Ask the ER nurse about the bill');
  });

  it('writes a time the way it is typed, so that both are read together', () => {
    expect(say('Call Ana tomorrow', 'at 5 p.m.').title).toBe('Call Ana tomorrow at 5pm');
    expect(say('Call Ana', 'at 9:30 a.m. every Monday').title).toBe('Call Ana at 9:30am every Monday');
    expect(say('Call Ana', 'at 5 p.m., not later').title).toBe('Call Ana at 5pm, not later');
  });

  it('leaves out what is only a pause', () => {
    expect(say('Buy milk', 'um and uh eggs').title).toBe('Buy milk and eggs');
    expect(say('Buy milk', 'uh')).toEqual({ title: 'Buy milk', schedule: null });
  });

  it('lets the words say the day as long as none was chosen', () => {
    expect(say('Call Ana', 'on Friday').schedule).toBeNull();
  });
});

describe('a day that was chosen before', () => {
  const tomorrow = on('2026-12-25', '17:00');

  it('stays when no other is said', () => {
    expect(say('Call Ana', 'and Ben', tomorrow)).toEqual({ title: 'Call Ana and Ben', schedule: tomorrow });
  });

  it('gives way to the one that was said last, and that is no part of the words', () => {
    expect(say('Call Ana', 'on Monday', tomorrow)).toEqual({ title: 'Call Ana', schedule: on('2026-12-28') });
    expect(say('Call Ana', 'and Ben on Monday at 9 a.m.', tomorrow)).toEqual({
      title: 'Call Ana and Ben',
      schedule: on('2026-12-28', '09:00')
    });
    expect(say('Call', 'Ben on Monday', tomorrow).title).toBe('Call Ben');
  });

  it('keeps its day and its rhythm when only a time is said', () => {
    const mondays = on('2026-12-28', '17:00', { repeat: 'weekly', weeklyDays: [1] });
    expect(say('Call Ana', 'at 6 p.m.', mondays)).toEqual({ title: 'Call Ana', schedule: { ...mondays, time: '18:00' } });
  });

  it('takes over a rhythm that is said', () => {
    expect(say('Pay the rent', 'every month', tomorrow)).toEqual({
      title: 'Pay the rent',
      schedule: on('2026-12-25', '17:00', { repeat: 'monthly' })
    });
  });
});
