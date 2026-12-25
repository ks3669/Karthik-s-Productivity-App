import { describe, expect, it } from 'vitest';
import {
  daysToOffer,
  placeOf,
  quickDays,
  weekdaysOf,
  withDay,
  withInterval,
  withRepeat,
  withTime,
  withWeekday
} from './choosing';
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

const REPEATS: RepeatFrequency[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'];

describe('choosing a time', () => {
  it('means today for something without a day, and tomorrow when that time is over', () => {
    expect(withTime(null, '18:00', NOW)).toEqual({ ...createEmptySchedule(), date: TODAY, time: '18:00' });
    expect(withTime(null, '09:00', NOW)).toMatchObject({ date: TOMORROW, time: '09:00' });
    expect(withTime(null, '09:40', NOW).date).toBe(TOMORROW);
    expect(withTime(every('yearly', null), '18:00', NOW).date).toBe(TODAY);
  });

  it('brings a late one back, so that it is not late again at once', () => {
    expect(withTime(once(YESTERDAY, '17:00'), '18:00', NOW)).toEqual(once(TODAY, '18:00'));
    expect(withTime(once(YESTERDAY), '09:00', NOW)).toEqual(once(TOMORROW, '09:00'));
    expect(withTime(once(TODAY, '08:00'), '09:00', NOW)).toEqual(once(TOMORROW, '09:00'));
  });

  it('changes nothing else for one that lies ahead, and changes nothing it was given', () => {
    const before = Object.freeze(once(SATURDAY, '17:00'));
    expect(withTime(before, '08:00', NOW)).toEqual(once(SATURDAY, '08:00'));
    expect(withTime(once(TODAY), '09:41', NOW)).toEqual(once(TODAY, '09:41'));
  });

  it('can be taken off again, and then the day stays', () => {
    expect(withTime(once(YESTERDAY, '17:00'), null, NOW)).toEqual(once(YESTERDAY));
    expect(withTime(every('daily', '2026-12-01', { time: '08:00' }), null, NOW)).toEqual(every('daily', '2026-12-01'));
    expect(withTime(once(null, '17:00'), null, NOW)).toEqual(once(null));
  });

  it('is only another time for a rhythm, which goes on with its next turn when that of today is over', () => {
    const plants = every('daily', '2026-12-20', { time: '20:00' });
    expect(withTime(plants, '18:00', NOW)).toEqual({ ...plants, time: '18:00' });
    expect(withTime(plants, '09:00', NOW)).toEqual({ ...plants, time: '09:00', date: TOMORROW });
    expect(withTime(every('daily', null), '09:00', NOW)).toEqual(every('daily', TOMORROW, { time: '09:00' }));
    const mondays = every('weekly', '2026-12-21', { weeklyDays: [1] });
    expect(withTime(mondays, '09:00', NOW)).toEqual({ ...mondays, time: '09:00' });
  });

  it('does not forget the 31st when it goes on', () => {
    const february = new Date(2027, 1, 28, 9, 40);
    const last = every('monthly', '2027-02-28', { monthDay: { day: 31, date: '2027-02-28' } });
    expect(withTime(last, '09:00', february)).toEqual(every('monthly', '2027-03-31', { time: '09:00' }));
  });
});

describe('choosing how often', () => {
  it('begins today for something without a day, or with the next turn when its time is over', () => {
    expect(withRepeat(null, 'daily', NOW)).toMatchObject({ date: TODAY, repeat: 'daily' });
    expect(withRepeat(null, 'weekly', NOW)).toMatchObject({ date: TODAY, weeklyDays: [3] });
    expect(withRepeat(once(null, '08:00'), 'daily', NOW).date).toBe(TOMORROW);
    expect(withRepeat(null, 'weekdays', new Date(2026, 11, 26)).date).toBe(MONDAY);
    expect(withRepeat(null, 'none', NOW)).toEqual(createEmptySchedule());
  });

  it('stays on the day it stands on, also when it stood there in another rhythm', () => {
    const starts = [YESTERDAY, TODAY, TOMORROW, SATURDAY, '2027-01-31', '2026-12-01', null];
    for (const repeat of REPEATS) {
      for (const date of starts) {
        for (const time of [null, '08:00', '18:00']) {
          const before = every(repeat, date, { time, weeklyDays: repeat === 'weekly' ? [1, 4] : [] });
          const was = placeOf(before, NOW);
          for (const other of REPEATS) {
            const is = placeOf(withRepeat(before, other, NOW), NOW);
            const said = `${JSON.stringify(before)} to ${other}`;
            if (was.day === null) continue;
            expect(is.day! >= was.day, said).toBe(true);
            // A late one can have a turn today that counts from now on, and a weekend has no weekdays.
            const movesOn = was.late || (other === 'weekdays' && [0, 6].includes(parseIsoDate(was.day).getDay()));
            if (!movesOn) expect(is.day, said).toBe(was.day);
          }
        }
      }
    }
  });

  it('leaves the saved start alone where it can, so that this does not count as moving it', () => {
    const daily = every('daily', '2026-12-01', { weeklyDays: [] });
    expect(withRepeat(daily, 'weekly', NOW)).toEqual({ ...daily, repeat: 'weekly', weeklyDays: [3] });
    expect(withRepeat(daily, 'weekdays', NOW).date).toBe('2026-12-01');
    expect(withRepeat(once(YESTERDAY), 'daily', NOW).date).toBe(YESTERDAY);
  });

  it('begins anew where the old start would throw it back', () => {
    // Daily since the 1st and monthly on the 1st are two different things.
    expect(withRepeat(every('daily', '2026-12-01'), 'monthly', NOW)).toEqual(every('monthly', TODAY));
    expect(withRepeat(every('daily', '2026-12-01'), 'none', NOW)).toEqual(once(TODAY));
    expect(withRepeat(every('daily', null), 'monthly', NOW).date).toBe(TODAY);
  });

  it('keeps the weekdays for somebody who comes back to weekly', () => {
    const twice = every('weekly', MONDAY, { weeklyDays: [1, 3] });
    expect(withRepeat(withRepeat(twice, 'none', NOW), 'weekly', NOW)).toEqual(twice);
    // On another weekday they are not meant any more.
    expect(withRepeat({ ...twice, repeat: 'none', date: SATURDAY }, 'weekly', NOW).weeklyDays).toEqual([6]);
  });

  it('changes nothing when it is pressed again', () => {
    for (const repeat of REPEATS) {
      const before = every(repeat, '2026-12-01', { weeklyDays: [1, 3], customEvery: 3, customUnit: 'weeks' });
      expect(withRepeat(before, repeat, NOW)).toEqual(before);
    }
  });

  it('says every 2 days first for a rhythm of its own, and keeps the number and the unit after that', () => {
    expect(withRepeat(once(TODAY), 'custom', NOW)).toEqual(every('custom', TODAY, { customEvery: 2, customUnit: 'days' }));
    const weeks = withInterval(withInterval(withRepeat(null, 'custom', NOW), { customEvery: 3 }, NOW), { customUnit: 'weeks' }, NOW);
    expect(weeks).toMatchObject({ date: TODAY, repeat: 'custom', customEvery: 3, customUnit: 'weeks' });
    // Every 2 days since Monday comes today. Every 3 days since Monday would not.
    const second = every('custom', '2026-12-21', { customEvery: 2, customUnit: 'days' });
    expect(withInterval(second, { customEvery: 3 }, NOW)).toEqual({ ...second, customEvery: 3, date: TODAY });
  });

  it('does not forget the 31st', () => {
    const kept = every('monthly', '2027-02-28', { monthDay: { day: 31, date: '2027-02-28' } });
    const twoMonths = { customEvery: 2, customUnit: 'months' as const };
    const other = withInterval(withRepeat(kept, 'custom', NOW), twoMonths, NOW);
    expect(occursOnDate(other, new Date(2027, 3, 30))).toBe(true);
    expect(occursOnDate(other, new Date(2027, 7, 31))).toBe(true);
    expect(withRepeat(withRepeat(kept, 'none', NOW), 'monthly', NOW)).toEqual(kept);
    // Late since the last day of November, so it begins anew there, and is still meant for the 31st.
    const late = every('monthly', '2026-08-31', twoMonths);
    const december = new Date(2026, 11, 2, 9, 40);
    const begun = withRepeat(late, 'custom', december);
    expect(placeOf(begun, december)).toEqual({ day: '2026-11-30', late: true });
    expect(occursOnDate(begun, new Date(2027, 0, 31))).toBe(true);
    expect(occursOnDate(begun, new Date(2027, 0, 30))).toBe(false);
  });
});

describe('the weekdays of a weekly rhythm', () => {
  it('can be more than one, and the last one stays', () => {
    const mondays = every('weekly', MONDAY, { weeklyDays: [1] });
    const both = withWeekday(mondays, 4, NOW);
    expect(both).toEqual({ ...mondays, weeklyDays: [1, 4] });
    expect(withWeekday(both, 4, NOW)).toEqual(mondays);
    expect(withWeekday(mondays, 1, NOW)).toEqual(mondays);
  });

  it('take it to the next one when the day it stands on is taken away', () => {
    const twice = every('weekly', MONDAY, { weeklyDays: [1, 3] });
    expect(withWeekday(twice, 1, NOW)).toEqual({ ...twice, date: '2026-12-30', weeklyDays: [3] });
    // It was missed on Tuesday. With Tuesday gone it is not late since a Monday before that.
    const missed = every('weekly', '2026-12-01', { weeklyDays: [1, 2] });
    expect(placeOf(missed, NOW)).toEqual({ day: YESTERDAY, late: true });
    expect(withWeekday(missed, 2, NOW)).toEqual({ ...missed, date: MONDAY, weeklyDays: [1] });
  });

  it('are the one of the first day when none was saved', () => {
    expect(weekdaysOf(every('weekly', TOMORROW, { weeklyDays: [] }))).toEqual([4]);
    expect(weekdaysOf(every('weekly', null))).toEqual([]);
    expect(weekdaysOf(every('weekly', TOMORROW, { weeklyDays: 'Mon' as never }))).toEqual([4]);
    expect(withWeekday(every('weekly', TOMORROW, { weeklyDays: [] }), 6, NOW)).toEqual(every('weekly', TOMORROW, { weeklyDays: [4, 6] }));
    expect(withWeekday(every('weekly', null), 6, NOW)).toEqual(every('weekly', SATURDAY, { weeklyDays: [6] }));
  });
});

describe('damaged entries', () => {
  it('can be given a time and a rhythm again', () => {
    for (const one of ['tomorrow', 7, {}, { frequency: 'daily', date: '2026-01-05', time: '08:00' }, { date: 'soon' }]) {
      expect(placeOf(withTime(one as never, '18:00', NOW), NOW)).toEqual({ day: TODAY, late: false });
      for (const repeat of REPEATS) expect(() => withRepeat(one as never, repeat, NOW)).not.toThrow();
      expect(() => withWeekday(one as never, 2, NOW)).not.toThrow();
    }
  });

  it('keep a rhythm that only a newer version of the app knows', () => {
    const newer = { date: TODAY, time: null, repeat: 'fullMoon' } as never;
    expect(withTime(newer, '18:00', NOW).repeat).toBe('fullMoon');
    expect(withDay(newer, TOMORROW, NOW)).toEqual({ date: TOMORROW, time: null, repeat: 'fullMoon' });
    expect(withRepeat(newer, 'daily', NOW)).toEqual(every('daily', TODAY));
  });
});
