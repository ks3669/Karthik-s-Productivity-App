import { describe, expect, it } from 'vitest';
import { daysToOffer, placeOf, quickDays, withDay } from './choosing';
import { dayName } from './inWords';
import { occursOnDate } from './occurrence';
import { createEmptySchedule, parseIsoDate } from './schedule';
import type { ReminderSchedule, RepeatFrequency } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const [YESTERDAY, TODAY, TOMORROW, SATURDAY, MONDAY] = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-26', '2026-12-28'];

const once = (date: string | null, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const every = (repeat: RepeatFrequency, date: string | null, more: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date,
  time: null,
  repeat,
  ...more
});
const named = (schedule: ReminderSchedule | null, now = NOW) => daysToOffer(schedule, now).map((day) => dayName(day, now));

describe('the days that are offered as words', () => {
  it('are today, tomorrow and two named ones, on every day of the week', () => {
    const inThatWeek = [20, 21, 22, 23, 24, 25, 26].map((day) => {
      const now = new Date(2026, 11, day, 9, 40);
      return quickDays(now).map((one) => dayName(one, now)).join(' ');
    });
    expect(inThatWeek).toEqual([
      'Today Tomorrow Friday Saturday', // Sunday: tomorrow is Monday already
      'Today Tomorrow Friday Saturday', // Monday: the next Monday is a whole week away
      'Today Tomorrow Saturday Monday',
      'Today Tomorrow Saturday Monday', // Wednesday, as in the design
      'Today Tomorrow Saturday Monday',
      'Today Tomorrow Monday', // Friday: tomorrow is Saturday, and the next Friday is a week away
      'Today Tomorrow Monday Friday'
    ]);
  });

  it('never name a day twice, never one that is a week away, and always go forward', () => {
    for (let day = 0; day < 400; day += 1) {
      const now = new Date(2027, 0, 1 + day, day % 24, 59);
      const days = quickDays(now);
      expect(new Set(days).size).toBe(days.length);
      expect([...days].sort()).toEqual(days);
      const away = days.map((one) => Math.round((parseIsoDate(one).getTime() - new Date(2027, 0, 1 + day).getTime()) / 86_400_000));
      expect(away.slice(0, 2)).toEqual([0, 1]);
      expect(Math.max(...away)).toBeLessThan(7);
    }
  });

  it('leave out the day it has already', () => {
    expect(named(null)).toEqual(['Today', 'Tomorrow', 'Saturday', 'Monday']);
    expect(named(once(TODAY, '15:00'))).toEqual(['Tomorrow', 'Saturday', 'Monday']);
    expect(named(once(TOMORROW))).toEqual(['Today', 'Saturday', 'Monday']);
    expect(named(once('2027-02-01'))).toEqual(['Today', 'Tomorrow', 'Saturday', 'Monday']);
  });

  it('offer today to what is late, also when it was due this morning', () => {
    expect(named(once(YESTERDAY, '17:00'))).toEqual(['Today', 'Tomorrow', 'Saturday', 'Monday']);
    expect(named(once(TODAY, '08:00'))).toEqual(['Today', 'Tomorrow', 'Saturday', 'Monday']);
  });

  it('do not offer today to a rhythm whose time is over, because it could only be late there', () => {
    expect(named(every('daily', '2026-12-01', { time: '08:00' }))).toEqual(['Tomorrow', 'Saturday', 'Monday']);
    expect(named(every('weekly', '2026-12-21', { time: '08:00', weeklyDays: [1] }))).toEqual(['Tomorrow', 'Saturday', 'Monday']);
    // With a time that is still to come, or without one, it can be done today.
    expect(named(every('weekly', '2026-12-21', { time: '18:00', weeklyDays: [1] }))).toContain('Today');
    expect(named(every('weekly', '2026-12-21', { weeklyDays: [1] }))).toContain('Today');
  });

  it('do not offer a weekend to a rhythm of weekdays', () => {
    expect(named(every('weekdays', '2026-12-01'))).toEqual(['Tomorrow', 'Monday']);
  });
});

describe('where something stands', () => {
  it('is the day it is due, was due, or comes next', () => {
    expect(placeOf(null, NOW)).toEqual({ day: null, late: false });
    expect(placeOf(once(TOMORROW), NOW)).toEqual({ day: TOMORROW, late: false });
    expect(placeOf(once(YESTERDAY), NOW)).toEqual({ day: YESTERDAY, late: true });
    expect(placeOf(once(TODAY, '08:00'), NOW)).toEqual({ day: TODAY, late: true });
    expect(placeOf(every('weekly', '2026-12-01', { weeklyDays: [6] }), NOW)).toEqual({ day: '2026-12-19', late: true });
    expect(placeOf(every('monthly', TOMORROW), NOW)).toEqual({ day: TOMORROW, late: false });
  });
});

describe('putting it on another day', () => {
  it('gives a day to something that had none, in the shape the app has always saved', () => {
    expect(withDay(null, TOMORROW, NOW)).toEqual({ ...createEmptySchedule(), date: TOMORROW });
  });

  it('keeps the time, and changes nothing it was given', () => {
    const before = Object.freeze(once(YESTERDAY, '17:00'));
    expect(withDay(before, TOMORROW, NOW)).toEqual(once(TOMORROW, '17:00'));
    expect(withDay(before, TODAY, NOW)).toEqual(once(TODAY, '17:00'));
  });

  it('drops a time that is over when it goes to today, or it would be late again at once', () => {
    expect(withDay(once(YESTERDAY, '08:00'), TODAY, NOW)).toEqual(once(TODAY));
    expect(withDay(once(TODAY, '09:40'), TODAY, NOW).time).toBeNull();
    expect(withDay(once(TODAY, '09:41'), TODAY, NOW).time).toBe('09:41');
    expect(withDay(once(YESTERDAY, '08:00'), TOMORROW, NOW).time).toBe('08:00');
  });

  it('never drops the time of a rhythm, because all its later turns need it', () => {
    const plants = every('daily', '2026-12-20', { time: '08:00' });
    expect(withDay(plants, TODAY, NOW)).toEqual({ ...plants, date: TODAY });
  });

  it('takes a weekly rhythm of one day along to the new weekday', () => {
    const mondays = every('weekly', '2026-12-21', { weeklyDays: [1] });
    expect(withDay(mondays, TOMORROW, NOW)).toEqual({ ...mondays, date: TOMORROW, weeklyDays: [4] });
    // Saved by an older version without its weekday: the day it began on counts.
    expect(withDay(every('weekly', '2026-12-21'), TOMORROW, NOW).weeklyDays).toEqual([4]);
  });

  it('moves only the turn that was moved when there are several in a week', () => {
    const twice = every('weekly', '2026-12-28', { weeklyDays: [1, 3], time: '18:00' });
    // It stands on this Wednesday? No: it begins on Monday the 28th, so Monday is what goes.
    expect(withDay(twice, '2026-12-31', NOW)).toEqual({ ...twice, date: '2026-12-31', weeklyDays: [3, 4] });
    // A day it has already: nothing about the rhythm changes.
    expect(withDay(twice, '2026-12-30', NOW)).toEqual({ ...twice, date: '2026-12-30' });
  });

  it('knows which turn is meant when the last one was missed', () => {
    const missed = every('weekly', '2026-12-14', { weeklyDays: [1, 6] });
    expect(placeOf(missed, NOW).day).toBe('2026-12-21');
    expect(withDay(missed, TOMORROW, NOW).weeklyDays).toEqual([4, 6]);
  });

  it('puts weekdays that were given a Saturday on the Monday after it', () => {
    expect(withDay(every('weekdays', TOMORROW), SATURDAY, NOW).date).toBe(MONDAY);
    expect(withDay(every('weekdays', TOMORROW), MONDAY, NOW).date).toBe(MONDAY);
  });

  it('lets every other rhythm begin on exactly the day that was pressed', () => {
    const rhythms = [
      every('daily', TODAY),
      every('monthly', TODAY),
      every('yearly', TODAY),
      ...(['days', 'weeks', 'months', 'years'] as const).map((customUnit) => every('custom', TODAY, { customEvery: 3, customUnit }))
    ];
    for (const rhythm of rhythms) {
      const next = withDay(rhythm, '2027-01-31', NOW);
      expect(next).toEqual({ ...rhythm, date: '2027-01-31' });
      expect(occursOnDate(next, new Date(2027, 0, 31))).toBe(true);
    }
  });

  it('lets a monthly one that is meant for the 31st go, once it gets another day', () => {
    const kept = every('monthly', '2027-02-28', { monthDay: { day: 31, date: '2027-02-28' } });
    const next = withDay(kept, '2027-02-15', NOW);
    expect(occursOnDate(next, new Date(2027, 2, 15))).toBe(true);
    expect(occursOnDate(next, new Date(2027, 2, 31))).toBe(false);
    // And put on the 31st of a month it stays on the last day of the short ones.
    const last = withDay(kept, '2027-01-31', NOW);
    expect(occursOnDate(last, new Date(2027, 1, 28))).toBe(true);
    expect(occursOnDate(last, new Date(2027, 2, 31))).toBe(true);
  });

  it('works again for something that was saved damaged', () => {
    const damaged = ['tomorrow', 7, {}, { frequency: 'daily', date: '2026-01-05', time: '08:00' }, { date: 20261223 }];
    for (const one of damaged) {
      const next = withDay(one as never, TOMORROW, NOW);
      expect(next.date).toBe(TOMORROW);
      expect(occursOnDate(next, new Date(2026, 11, 24))).toBe(true);
      expect(() => daysToOffer(one as never, NOW)).not.toThrow();
    }
  });
});
