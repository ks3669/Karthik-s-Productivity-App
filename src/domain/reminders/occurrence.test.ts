import { describe, expect, it } from 'vitest';
import {
  addDays,
  computeNextOccurrence,
  fallsOnSomeDay,
  lastOccurrenceBefore,
  nextOccurrenceAfter,
  occursOnDate,
  startOfDay
} from './occurrence';
import { toIsoDate } from './schedule';
import type { ReminderSchedule } from './types';

/** A local date from "YYYY-MM-DD" and an optional "HH:MM". */
function at(date: string, time = '00:00'): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
}

/** Saved data is not always the shape the app expects, so tests can hand over anything. */
const damaged = (value: unknown) => value as ReminderSchedule;

const iso = (date: Date | null) => (date ? toIsoDate(date) : null);

/** Runs `check` with the computer set to another time zone, then puts the old one back. */
function inTimeZone(zone: string, check: () => void) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    check();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** Every day from `from` up to and including `to`. */
function daysFrom(from: string, to: string): Date[] {
  const days: Date[] = [];
  for (let day = at(from); day <= at(to); day = addDays(day, 1)) days.push(day);
  return days;
}

/** One of every kind of schedule the pickers can save, plus the odd ones typing can produce. */
function everyKindOfSchedule(): ReminderSchedule[] {
  const schedules: ReminderSchedule[] = [];
  const starts = [null, '2026-01-31', '2026-03-08', '2026-06-15', '2028-02-29', '2026-12-31'];
  for (const date of starts) {
    for (const repeat of ['none', 'daily', 'weekdays', 'monthly', 'yearly'] as const) {
      schedules.push({ date, time: null, repeat });
    }
    for (const weeklyDays of [undefined, [], [1], [0, 6], [1, 3, 5]]) {
      schedules.push({ date, time: null, repeat: 'weekly', weeklyDays });
    }
    for (const customUnit of ['days', 'weeks', 'months', 'years'] as const) {
      for (const customEvery of [1, 2, 3, 5]) {
        schedules.push({ date, time: null, repeat: 'custom', customEvery, customUnit });
      }
    }
    schedules.push({ date, time: null, repeat: 'custom' });
  }
  return schedules;
}

describe('occursOnDate', () => {
  it('matches one-off scheduled dates only on that exact day', () => {
    const sched = { date: '2026-05-14', time: '10:00', repeat: 'none' as const };
    expect(occursOnDate(sched, new Date(2026, 4, 14))).toBe(true);
    expect(occursOnDate(sched, new Date(2026, 4, 15))).toBe(false);
  });

  it('respects weekday and custom multi-day intervals from anchor date', () => {
    const weekdaySched = { date: '2026-05-11', time: '09:00', repeat: 'weekdays' as const };
    // May 11, 2026 is Monday; May 16 is Saturday.
    expect(occursOnDate(weekdaySched, new Date(2026, 4, 11))).toBe(true);
    expect(occursOnDate(weekdaySched, new Date(2026, 4, 16))).toBe(false);

    const everyThreeDays = {
      date: '2026-05-01',
      time: '08:00',
      repeat: 'custom' as const,
      customEvery: 3,
      customUnit: 'days' as const
    };
    expect(occursOnDate(everyThreeDays, new Date(2026, 4, 1))).toBe(true);
    expect(occursOnDate(everyThreeDays, new Date(2026, 4, 3))).toBe(false);
    expect(occursOnDate(everyThreeDays, new Date(2026, 4, 4))).toBe(true);
    expect(occursOnDate(everyThreeDays, new Date(2026, 3, 28))).toBe(false);
  });

  it('matches yearly and custom monthly anchors cleanly', () => {
    const yearly = { date: '2025-11-20', time: '12:00', repeat: 'yearly' as const };
    expect(occursOnDate(yearly, new Date(2026, 10, 20))).toBe(true);
    expect(occursOnDate(yearly, new Date(2026, 10, 21))).toBe(false);

    const biMonthly = {
      date: '2026-01-15',
      time: '09:00',
      repeat: 'custom' as const,
      customEvery: 2,
      customUnit: 'months' as const
    };
    expect(occursOnDate(biMonthly, new Date(2026, 1, 15))).toBe(false);
    expect(occursOnDate(biMonthly, new Date(2026, 2, 15))).toBe(true);
  });

  it('looks at the calendar day only, right up to midnight', () => {
    const sched: ReminderSchedule = { date: '2026-05-14', time: '10:00', repeat: 'none' };
    expect(occursOnDate(sched, at('2026-05-13', '23:59'))).toBe(false);
    expect(occursOnDate(sched, at('2026-05-14', '00:00'))).toBe(true);
    expect(occursOnDate(sched, at('2026-05-14', '23:59'))).toBe(true);
    expect(occursOnDate(sched, at('2026-05-15', '00:00'))).toBe(false);
  });

  it('falls every day from the start date when it repeats daily', () => {
    const daily: ReminderSchedule = { date: '2026-05-10', time: null, repeat: 'daily' };
    expect(occursOnDate(daily, at('2026-05-09'))).toBe(false);
    expect(occursOnDate(daily, at('2026-05-10'))).toBe(true);
    expect(occursOnDate(daily, at('2026-05-11'))).toBe(true);
    expect(occursOnDate(daily, at('2031-02-03'))).toBe(true);
    expect(occursOnDate({ date: null, time: null, repeat: 'daily' }, at('2026-05-09'))).toBe(true);
  });

  it('skips Saturday and Sunday when it repeats on weekdays', () => {
    const weekdays: ReminderSchedule = { date: null, time: null, repeat: 'weekdays' };
    // Friday May 15, 2026, then the weekend, then Monday.
    expect(occursOnDate(weekdays, at('2026-05-15'))).toBe(true);
    expect(occursOnDate(weekdays, at('2026-05-16'))).toBe(false);
    expect(occursOnDate(weekdays, at('2026-05-17'))).toBe(false);
    expect(occursOnDate(weekdays, at('2026-05-18'))).toBe(true);
  });

  it('uses the chosen weekdays when it repeats weekly', () => {
    // Starts Wednesday May 13, 2026 and repeats on Mondays and Thursdays.
    const weekly: ReminderSchedule = { date: '2026-05-13', time: null, repeat: 'weekly', weeklyDays: [1, 4] };
    expect(occursOnDate(weekly, at('2026-05-11'))).toBe(false); // a Monday, but before the start
    expect(occursOnDate(weekly, at('2026-05-13'))).toBe(false); // the start day is not a chosen day
    expect(occursOnDate(weekly, at('2026-05-14'))).toBe(true);
    expect(occursOnDate(weekly, at('2026-05-18'))).toBe(true);
    expect(occursOnDate(weekly, at('2026-05-20'))).toBe(false);
  });

  it('repeats on the weekday of the start date when no weekdays are chosen', () => {
    // May 14, 2026 is a Thursday.
    const weekly: ReminderSchedule = { date: '2026-05-14', time: null, repeat: 'weekly', weeklyDays: [] };
    expect(occursOnDate(weekly, at('2026-05-14'))).toBe(true);
    expect(occursOnDate(weekly, at('2026-05-20'))).toBe(false);
    expect(occursOnDate(weekly, at('2026-05-21'))).toBe(true);

    const noStart: ReminderSchedule = { date: null, time: null, repeat: 'weekly' };
    expect(daysFrom('2026-05-10', '2026-05-16').some((day) => occursOnDate(noStart, day))).toBe(false);
  });

  it('repeats on the same day number when it repeats monthly', () => {
    const monthly: ReminderSchedule = { date: '2026-01-15', time: null, repeat: 'monthly' };
    expect(occursOnDate(monthly, at('2026-02-14'))).toBe(false);
    expect(occursOnDate(monthly, at('2026-02-15'))).toBe(true);
    expect(occursOnDate(monthly, at('2027-03-15'))).toBe(true);

    // Without a start date it falls on the 1st.
    const noStart: ReminderSchedule = { date: null, time: null, repeat: 'monthly' };
    expect(occursOnDate(noStart, at('2026-06-01'))).toBe(true);
    expect(occursOnDate(noStart, at('2026-06-02'))).toBe(false);
  });

  it('skips the shorter months when it repeats monthly on the 31st', () => {
    const monthly: ReminderSchedule = { date: '2026-01-31', time: null, repeat: 'monthly' };
    const hits = daysFrom('2026-01-31', '2026-07-31').filter((day) => occursOnDate(monthly, day));
    expect(hits.map(iso)).toEqual(['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31']);
  });

  it('repeats on the same day each year, and never without a start date', () => {
    const yearly: ReminderSchedule = { date: '2025-11-20', time: null, repeat: 'yearly' };
    expect(occursOnDate(yearly, at('2024-11-20'))).toBe(false);
    expect(occursOnDate(yearly, at('2025-11-20'))).toBe(true);
    expect(occursOnDate(yearly, at('2030-11-20'))).toBe(true);
    expect(occursOnDate(yearly, at('2030-10-20'))).toBe(false);

    const noStart: ReminderSchedule = { date: null, time: null, repeat: 'yearly' };
    expect(daysFrom('2026-01-01', '2026-12-31').some((day) => occursOnDate(noStart, day))).toBe(false);
  });

  it('falls only in leap years when it repeats yearly on February 29', () => {
    const leapDay: ReminderSchedule = { date: '2024-02-29', time: null, repeat: 'yearly' };
    const hits = daysFrom('2024-02-29', '2032-12-31').filter((day) => occursOnDate(leapDay, day));
    expect(hits.map(iso)).toEqual(['2024-02-29', '2028-02-29', '2032-02-29']);
  });

  it('counts weeks, months and years from the start date for a custom repeat', () => {
    // May 4, 2026 is a Monday.
    const everyTwoWeeks: ReminderSchedule = {
      date: '2026-05-04',
      time: null,
      repeat: 'custom',
      customEvery: 2,
      customUnit: 'weeks'
    };
    expect(occursOnDate(everyTwoWeeks, at('2026-05-11'))).toBe(false);
    expect(occursOnDate(everyTwoWeeks, at('2026-05-18'))).toBe(true);
    expect(occursOnDate(everyTwoWeeks, at('2026-05-19'))).toBe(false);
    expect(occursOnDate(everyTwoWeeks, at('2026-06-01'))).toBe(true);

    const everyTwoMonths: ReminderSchedule = { ...everyTwoWeeks, date: '2026-01-15', customUnit: 'months' };
    expect(occursOnDate(everyTwoMonths, at('2026-12-15'))).toBe(false);
    expect(occursOnDate(everyTwoMonths, at('2027-01-15'))).toBe(true);

    const everyTwoYears: ReminderSchedule = { ...everyTwoWeeks, date: '2024-06-10', customUnit: 'years' };
    expect(occursOnDate(everyTwoYears, at('2025-06-10'))).toBe(false);
    expect(occursOnDate(everyTwoYears, at('2026-06-10'))).toBe(true);
    expect(occursOnDate(everyTwoYears, at('2026-06-11'))).toBe(false);
  });

  it('treats a custom repeat with nothing filled in as every day, and needs a start date', () => {
    const bare: ReminderSchedule = { date: '2026-05-01', time: null, repeat: 'custom' };
    expect(occursOnDate(bare, at('2026-05-01'))).toBe(true);
    expect(occursOnDate(bare, at('2026-05-02'))).toBe(true);
    expect(occursOnDate({ ...bare, date: null }, at('2026-05-02'))).toBe(false);
  });

  it('never falls on a day before the start date, whatever the repeat', () => {
    for (const schedule of everyKindOfSchedule()) {
      if (!schedule.date) continue;
      const start = at(schedule.date);
      for (const daysBefore of [1, 2, 7, 31, 366]) {
        expect(occursOnDate(schedule, addDays(start, -daysBefore)), JSON.stringify(schedule)).toBe(false);
      }
    }
  });

  it('counts calendar days, not hours, across a clock change', () => {
    inTimeZone('America/New_York', () => {
      // Clocks go forward on March 8, 2026 and back on November 1, 2026 in New York.
      expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(240);
      expect(new Date(2026, 0, 1, 12).getTimezoneOffset()).toBe(300);

      const everyTwoDays: ReminderSchedule = {
        date: '2026-03-05',
        time: null,
        repeat: 'custom',
        customEvery: 2,
        customUnit: 'days'
      };
      const spring = daysFrom('2026-03-05', '2026-03-12').filter((day) => occursOnDate(everyTwoDays, day));
      expect(spring.map(iso)).toEqual(['2026-03-05', '2026-03-07', '2026-03-09', '2026-03-11']);

      const autumn = { ...everyTwoDays, date: '2026-10-29' };
      const hits = daysFrom('2026-10-29', '2026-11-05').filter((day) => occursOnDate(autumn, day));
      expect(hits.map(iso)).toEqual(['2026-10-29', '2026-10-31', '2026-11-02', '2026-11-04']);

      // Late on the short day and early on the long day still count as those days.
      expect(occursOnDate(everyTwoDays, at('2026-03-09', '23:30'))).toBe(true);
      expect(occursOnDate(autumn, at('2026-11-02', '00:30'))).toBe(true);
    });
  });

  it('gives the same answers east of Greenwich, where local midnight is the day before in UTC', () => {
    inTimeZone('Asia/Kolkata', () => {
      expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(-330);
      const sched: ReminderSchedule = { date: '2026-05-14', time: null, repeat: 'none' };
      expect(occursOnDate(sched, at('2026-05-14', '00:10'))).toBe(true);
      expect(occursOnDate(sched, at('2026-05-13', '23:50'))).toBe(false);
      const weekly: ReminderSchedule = { date: '2026-05-14', time: null, repeat: 'weekly' };
      expect(occursOnDate(weekly, at('2026-05-21', '00:10'))).toBe(true);
    });
  });
});

describe('occursOnDate with damaged data', () => {
  const anyDay = at('2026-05-10');

  it('answers no, without failing, when the schedule is not a schedule', () => {
    const junk = [null, undefined, 'tomorrow', 42, true, [], {}, { repeat: 'hourly' }, { date: '2026-05-10' }];
    for (const value of junk) {
      expect(occursOnDate(damaged(value), anyDay), JSON.stringify(value)).toBe(false);
    }
  });

  it('answers no when the date is not text', () => {
    for (const date of [20260510, true, {}, ['2026-05-10']]) {
      for (const repeat of ['none', 'daily', 'weekly', 'monthly', 'yearly', 'custom']) {
        expect(occursOnDate(damaged({ date, time: null, repeat }), anyDay), `${String(date)} ${repeat}`).toBe(
          false
        );
      }
    }
  });

  it('answers no when the day asked about is not a real date', () => {
    const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
    for (const day of [new Date(Number.NaN), '2026-05-10', null, undefined, 1778389200000]) {
      expect(occursOnDate(daily, day as Date)).toBe(false);
    }
  });

  it('never matches a one-off date that is not a real calendar day', () => {
    for (const date of ['garbage', '2026-02-30', '2026-13-01', '2026-5-9', '2026-05-10T09:00', ' ']) {
      const sched: ReminderSchedule = { date, time: null, repeat: 'none' };
      const hits = daysFrom('2026-01-01', '2027-03-31').filter((day) => occursOnDate(sched, day));
      expect(hits.map(iso), date).toEqual([]);
    }
  });

  it('keeps the answers the alerts have always given for a repeat whose start date cannot be read', () => {
    // The start date is ignored where the repeat does not need one, and nothing falls where it does.
    const unreadable = (repeat: ReminderSchedule['repeat']): ReminderSchedule => ({
      date: 'garbage',
      time: null,
      repeat
    });
    expect(occursOnDate(unreadable('daily'), anyDay)).toBe(true);
    expect(occursOnDate(unreadable('weekdays'), at('2026-05-11'))).toBe(true);
    for (const repeat of ['weekly', 'monthly', 'yearly', 'custom'] as const) {
      const hits = daysFrom('2026-01-01', '2026-12-31').filter((day) => occursOnDate(unreadable(repeat), day));
      expect(hits, repeat).toEqual([]);
    }
  });

  it('keeps reading a repeat start past the end of its month as the days after it, as the alerts always have', () => {
    // "February 30" is read as March 2, two days after February 28.
    const yearly: ReminderSchedule = { date: '2026-02-30', time: null, repeat: 'yearly' };
    const hits = daysFrom('2026-01-01', '2027-12-31').filter((day) => occursOnDate(yearly, day));
    expect(hits.map(iso)).toEqual(['2026-03-02', '2027-03-02']);
  });

  it('treats weekdays that are not a list as none chosen', () => {
    // May 14, 2026 is a Thursday, so with no chosen days it repeats on Thursdays.
    for (const weeklyDays of ['135', { length: 2 }, 3, null, true]) {
      const sched = damaged({ date: '2026-05-14', time: null, repeat: 'weekly', weeklyDays });
      expect(occursOnDate(sched, at('2026-05-21')), JSON.stringify(weeklyDays)).toBe(true);
      expect(occursOnDate(sched, at('2026-05-18')), JSON.stringify(weeklyDays)).toBe(false);
    }
  });

  it('ignores chosen weekdays that are not day numbers', () => {
    const sched = damaged({ date: null, time: null, repeat: 'weekly', weeklyDays: ['1', 9, null] });
    expect(daysFrom('2026-05-10', '2026-05-16').some((day) => occursOnDate(sched, day))).toBe(false);
  });

  it('reads a custom repeat count that is zero, negative or missing as every 1', () => {
    for (const customEvery of [0, -5, Number.NaN, null, undefined]) {
      const sched = damaged({ date: '2026-05-01', time: null, repeat: 'custom', customEvery, customUnit: 'days' });
      expect(occursOnDate(sched, at('2026-05-02')), String(customEvery)).toBe(true);
    }
  });

  it('never falls when the custom repeat count or unit makes no sense', () => {
    const cases = [
      { customEvery: 'often', customUnit: 'days' },
      { customEvery: {}, customUnit: 'weeks' },
      { customEvery: 2, customUnit: 'fortnights' }
    ];
    for (const extra of cases) {
      const sched = damaged({ date: '2026-05-01', time: null, repeat: 'custom', ...extra });
      const hits = daysFrom('2026-05-01', '2026-08-31').filter((day) => occursOnDate(sched, day));
      expect(hits, JSON.stringify(extra)).toEqual([]);
    }
  });
});

describe('fallsOnSomeDay', () => {
  it('is true for any schedule that lands on a real day', () => {
    const landing: ReminderSchedule[] = [
      { date: '2026-05-14', time: null, repeat: 'none' },
      { date: null, time: null, repeat: 'daily' },
      { date: null, time: '09:00', repeat: 'weekdays' },
      { date: null, time: null, repeat: 'weekly', weeklyDays: [2] },
      { date: '2026-05-14', time: null, repeat: 'weekly' },
      { date: null, time: null, repeat: 'monthly' },
      { date: '2028-02-29', time: null, repeat: 'yearly' },
      { date: '2026-05-14', time: null, repeat: 'custom', customEvery: 3, customUnit: 'weeks' }
    ];
    for (const schedule of landing) expect(fallsOnSomeDay(schedule), JSON.stringify(schedule)).toBe(true);
  });

  it('is false when nothing places the reminder on a day', () => {
    const undated = [
      null,
      undefined,
      'tomorrow',
      {},
      { date: null, time: null, repeat: 'none' },
      { date: null, time: '15:00', repeat: 'none' }, // a time with no day
      { date: 'garbage', time: null, repeat: 'none' },
      { date: '2026-02-30', time: null, repeat: 'none' },
      { date: 'NaN-NaN-NaN', time: null, repeat: 'none' },
      { date: 20260514, time: null, repeat: 'daily' },
      { date: null, time: null, repeat: 'weekly' }, // "every week" typed with no day
      { date: null, time: null, repeat: 'weekly', weeklyDays: [] },
      { date: null, time: null, repeat: 'weekly', weeklyDays: [9] },
      { date: 'garbage', time: null, repeat: 'monthly' },
      { date: null, time: null, repeat: 'yearly' }, // "every year" typed with no day
      { date: null, time: null, repeat: 'custom', customEvery: 2, customUnit: 'days' },
      { date: '2026-05-14', time: null, repeat: 'custom', customEvery: 2, customUnit: 'fortnights' },
      { date: '2026-05-14', time: null, repeat: 'custom', customEvery: 'often', customUnit: 'days' },
      { date: '2026-05-14', time: null, repeat: 'hourly' }
    ];
    for (const schedule of undated) {
      expect(fallsOnSomeDay(damaged(schedule)), JSON.stringify(schedule)).toBe(false);
    }
  });

  it('agrees with a day-by-day search', () => {
    // Every start date used here lies inside these years, so a schedule that ever falls, falls here.
    const days = daysFrom('2026-01-01', '2030-12-31');
    const odd = [
      { date: 'garbage', time: null, repeat: 'daily' },
      { date: 'garbage', time: null, repeat: 'weekly' },
      { date: '2026-02-30', time: null, repeat: 'none' },
      { date: null, time: null, repeat: 'weekly', weeklyDays: [9] },
      { date: '2026-06-15', time: null, repeat: 'custom', customEvery: 2, customUnit: 'fortnights' }
    ].map(damaged);
    for (const schedule of [...everyKindOfSchedule(), ...odd]) {
      const found = days.some((day) => occursOnDate(schedule, day));
      expect(fallsOnSomeDay(schedule), JSON.stringify(schedule)).toBe(found);
    }
  });
});

describe('nextOccurrenceAfter', () => {
  it('finds the next day for each kind of repeat', () => {
    const next = (schedule: ReminderSchedule, after: string) => iso(nextOccurrenceAfter(schedule, at(after)));
    // May 15, 2026 is a Friday.
    expect(next({ date: null, time: null, repeat: 'daily' }, '2026-05-15')).toBe('2026-05-16');
    expect(next({ date: null, time: null, repeat: 'weekdays' }, '2026-05-15')).toBe('2026-05-18');
    expect(next({ date: null, time: null, repeat: 'weekly', weeklyDays: [0, 3] }, '2026-05-15')).toBe('2026-05-17');
    expect(next({ date: '2026-05-15', time: null, repeat: 'weekly' }, '2026-05-15')).toBe('2026-05-22');
    expect(next({ date: '2026-01-15', time: null, repeat: 'monthly' }, '2026-05-15')).toBe('2026-06-15');
    expect(next({ date: '2025-11-20', time: null, repeat: 'yearly' }, '2026-05-15')).toBe('2026-11-20');
  });

  it('starts at the start date when that is still ahead', () => {
    const daily: ReminderSchedule = { date: '2026-06-10', time: null, repeat: 'daily' };
    expect(iso(nextOccurrenceAfter(daily, at('2026-06-01')))).toBe('2026-06-10');
    expect(iso(nextOccurrenceAfter(daily, at('2026-06-10')))).toBe('2026-06-11');

    // Starts Wednesday June 10, 2026 but repeats on Mondays.
    const mondays: ReminderSchedule = { date: '2026-06-10', time: null, repeat: 'weekly', weeklyDays: [1] };
    expect(iso(nextOccurrenceAfter(mondays, at('2026-06-01')))).toBe('2026-06-15');
  });

  it('gives a one-off reminder its own day while that is ahead, and nothing after it', () => {
    const once: ReminderSchedule = { date: '2026-06-10', time: null, repeat: 'none' };
    expect(iso(nextOccurrenceAfter(once, at('2026-06-09', '23:59')))).toBe('2026-06-10');
    expect(nextOccurrenceAfter(once, at('2026-06-10'))).toBeNull();
    expect(nextOccurrenceAfter(once, at('2026-06-11'))).toBeNull();
  });

  it('ignores the time of day it is asked at', () => {
    const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
    expect(iso(nextOccurrenceAfter(daily, at('2026-05-15', '23:59')))).toBe('2026-05-16');
    expect(iso(nextOccurrenceAfter(daily, at('2026-05-16', '00:00')))).toBe('2026-05-17');
  });

  it('gives nothing for a schedule with no day, damaged data or a broken clock', () => {
    const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
    expect(nextOccurrenceAfter(null, at('2026-05-15'))).toBeNull();
    expect(nextOccurrenceAfter(damaged('daily'), at('2026-05-15'))).toBeNull();
    expect(nextOccurrenceAfter({ date: null, time: null, repeat: 'yearly' }, at('2026-05-15'))).toBeNull();
    expect(nextOccurrenceAfter(daily, new Date(Number.NaN))).toBeNull();
  });

  it('stops looking after 100 years', () => {
    const rare: ReminderSchedule = {
      date: '2026-01-01',
      time: null,
      repeat: 'custom',
      customEvery: 200,
      customUnit: 'years'
    };
    expect(iso(nextOccurrenceAfter(rare, at('2025-06-01')))).toBe('2026-01-01');
    expect(nextOccurrenceAfter(rare, at('2026-01-01'))).toBeNull();
    expect(iso(nextOccurrenceAfter({ ...rare, customEvery: 100 }, at('2026-01-01')))).toBe('2126-01-01');
  });

  it('agrees with a day-by-day search, and always lands on a day the schedule falls on', () => {
    // Long enough to reach the rarest one here: every 5 years from February 29, 2028 is next in 2048.
    const days = daysFrom('2025-12-31', '2050-12-31');
    for (const schedule of everyKindOfSchedule()) {
      for (const after of ['2025-12-31', '2026-01-31', '2026-06-15', '2028-02-29']) {
        const afterDay = at(after);
        const found = days.find((day) => day > afterDay && occursOnDate(schedule, day));
        const label = `${JSON.stringify(schedule)} after ${after}`;
        expect(iso(nextOccurrenceAfter(schedule, afterDay)), label).toBe(iso(found ?? null));
      }
    }
  });

  it('steps one calendar day at a time across a clock change', () => {
    inTimeZone('America/New_York', () => {
      expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(240);
      const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
      expect(iso(nextOccurrenceAfter(daily, at('2026-03-07', '23:30')))).toBe('2026-03-08');
      expect(iso(nextOccurrenceAfter(daily, at('2026-03-08', '03:30')))).toBe('2026-03-09');
      expect(iso(nextOccurrenceAfter(daily, at('2026-10-31', '23:30')))).toBe('2026-11-01');
      expect(iso(nextOccurrenceAfter(daily, at('2026-11-01', '01:30')))).toBe('2026-11-02');
    });
  });
});

describe('lastOccurrenceBefore', () => {
  const last = (schedule: ReminderSchedule, before: string) => iso(lastOccurrenceBefore(schedule, at(before)));

  it('finds the last day for each kind of repeat', () => {
    // May 15, 2026 is a Friday. May 18 is the Monday after.
    expect(last({ date: null, time: null, repeat: 'daily' }, '2026-05-15')).toBe('2026-05-14');
    expect(last({ date: null, time: null, repeat: 'weekdays' }, '2026-05-18')).toBe('2026-05-15');
    expect(last({ date: null, time: null, repeat: 'weekly', weeklyDays: [0, 3] }, '2026-05-15')).toBe('2026-05-13');
    expect(last({ date: '2026-05-01', time: null, repeat: 'weekly' }, '2026-05-15')).toBe('2026-05-08');
    expect(last({ date: '2026-01-15', time: null, repeat: 'monthly' }, '2026-05-15')).toBe('2026-04-15');
    expect(last({ date: '2025-11-20', time: null, repeat: 'yearly' }, '2026-05-15')).toBe('2025-11-20');
    expect(
      last({ date: '2026-05-01', time: null, repeat: 'custom', customEvery: 3, customUnit: 'days' }, '2026-05-15')
    ).toBe('2026-05-13');
  });

  it('gives the day a repeat was last due, not the day it began', () => {
    // Began on Monday November 2, 2026 and repeats every week. Asked on Wednesday December 23.
    expect(last({ date: '2026-11-02', time: '09:00', repeat: 'weekly' }, '2026-12-23')).toBe('2026-12-21');
    // Weekdays since the start of the month. Asked on Saturday December 26: Friday was the last.
    expect(last({ date: '2026-12-01', time: null, repeat: 'weekdays' }, '2026-12-26')).toBe('2026-12-25');
  });

  it('gives nothing until the schedule has fallen on a day', () => {
    const daily: ReminderSchedule = { date: '2026-06-10', time: null, repeat: 'daily' };
    expect(last(daily, '2026-06-01')).toBeNull();
    // The start day is not before itself.
    expect(last(daily, '2026-06-10')).toBeNull();
    expect(last(daily, '2026-06-11')).toBe('2026-06-10');

    // Starts Wednesday June 10, 2026 but repeats on Mondays, so its first day is June 15.
    const mondays: ReminderSchedule = { date: '2026-06-10', time: null, repeat: 'weekly', weeklyDays: [1] };
    expect(last(mondays, '2026-06-10')).toBeNull();
    expect(last(mondays, '2026-06-12')).toBeNull();
    expect(last(mondays, '2026-06-15')).toBeNull();
    expect(last(mondays, '2026-06-16')).toBe('2026-06-15');
    expect(last(mondays, '2026-06-22')).toBe('2026-06-15');
    expect(last(mondays, '2026-06-23')).toBe('2026-06-22');
  });

  it('gives a one-off reminder its own day once that has passed, and nothing before', () => {
    const once: ReminderSchedule = { date: '2026-06-10', time: null, repeat: 'none' };
    expect(last(once, '2026-06-09')).toBeNull();
    expect(last(once, '2026-06-10')).toBeNull();
    expect(lastOccurrenceBefore(once, at('2026-06-10', '23:59'))).toBeNull();
    expect(last(once, '2026-06-11')).toBe('2026-06-10');
    expect(last(once, '2030-01-01')).toBe('2026-06-10');
  });

  it('ignores the time of day it is asked at', () => {
    const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
    expect(iso(lastOccurrenceBefore(daily, at('2026-05-15', '00:00')))).toBe('2026-05-14');
    expect(iso(lastOccurrenceBefore(daily, at('2026-05-15', '23:59')))).toBe('2026-05-14');
  });

  it('skips the days a repeat skips', () => {
    // Monthly on the 31st: November has no 31st.
    expect(last({ date: '2026-01-31', time: null, repeat: 'monthly' }, '2026-12-23')).toBe('2026-10-31');
    // Yearly on February 29: only leap years have one.
    expect(last({ date: '2024-02-29', time: null, repeat: 'yearly' }, '2026-12-23')).toBe('2024-02-29');
    expect(last({ date: '2024-02-29', time: null, repeat: 'yearly' }, '2028-03-01')).toBe('2028-02-29');
  });

  it('gives nothing for a schedule with no day, damaged data or a broken clock', () => {
    const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
    expect(lastOccurrenceBefore(null, at('2026-05-15'))).toBeNull();
    expect(lastOccurrenceBefore(undefined, at('2026-05-15'))).toBeNull();
    expect(lastOccurrenceBefore(damaged('daily'), at('2026-05-15'))).toBeNull();
    expect(lastOccurrenceBefore(damaged({ date: 20260510, time: null, repeat: 'none' }), at('2026-05-15'))).toBeNull();
    expect(lastOccurrenceBefore({ date: null, time: null, repeat: 'yearly' }, at('2026-05-15'))).toBeNull();
    expect(lastOccurrenceBefore({ date: '2026-02-30', time: null, repeat: 'none' }, at('2026-05-15'))).toBeNull();
    expect(lastOccurrenceBefore(daily, new Date(Number.NaN))).toBeNull();
  });

  it('never looks further back than the start date, or than 100 years', () => {
    const rare: ReminderSchedule = {
      date: '1950-01-01',
      time: null,
      repeat: 'custom',
      customEvery: 200,
      customUnit: 'years'
    };
    // Its only day so far is its first one.
    expect(last(rare, '2026-01-01')).toBe('1950-01-01');
    expect(last({ ...rare, date: '1900-01-01' }, '2026-01-01')).toBeNull();
  });

  it('agrees with a day-by-day search, and always lands on a day the schedule falls on', () => {
    // Starts a year before any date asked about, so a schedule with no start date has a day in reach.
    const newestFirst = daysFrom('2025-01-01', '2031-01-01').reverse();
    for (const schedule of everyKindOfSchedule()) {
      for (const before of ['2026-01-01', '2026-01-31', '2026-06-15', '2028-02-29', '2028-03-01', '2030-12-31']) {
        const beforeDay = at(before);
        const found = newestFirst.find((day) => day < beforeDay && occursOnDate(schedule, day));
        const label = `${JSON.stringify(schedule)} before ${before}`;
        expect(iso(lastOccurrenceBefore(schedule, beforeDay)), label).toBe(iso(found ?? null));
      }
    }
  });

  it('finds again the day that nextOccurrenceAfter found', () => {
    for (const schedule of everyKindOfSchedule()) {
      for (const from of ['2025-12-31', '2026-06-15', '2028-02-29']) {
        const next = nextOccurrenceAfter(schedule, at(from));
        if (!next) continue;
        const label = `${JSON.stringify(schedule)} from ${from}`;
        expect(iso(lastOccurrenceBefore(schedule, addDays(next, 1))), label).toBe(iso(next));
      }
    }
  });

  it('steps one calendar day at a time across a clock change', () => {
    inTimeZone('America/New_York', () => {
      expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(240);
      const daily: ReminderSchedule = { date: null, time: null, repeat: 'daily' };
      expect(iso(lastOccurrenceBefore(daily, at('2026-03-09', '00:30')))).toBe('2026-03-08');
      expect(iso(lastOccurrenceBefore(daily, at('2026-03-08', '03:30')))).toBe('2026-03-07');
      expect(iso(lastOccurrenceBefore(daily, at('2026-11-02', '00:30')))).toBe('2026-11-01');
      expect(iso(lastOccurrenceBefore(daily, at('2026-11-01', '01:30')))).toBe('2026-10-31');
    });
  });
});

describe('computeNextOccurrence', () => {
  const today = at('2026-12-23', '10:15');
  const nextDate = (schedule: ReminderSchedule) => computeNextOccurrence(schedule, today)?.date ?? null;

  it('moves each kind of repeat on to its next day', () => {
    // May 15, 2026 is a Friday.
    expect(nextDate({ date: '2026-05-15', time: null, repeat: 'daily' })).toBe('2026-05-16');
    expect(nextDate({ date: '2026-05-15', time: null, repeat: 'weekdays' })).toBe('2026-05-18');
    expect(nextDate({ date: '2026-05-15', time: null, repeat: 'weekly' })).toBe('2026-05-22');
    expect(nextDate({ date: '2026-05-15', time: null, repeat: 'weekly', weeklyDays: [1, 3] })).toBe('2026-05-18');
    expect(nextDate({ date: '2026-05-15', time: null, repeat: 'monthly' })).toBe('2026-06-15');
    expect(nextDate({ date: '2026-05-15', time: null, repeat: 'yearly' })).toBe('2027-05-15');
  });

  it('moves a custom repeat on by its own count', () => {
    const custom = (customEvery: number, customUnit: ReminderSchedule['customUnit']): ReminderSchedule => ({
      date: '2026-05-15',
      time: null,
      repeat: 'custom',
      customEvery,
      customUnit
    });
    expect(nextDate(custom(3, 'days'))).toBe('2026-05-18');
    expect(nextDate(custom(2, 'weeks'))).toBe('2026-05-29');
    expect(nextDate(custom(4, 'months'))).toBe('2026-09-15');
    expect(nextDate(custom(5, 'years'))).toBe('2031-05-15');
  });

  it('keeps a monthly reminder on its day number instead of sliding into the next month', () => {
    // The 31st after January is March 31. Plain date sums used to give March 3.
    expect(nextDate({ date: '2026-01-31', time: null, repeat: 'monthly' })).toBe('2026-03-31');
    expect(nextDate({ date: '2026-03-31', time: null, repeat: 'monthly' })).toBe('2026-05-31');
    expect(nextDate({ date: '2027-01-30', time: null, repeat: 'monthly' })).toBe('2027-03-30');
    expect(nextDate({ date: '2028-01-30', time: null, repeat: 'monthly' })).toBe('2028-03-30');
    expect(nextDate({ date: '2028-01-29', time: null, repeat: 'monthly' })).toBe('2028-02-29');
    expect(
      nextDate({ date: '2026-12-31', time: null, repeat: 'custom', customEvery: 2, customUnit: 'months' })
    ).toBe('2027-08-31');
  });

  it('keeps a February 29 reminder on February 29', () => {
    expect(nextDate({ date: '2028-02-29', time: null, repeat: 'yearly' })).toBe('2032-02-29');
    expect(
      nextDate({ date: '2028-02-29', time: null, repeat: 'custom', customEvery: 1, customUnit: 'years' })
    ).toBe('2032-02-29');
  });

  it('lands on the same day number next month for every day that all months have', () => {
    for (let month = 0; month < 24; month += 1) {
      for (let dayOfMonth = 1; dayOfMonth <= 28; dayOfMonth += 1) {
        const start = new Date(2026, month, dayOfMonth);
        const expected = new Date(2026, month + 1, dayOfMonth);
        expect(nextDate({ date: toIsoDate(start), time: null, repeat: 'monthly' })).toBe(toIsoDate(expected));
      }
    }
  });

  it('counts from today when there is no start date', () => {
    // Today is Wednesday December 23, 2026.
    expect(nextDate({ date: null, time: null, repeat: 'daily' })).toBe('2026-12-24');
    expect(nextDate({ date: null, time: null, repeat: 'weekly' })).toBe('2026-12-30');
    expect(nextDate({ date: null, time: null, repeat: 'weekly', weeklyDays: [5] })).toBe('2026-12-25');
    expect(nextDate({ date: null, time: null, repeat: 'monthly' })).toBe('2027-01-23');
    expect(nextDate({ date: null, time: null, repeat: 'yearly' })).toBe('2027-12-23');
    expect(
      nextDate({ date: null, time: null, repeat: 'custom', customEvery: 2, customUnit: 'weeks' })
    ).toBe('2027-01-06');
  });

  it('counts from today, and saves a real date, when the start date cannot be read', () => {
    for (const date of ['garbage', 20260515, {}, '']) {
      const next = computeNextOccurrence(damaged({ date, time: '08:00', repeat: 'daily' }), today);
      expect(next?.date, String(date)).toBe('2026-12-24');
    }
  });

  it('keeps everything else about the schedule and leaves the one it was given alone', () => {
    const schedule: ReminderSchedule = {
      date: '2026-05-15',
      time: '08:30',
      repeat: 'weekly',
      weeklyDays: [1, 5],
      customEvery: 2,
      customUnit: 'days'
    };
    const copy = structuredClone(schedule);
    expect(computeNextOccurrence(schedule, today)).toEqual({ ...schedule, date: '2026-05-18' });
    expect(schedule).toEqual(copy);
  });

  it('gives nothing back when there is no next day to move to', () => {
    const once: ReminderSchedule = { date: '2026-05-15', time: null, repeat: 'none' };
    expect(computeNextOccurrence(once, today)).toBeNull();
    const noChosenDay = damaged({ date: '2026-05-15', time: null, repeat: 'weekly', weeklyDays: [9] });
    expect(computeNextOccurrence(noChosenDay, today)).toBeNull();
  });

  it('gives nothing back when the next day is further off than the search looks', () => {
    const everyYears = (customEvery: number): ReminderSchedule => ({
      date: '2026-01-28',
      time: null,
      repeat: 'custom',
      customEvery,
      customUnit: 'years'
    });
    // The search looks 100 years ahead. A day 100 years on is found, one 101 years on is not.
    expect(nextDate(everyYears(100))).toBe('2126-01-28');
    expect(computeNextOccurrence(everyYears(101), today)).toBeNull();
  });
});

describe('startOfDay and addDays', () => {
  it('drops the time of day', () => {
    expect(startOfDay(at('2026-05-15', '23:59')).getTime()).toBe(at('2026-05-15').getTime());
  });

  it('steps over month ends, year ends and leap days', () => {
    expect(iso(addDays(at('2026-01-31'), 1))).toBe('2026-02-01');
    expect(iso(addDays(at('2026-12-31', '18:00'), 1))).toBe('2027-01-01');
    expect(iso(addDays(at('2028-02-28'), 1))).toBe('2028-02-29');
    expect(iso(addDays(at('2026-03-01'), -1))).toBe('2026-02-28');
    expect(addDays(at('2026-12-31', '18:00'), 1).getHours()).toBe(0);
  });
});
