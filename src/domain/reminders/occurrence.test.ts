import { describe, expect, it } from 'vitest';
import {
  addDays,
  cameBefore,
  comeOnSameDays,
  computeNextOccurrence,
  fallsOnSomeDay,
  keepMonthDay,
  lastOccurrenceBefore,
  nextOccurrenceAfter,
  occursOnDate,
  openTurn,
  scheduleOf,
  startOfDay
} from './occurrence';
import { applyPostponeToReminder } from './overdue';
import { toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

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

  it('falls on the last day of a shorter month when it repeats monthly on the 29th, 30th or 31st', () => {
    const hits = (date: string, to: string) =>
      daysFrom(date, to)
        .filter((day) => occursOnDate({ date, time: null, repeat: 'monthly' }, day))
        .map(iso);
    expect(hits('2026-01-31', '2026-07-31')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
      '2026-05-31',
      '2026-06-30',
      '2026-07-31'
    ]);
    expect(hits('2026-01-30', '2026-04-30')).toEqual(['2026-01-30', '2026-02-28', '2026-03-30', '2026-04-30']);
    expect(hits('2027-01-29', '2027-03-31')).toEqual(['2027-01-29', '2027-02-28', '2027-03-29']);
    // 2028 is a leap year. Its February has a 29th, and that is where the 30th and 31st land.
    expect(hits('2028-01-29', '2028-03-31')).toEqual(['2028-01-29', '2028-02-29', '2028-03-29']);
    expect(hits('2028-01-31', '2028-03-31')).toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('falls on exactly one day of every month, whichever day of the month it starts on', () => {
    for (let dayOfMonth = 1; dayOfMonth <= 31; dayOfMonth += 1) {
      const date = `2027-01-${String(dayOfMonth).padStart(2, '0')}`;
      const monthly: ReminderSchedule = { date, time: null, repeat: 'monthly' };
      const months = daysFrom(date, '2029-12-31')
        .filter((day) => occursOnDate(monthly, day))
        .map((day) => toIsoDate(day).slice(0, 7));
      // January 2027 to December 2029 is 36 months, one of them a leap February.
      expect(months.length, date).toBe(36);
      expect(new Set(months).size, date).toBe(36);
    }
  });

  it('does the same for a custom repeat that counts in months', () => {
    const everyTwoMonths: ReminderSchedule = {
      date: '2026-12-31',
      time: null,
      repeat: 'custom',
      customEvery: 2,
      customUnit: 'months'
    };
    const hits = daysFrom('2026-12-31', '2027-12-31').filter((day) => occursOnDate(everyTwoMonths, day));
    expect(hits.map(iso)).toEqual([
      '2026-12-31',
      '2027-02-28',
      '2027-04-30',
      '2027-06-30',
      '2027-08-31',
      '2027-10-31',
      '2027-12-31'
    ]);
  });

  describe('the day of the month that "Next" keeps', () => {
    const monthlyHits = (schedule: ReminderSchedule, from: string, to: string) =>
      daysFrom(from, to)
        .filter((day) => occursOnDate(schedule, day))
        .map(iso);

    it('is followed while the saved date is still the one it was kept for', () => {
      const kept: ReminderSchedule = {
        date: '2027-02-28',
        time: null,
        repeat: 'monthly',
        monthDay: { day: 31, date: '2027-02-28' }
      };
      expect(monthlyHits(kept, '2027-02-01', '2027-06-30')).toEqual([
        '2027-02-28',
        '2027-03-31',
        '2027-04-30',
        '2027-05-31',
        '2027-06-30'
      ]);
      expect(monthlyHits({ ...kept, monthDay: { day: 30, date: '2027-02-28' } }, '2027-02-01', '2027-04-30')).toEqual([
        '2027-02-28',
        '2027-03-30',
        '2027-04-30'
      ]);
      const everyTwoMonths: ReminderSchedule = { ...kept, repeat: 'custom', customEvery: 2, customUnit: 'months' };
      expect(monthlyHits(everyTwoMonths, '2027-02-01', '2027-08-31')).toEqual([
        '2027-02-28',
        '2027-04-30',
        '2027-06-30',
        '2027-08-31'
      ]);
    });

    it('is ignored when it does not belong to the saved date or cannot be used', () => {
      const plain: ReminderSchedule = { date: '2027-02-28', time: null, repeat: 'monthly' };
      const the28th = ['2027-02-28', '2027-03-28', '2027-04-28'];
      expect(monthlyHits(plain, '2027-02-01', '2027-04-30')).toEqual(the28th);
      const unusable = [
        { day: 31, date: '2027-01-31' },
        { day: 31, date: null },
        { day: 28, date: '2027-02-28' },
        { day: 27, date: '2027-02-28' },
        { day: 0, date: '2027-02-28' },
        { day: -31, date: '2027-02-28' },
        { day: Infinity, date: '2027-02-28' },
        { day: 31, date: 20270228 },
        { day: 32, date: '2027-02-28' },
        { day: 30.5, date: '2027-02-28' },
        { day: '31', date: '2027-02-28' },
        { day: Number.NaN, date: '2027-02-28' },
        { date: '2027-02-28' },
        31,
        'the 31st',
        null,
        [],
        {}
      ];
      for (const monthDay of unusable) {
        const schedule = damaged({ ...plain, monthDay });
        expect(monthlyHits(schedule, '2027-02-01', '2027-04-30'), JSON.stringify(monthDay)).toEqual(the28th);
      }

      // The saved date is not the last day of its month, so no later day was ever shortened to it.
      const march: ReminderSchedule = {
        date: '2027-03-28',
        time: null,
        repeat: 'monthly',
        monthDay: { day: 31, date: '2027-03-28' }
      };
      expect(monthlyHits(march, '2027-03-01', '2027-05-31')).toEqual(['2027-03-28', '2027-04-28', '2027-05-28']);
    });

    it('is never read by a repeat that does not count in months', () => {
      const monthDay = { day: 31, date: '2027-02-28' };
      const others: ReminderSchedule[] = [
        { date: '2027-02-28', time: null, repeat: 'yearly' },
        { date: '2027-02-28', time: null, repeat: 'weekly' },
        { date: '2027-02-28', time: null, repeat: 'daily' },
        { date: '2027-02-28', time: null, repeat: 'none' },
        { date: '2027-02-28', time: null, repeat: 'custom', customEvery: 1, customUnit: 'years' },
        { date: '2027-02-28', time: null, repeat: 'custom', customEvery: 10, customUnit: 'days' }
      ];
      for (const schedule of others) {
        expect(monthlyHits({ ...schedule, monthDay }, '2027-02-01', '2029-03-31'), JSON.stringify(schedule)).toEqual(
          monthlyHits(schedule, '2027-02-01', '2029-03-31')
        );
      }
    });

    it('stops being followed as soon as the reminder is moved to another day', () => {
      const rent: ReminderItem = {
        id: 'rent',
        title: 'Rent',
        tag: 'General',
        completed: false,
        subReminders: [],
        schedule: { date: '2027-02-28', time: null, repeat: 'monthly', monthDay: { day: 31, date: '2027-02-28' } }
      };
      // "Move to tomorrow" knows nothing about the kept day and leaves it lying in the schedule.
      const moved = applyPostponeToReminder(rent, '2027-03-01', at('2027-02-28', '10:00')).schedule;
      expect(moved?.monthDay).toEqual({ day: 31, date: '2027-02-28' });
      expect(monthlyHits(moved as ReminderSchedule, '2027-02-01', '2027-05-31')).toEqual([
        '2027-03-01',
        '2027-04-01',
        '2027-05-01'
      ]);
    });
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

  it('follows what each repeat does with a day that a month or a year does not have', () => {
    // Monthly on the 31st: November has no 31st, so it fell on November 30.
    expect(last({ date: '2026-01-31', time: null, repeat: 'monthly' }, '2026-12-23')).toBe('2026-11-30');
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
  // Wednesday December 23, 2026.
  const today = at('2026-12-23', '10:15');
  /** One press of "Next" today, on a task with no saved tick time. */
  const nextDate = (schedule: ReminderSchedule) => computeNextOccurrence(schedule, today)?.date ?? null;
  /** One press of "Next" on the very day the task is saved for, ticked that same day. */
  const step = (schedule: ReminderSchedule) => {
    const day = at(schedule.date as string, '10:15');
    return computeNextOccurrence(schedule, day, day.getTime());
  };
  const stepDate = (schedule: ReminderSchedule) => step(schedule)?.date ?? null;
  const withKept = (schedule: ReminderSchedule | null) =>
    schedule ? `${schedule.date}${schedule.monthDay ? ` (kept ${schedule.monthDay.day})` : ''}` : 'nothing';

  it('moves each kind of repeat on to its next day', () => {
    // May 15, 2026 is a Friday.
    expect(stepDate({ date: '2026-05-15', time: null, repeat: 'daily' })).toBe('2026-05-16');
    expect(stepDate({ date: '2026-05-15', time: null, repeat: 'weekdays' })).toBe('2026-05-18');
    expect(stepDate({ date: '2026-05-15', time: null, repeat: 'weekly' })).toBe('2026-05-22');
    expect(stepDate({ date: '2026-05-15', time: null, repeat: 'weekly', weeklyDays: [1, 3] })).toBe('2026-05-18');
    expect(stepDate({ date: '2026-05-15', time: null, repeat: 'monthly' })).toBe('2026-06-15');
    expect(stepDate({ date: '2026-05-15', time: null, repeat: 'yearly' })).toBe('2027-05-15');
  });

  it('moves a custom repeat on by its own count', () => {
    const custom = (customEvery: number, customUnit: ReminderSchedule['customUnit']): ReminderSchedule => ({
      date: '2026-05-15',
      time: null,
      repeat: 'custom',
      customEvery,
      customUnit
    });
    expect(stepDate(custom(3, 'days'))).toBe('2026-05-18');
    expect(stepDate(custom(2, 'weeks'))).toBe('2026-05-29');
    expect(stepDate(custom(4, 'months'))).toBe('2026-09-15');
    expect(stepDate(custom(5, 'years'))).toBe('2031-05-15');
  });

  it('lands on the same day number next month for every day that all months have, and keeps nothing', () => {
    for (let month = 0; month < 24; month += 1) {
      for (let dayOfMonth = 1; dayOfMonth <= 28; dayOfMonth += 1) {
        const start = new Date(2026, month, dayOfMonth);
        const expected = new Date(2026, month + 1, dayOfMonth);
        expect(step({ date: toIsoDate(start), time: null, repeat: 'monthly' })).toStrictEqual({
          date: toIsoDate(expected),
          time: null,
          repeat: 'monthly'
        });
      }
    }
  });

  describe('months that are too short', () => {
    it('lands on the last day of a shorter month and keeps the day the reminder is meant for', () => {
      expect(step({ date: '2026-01-31', time: '09:00', repeat: 'monthly' })).toStrictEqual({
        date: '2026-02-28',
        time: '09:00',
        repeat: 'monthly',
        monthDay: { day: 31, date: '2026-02-28' }
      });
      expect(withKept(step({ date: '2027-01-30', time: null, repeat: 'monthly' }))).toBe('2027-02-28 (kept 30)');
      expect(withKept(step({ date: '2027-01-29', time: null, repeat: 'monthly' }))).toBe('2027-02-28 (kept 29)');
      // 2028 is a leap year: its February has a 29th, and that is where the 30th and 31st land.
      expect(step({ date: '2028-01-29', time: null, repeat: 'monthly' })).toStrictEqual({
        date: '2028-02-29',
        time: null,
        repeat: 'monthly'
      });
      expect(withKept(step({ date: '2028-01-30', time: null, repeat: 'monthly' }))).toBe('2028-02-29 (kept 30)');
      expect(withKept(step({ date: '2028-01-31', time: null, repeat: 'monthly' }))).toBe('2028-02-29 (kept 31)');
    });

    it('goes back to the real day as soon as a month has it, and drops what it kept', () => {
      const february: ReminderSchedule = {
        date: '2026-02-28',
        time: null,
        repeat: 'monthly',
        monthDay: { day: 31, date: '2026-02-28' }
      };
      expect(step(february)).toStrictEqual({ date: '2026-03-31', time: null, repeat: 'monthly' });
    });

    it('walks "the 31st" through more than a year, one press a month', () => {
      let schedule: ReminderSchedule = { date: '2026-01-31', time: null, repeat: 'monthly' };
      const seen: string[] = [];
      for (let press = 0; press < 13; press += 1) {
        schedule = step(schedule) as ReminderSchedule;
        seen.push(withKept(schedule));
      }
      expect(seen).toEqual([
        '2026-02-28 (kept 31)',
        '2026-03-31',
        '2026-04-30 (kept 31)',
        '2026-05-31',
        '2026-06-30 (kept 31)',
        '2026-07-31',
        '2026-08-31',
        '2026-09-30 (kept 31)',
        '2026-10-31',
        '2026-11-30 (kept 31)',
        '2026-12-31',
        '2027-01-31',
        '2027-02-28 (kept 31)'
      ]);
    });

    it('does the same for a custom repeat that counts in months', () => {
      let schedule: ReminderSchedule = {
        date: '2026-12-31',
        time: null,
        repeat: 'custom',
        customEvery: 2,
        customUnit: 'months'
      };
      const seen: string[] = [];
      for (let press = 0; press < 4; press += 1) {
        schedule = step(schedule) as ReminderSchedule;
        seen.push(withKept(schedule));
      }
      expect(seen).toEqual(['2027-02-28 (kept 31)', '2027-04-30 (kept 31)', '2027-06-30 (kept 31)', '2027-08-31']);
    });

    it('leaves a plain 28th alone, and clears away a kept day that no longer belongs', () => {
      expect(step({ date: '2027-02-28', time: null, repeat: 'monthly' })).toStrictEqual({
        date: '2027-03-28',
        time: null,
        repeat: 'monthly'
      });
      // The date was changed by hand after "Next" had kept the 31st for February 28.
      const moved: ReminderSchedule = {
        date: '2027-03-01',
        time: null,
        repeat: 'monthly',
        monthDay: { day: 31, date: '2027-02-28' }
      };
      expect(step(moved)).toStrictEqual({ date: '2027-04-01', time: null, repeat: 'monthly' });
      // Another kind of repeat never keeps one. February 28, 2027 is a Sunday.
      const weekly: ReminderSchedule = {
        date: '2027-02-28',
        time: null,
        repeat: 'weekly',
        monthDay: { day: 31, date: '2027-02-28' }
      };
      expect(step(weekly)).toStrictEqual({ date: '2027-03-07', time: null, repeat: 'weekly' });
    });

    it('keeps a February 29 reminder that repeats by the year on February 29', () => {
      expect(step({ date: '2028-02-29', time: null, repeat: 'yearly' })).toStrictEqual({
        date: '2032-02-29',
        time: null,
        repeat: 'yearly'
      });
      expect(
        stepDate({ date: '2028-02-29', time: null, repeat: 'custom', customEvery: 1, customUnit: 'years' })
      ).toBe('2032-02-29');
    });
  });

  describe('a reminder that fell behind', () => {
    it('catches up in one press instead of coming back overdue', () => {
      expect(nextDate({ date: '2026-12-01', time: '08:00', repeat: 'daily' })).toBe('2026-12-23');
      expect(nextDate({ date: '2026-12-01', time: null, repeat: 'weekdays' })).toBe('2026-12-23');
      // Mondays, saved for November 2: the next Monday is December 28.
      expect(nextDate({ date: '2026-11-02', time: null, repeat: 'weekly' })).toBe('2026-12-28');
      // Yearly on March 10, saved for 2025.
      expect(nextDate({ date: '2025-03-10', time: null, repeat: 'yearly' })).toBe('2027-03-10');
      // Monthly on the 15th, saved for May.
      expect(nextDate({ date: '2026-05-15', time: null, repeat: 'monthly' })).toBe('2027-01-15');
    });

    it('keeps the rhythm of the saved date', () => {
      const every = (
        date: string,
        customEvery: number,
        customUnit: ReminderSchedule['customUnit']
      ): ReminderSchedule => ({ date, time: null, repeat: 'custom', customEvery, customUnit });
      // Every 3 days from December 1: 1, 4, 7, 10, 13, 16, 19, 22, 25.
      expect(nextDate(every('2026-12-01', 3, 'days'))).toBe('2026-12-25');
      // Every 3 days from December 2: 2, 5, 8, 11, 14, 17, 20, 23. Today is one of its days.
      expect(nextDate(every('2026-12-02', 3, 'days'))).toBe('2026-12-23');
      // Every 2 weeks from Friday November 6: November 20, December 4, December 18, January 1.
      expect(nextDate(every('2026-11-06', 2, 'weeks'))).toBe('2027-01-01');
      // Every 2 months from May 15: July, September, November, January.
      expect(nextDate(every('2026-05-15', 2, 'months'))).toBe('2027-01-15');
    });

    it("moves past today only when the tick came at or after the time of today's turn", () => {
      const daily: ReminderSchedule = { date: '2026-12-01', time: '08:00', repeat: 'daily' };
      const press = (tickedAt: Date) => computeNextOccurrence(daily, today, tickedAt.getTime())?.date;
      // Ticked today before 8:00: that was for an earlier turn, and today's is still owed.
      expect(press(at('2026-12-23', '00:00'))).toBe('2026-12-23');
      expect(press(at('2026-12-23', '07:59'))).toBe('2026-12-23');
      // Ticked today at 8:00 or later: today's turn is done.
      expect(press(at('2026-12-23', '08:00'))).toBe('2026-12-24');
      expect(press(at('2026-12-23', '08:30'))).toBe('2026-12-24');
      expect(press(at('2026-12-23', '09:30'))).toBe('2026-12-24');
      expect(press(at('2026-12-23', '23:59'))).toBe('2026-12-24');
      // Ticked on an earlier day.
      expect(press(at('2026-12-22', '23:59'))).toBe('2026-12-23');
      expect(press(at('2026-12-01', '08:30'))).toBe('2026-12-23');
      // A tick time from a day still to come (a clock that was wrong) counts as today.
      expect(press(at('2026-12-25', '08:00'))).toBe('2026-12-24');
      expect(press(at('2026-12-25', '07:00'))).toBe('2026-12-24');

      // The minutes count too: due at half past eight.
      const halfPast: ReminderSchedule = { date: '2026-12-01', time: '08:30', repeat: 'daily' };
      expect(computeNextOccurrence(halfPast, today, at('2026-12-23', '08:29').getTime())?.date).toBe('2026-12-23');
      expect(computeNextOccurrence(halfPast, today, at('2026-12-23', '08:30').getTime())?.date).toBe('2026-12-24');
    });

    it("keeps tonight's turn when last night's was ticked this morning", () => {
      const press = (schedule: ReminderSchedule, tickedAt: Date, pressedAt: Date) =>
        computeNextOccurrence(schedule, pressedAt, tickedAt.getTime())?.date;
      const evenings: ReminderSchedule = { date: '2026-12-22', time: '21:00', repeat: 'daily' };
      const thisMorning = at('2026-12-23', '08:00');

      // Tonight's turn is still to come, whenever "Next" is pressed.
      expect(press(evenings, thisMorning, at('2026-12-23', '08:05'))).toBe('2026-12-23');
      expect(press(evenings, thisMorning, at('2026-12-23', '22:00'))).toBe('2026-12-23');
      expect(press(evenings, at('2026-12-23', '20:59'), at('2026-12-23', '21:35'))).toBe('2026-12-23');
      // Wednesdays at 21:00, a week behind, ticked on Wednesday morning: tonight, not next week.
      const wednesdays: ReminderSchedule = { date: '2026-12-16', time: '21:00', repeat: 'weekly' };
      expect(press(wednesdays, thisMorning, at('2026-12-23', '08:05'))).toBe('2026-12-23');
      // Daily at 8:00, yesterday's ticked at 7:00 today.
      const mornings: ReminderSchedule = { date: '2026-12-22', time: '08:00', repeat: 'daily' };
      expect(press(mornings, at('2026-12-23', '07:00'), at('2026-12-23', '07:05'))).toBe('2026-12-23');

      // Ticked at 21:00 sharp or later: tonight's turn is done.
      expect(press(evenings, at('2026-12-23', '21:00'), at('2026-12-23', '21:00'))).toBe('2026-12-24');
      expect(press(evenings, at('2026-12-23', '21:30'), at('2026-12-23', '21:35'))).toBe('2026-12-24');
      // Ticked last night, pressed this morning.
      expect(press(evenings, at('2026-12-22', '21:10'), at('2026-12-23', '08:05'))).toBe('2026-12-23');
      // No time of day: any tick made today is for today.
      const anyTime: ReminderSchedule = { date: '2026-12-22', time: null, repeat: 'daily' };
      expect(press(anyTime, thisMorning, at('2026-12-23', '08:05'))).toBe('2026-12-24');
      // Saved for today and ticked early: the saved day's turn is the one that was done.
      const tonight: ReminderSchedule = { date: '2026-12-23', time: '21:00', repeat: 'daily' };
      expect(press(tonight, thisMorning, at('2026-12-23', '08:05'))).toBe('2026-12-24');
      // Three weeks behind, ticked after today's time.
      const behind: ReminderSchedule = { date: '2026-12-01', time: '08:00', repeat: 'daily' };
      expect(press(behind, at('2026-12-23', '09:30'), at('2026-12-23', '10:15'))).toBe('2026-12-24');
    });

    it("comes round every evening for someone who ticks last night's reminder each morning", () => {
      let schedule: ReminderSchedule = { date: '2026-12-22', time: '21:00', repeat: 'daily' };
      const seen: string[] = [];
      for (let turn = 0; turn < 7; turn += 1) {
        // The morning after the evening it was for: ticked at 8:00, "Next" pressed at 8:05.
        const morningAfter = toIsoDate(addDays(at(schedule.date as string), 1));
        const ticked = at(morningAfter, '08:00').getTime();
        schedule = computeNextOccurrence(schedule, at(morningAfter, '08:05'), ticked) as ReminderSchedule;
        seen.push(schedule.date as string);
      }
      expect(seen).toEqual([
        '2026-12-23',
        '2026-12-24',
        '2026-12-25',
        '2026-12-26',
        '2026-12-27',
        '2026-12-28',
        '2026-12-29'
      ]);
    });

    it('counts any tick made today when the time of day cannot be used', () => {
      const midnight = at('2026-12-23', '00:00').getTime();
      const lastNight = at('2026-12-22', '23:59').getTime();
      for (const time of [null, undefined, '', '25:00', '08:60', '8:00', 'soon', 800, {}]) {
        const schedule = damaged({ date: '2026-12-01', time, repeat: 'daily' });
        expect(computeNextOccurrence(schedule, today, midnight)?.date, String(time)).toBe('2026-12-24');
        expect(computeNextOccurrence(schedule, today, lastNight)?.date, String(time)).toBe('2026-12-23');
      }
    });

    it('does not drop today when the tick time is missing or cannot be read', () => {
      const daily: ReminderSchedule = { date: '2026-12-01', time: '08:00', repeat: 'daily' };
      for (const tickedAt of [undefined, null, Number.NaN, Infinity, '2026-12-23', {}]) {
        const next = computeNextOccurrence(daily, today, tickedAt as number | null | undefined);
        expect(next?.date, String(tickedAt)).toBe('2026-12-23');
      }
    });

    it('always moves on from the saved day, whatever the tick time says', () => {
      // Saved for today: the day after, never the same day again.
      expect(nextDate({ date: '2026-12-23', time: null, repeat: 'daily' })).toBe('2026-12-24');
      // Saved for a later day, because it was done early: the turn after that one.
      const monday: ReminderSchedule = { date: '2026-12-28', time: null, repeat: 'weekly' };
      expect(nextDate(monday)).toBe('2027-01-04');
      expect(computeNextOccurrence(monday, today, today.getTime())?.date).toBe('2027-01-04');
      expect(computeNextOccurrence(monday, today, at('2026-12-01').getTime())?.date).toBe('2027-01-04');
    });

    it('lands on today only when today is one of its days', () => {
      // Today is a Wednesday. December 2 was a Wednesday and November 30 a Monday.
      const wednesdays: ReminderSchedule = { date: '2026-12-02', time: null, repeat: 'weekly' };
      const mondays: ReminderSchedule = { date: '2026-11-30', time: null, repeat: 'weekly' };
      const tickedEarlier = at('2026-12-16', '09:00').getTime();
      const tickedToday = at('2026-12-23', '09:00').getTime();
      expect(computeNextOccurrence(wednesdays, today, tickedEarlier)?.date).toBe('2026-12-23');
      expect(computeNextOccurrence(wednesdays, today, tickedToday)?.date).toBe('2026-12-30');
      expect(computeNextOccurrence(mondays, today, tickedEarlier)?.date).toBe('2026-12-28');
      expect(computeNextOccurrence(mondays, today, tickedToday)?.date).toBe('2026-12-28');
    });

    it('catches up onto a shorter month, keeps the day, and follows a kept day while catching up', () => {
      const rent: ReminderSchedule = { date: '2026-10-31', time: null, repeat: 'monthly' };
      expect(computeNextOccurrence(rent, at('2027-02-10', '09:00'))).toStrictEqual({
        date: '2027-02-28',
        time: null,
        repeat: 'monthly',
        monthDay: { day: 31, date: '2027-02-28' }
      });
      const kept: ReminderSchedule = {
        date: '2027-02-28',
        time: null,
        repeat: 'monthly',
        monthDay: { day: 31, date: '2027-02-28' }
      };
      // Left alone until May, it goes on to May 31 and not to May 28.
      expect(computeNextOccurrence(kept, at('2027-05-10', '09:00'))).toStrictEqual({
        date: '2027-05-31',
        time: null,
        repeat: 'monthly'
      });
      // On the last day of April it lands on that day, and April 30 now stands in for the 31st.
      expect(withKept(computeNextOccurrence(kept, at('2027-04-30', '09:00')))).toBe('2027-04-30 (kept 31)');
    });
  });

  it('counts from today when there is no start date', () => {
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
    // A kept day of the month belonged to that unreadable date. It is not carried over.
    const kept = damaged({ date: 'garbage', time: null, repeat: 'monthly', monthDay: { day: 31, date: 'garbage' } });
    expect(computeNextOccurrence(kept, today)).toStrictEqual({ date: '2027-01-23', time: null, repeat: 'monthly' });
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
    expect(step(schedule)).toEqual({ ...schedule, date: '2026-05-18' });
    expect(schedule).toEqual(copy);

    const kept: ReminderSchedule = {
      date: '2026-02-28',
      time: null,
      repeat: 'monthly',
      monthDay: { day: 31, date: '2026-02-28' }
    };
    const keptCopy = structuredClone(kept);
    step(kept);
    expect(kept).toStrictEqual(keptCopy);
  });

  it('gives nothing back when there is no next day to move to', () => {
    const once: ReminderSchedule = { date: '2026-05-15', time: null, repeat: 'none' };
    expect(computeNextOccurrence(once, today)).toBeNull();
    expect(step(once)).toBeNull();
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
    expect(stepDate(everyYears(100))).toBe('2126-01-28');
    expect(step(everyYears(101))).toBeNull();
  });

  it('gives nothing back, and does not throw, for something that is not a schedule at all', () => {
    for (const junk of [null, undefined, 'tomorrow', 5, true, []]) {
      expect(computeNextOccurrence(damaged(junk), today, today.getTime()), String(junk)).toBeNull();
      expect(computeNextOccurrence(damaged(junk), today), String(junk)).toBeNull();
    }
  });

  it('does not throw when the clock itself cannot be read', () => {
    const broken = new Date(Number.NaN);
    expect(computeNextOccurrence({ date: null, time: null, repeat: 'daily' }, broken)).toBeNull();
    // With a readable saved date it still moves one turn on from that date.
    expect(computeNextOccurrence({ date: '2026-05-15', time: null, repeat: 'daily' }, broken)?.date).toBe('2026-05-16');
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

describe('keepMonthDay', () => {
  // "The 31st", which "Next" has put on the last day of February.
  const kept: ReminderSchedule = {
    date: '2027-02-28',
    time: null,
    repeat: 'monthly',
    monthDay: { day: 31, date: '2027-02-28' }
  };
  const sameDate: ReminderSchedule = { date: '2027-02-28', time: null, repeat: 'monthly' };

  it('puts the kept day back into a new schedule for the same date that still repeats by the month', () => {
    const withTime: ReminderSchedule = { date: '2027-02-28', time: '09:00', repeat: 'monthly' };
    const merged = keepMonthDay(kept, withTime);
    expect(merged).toStrictEqual({
      date: '2027-02-28',
      time: '09:00',
      repeat: 'monthly',
      monthDay: { day: 31, date: '2027-02-28' }
    });
    // So March is the 31st again and not the 28th.
    expect(occursOnDate(merged, at('2027-03-31'))).toBe(true);
    expect(occursOnDate(merged, at('2027-03-28'))).toBe(false);

    const everyTwoMonths: ReminderSchedule = {
      date: '2027-02-28',
      time: null,
      repeat: 'custom',
      customEvery: 2,
      customUnit: 'months'
    };
    expect(keepMonthDay(kept, everyTwoMonths)).toStrictEqual({
      ...everyTwoMonths,
      monthDay: { day: 31, date: '2027-02-28' }
    });
    expect(keepMonthDay({ ...everyTwoMonths, monthDay: { day: 30, date: '2027-02-28' } }, sameDate)).toStrictEqual({
      ...sameDate,
      monthDay: { day: 30, date: '2027-02-28' }
    });
  });

  it('hands the new schedule back as it came when anything else changed', () => {
    const unchanged = (previous: unknown, next: ReminderSchedule | null) =>
      expect(keepMonthDay(previous as ReminderSchedule, next), JSON.stringify([previous, next])).toBe(next);

    // Another date, no date, or a repeat that does not count in months.
    unchanged(kept, { date: '2027-03-05', time: null, repeat: 'monthly' });
    unchanged(kept, { date: '2027-03-31', time: null, repeat: 'monthly' });
    unchanged(kept, { date: null, time: null, repeat: 'monthly' });
    unchanged(kept, { date: '2027-02-28', time: null, repeat: 'weekly' });
    unchanged(kept, { date: '2027-02-28', time: null, repeat: 'yearly' });
    unchanged(kept, { date: '2027-02-28', time: null, repeat: 'none' });
    unchanged(kept, { date: '2027-02-28', time: null, repeat: 'custom', customEvery: 2, customUnit: 'weeks' });
    unchanged(kept, { date: '2027-02-28', time: null, repeat: 'custom', customEvery: 2 });
    unchanged(kept, null);

    // The schedule being replaced does not repeat by the month, though a kept day is lying in it.
    unchanged({ ...kept, repeat: 'weekly' }, sameDate);
    unchanged({ ...kept, repeat: 'yearly' }, sameDate);
    unchanged({ ...kept, repeat: 'custom', customEvery: 1, customUnit: 'years' }, sameDate);

    // Nothing was kept, or what was kept does not count.
    unchanged({ date: '2027-02-28', time: null, repeat: 'monthly' }, sameDate);
    const unusable = [
      { day: 31, date: '2027-01-31' },
      { day: 28, date: '2027-02-28' },
      { day: 32, date: '2027-02-28' },
      { day: '31', date: '2027-02-28' },
      31,
      null,
      'the 31st'
    ];
    for (const monthDay of unusable) unchanged({ ...kept, monthDay }, sameDate);

    // There is no schedule to take it from, or it cannot be read.
    for (const previous of [null, undefined, 'garbage', 5, [], {}]) unchanged(previous, sameDate);
    unchanged(
      { date: null, time: null, repeat: 'monthly', monthDay: { day: 31, date: null } },
      { date: null, time: null, repeat: 'monthly' }
    );
    unchanged(
      { date: 'garbage', time: null, repeat: 'monthly', monthDay: { day: 31, date: 'garbage' } },
      damaged({ date: 'garbage', time: null, repeat: 'monthly' })
    );
  });

  it('leaves both schedules it was given alone', () => {
    const previous = structuredClone(kept);
    const next: ReminderSchedule = { date: '2027-02-28', time: '09:00', repeat: 'monthly' };
    const merged = keepMonthDay(previous, next);
    expect(previous).toStrictEqual(kept);
    expect(next).toStrictEqual({ date: '2027-02-28', time: '09:00', repeat: 'monthly' });
    expect(merged).not.toBe(next);
    expect(merged?.monthDay).not.toBe(previous.monthDay);
  });
});

describe('openTurn', () => {
  const now = at('2026-12-23', '09:40');
  const open = (date: string | null, more: Partial<ReminderSchedule> = {}) =>
    iso(openTurn({ date, time: null, repeat: 'none', ...more }, now));

  it('is the turn of today, or else the last one before it', () => {
    expect(open('2026-12-01', { repeat: 'daily' })).toBe('2026-12-23');
    expect(open('2026-12-07', { repeat: 'weekly', weeklyDays: [1] })).toBe('2026-12-21');
    expect(open('2026-12-07', { repeat: 'weekly', weeklyDays: [1, 3] })).toBe('2026-12-23');
    expect(open('2020-12-24', { repeat: 'yearly' })).toBe('2025-12-24');
    expect(open('2026-08-31', { repeat: 'monthly' })).toBe('2026-11-30');
    expect(open('2026-12-22')).toBe('2026-12-22');
    expect(open('2026-12-23')).toBe('2026-12-23');
  });

  it('is none before the first turn, and without a day', () => {
    expect(open('2026-12-24')).toBeNull();
    expect(open('2026-12-24', { repeat: 'daily' })).toBeNull();
    // It counts from today, but its first Monday is still to come.
    expect(open('2026-12-22', { repeat: 'weekly', weeklyDays: [1] })).toBeNull();
    expect(open(null)).toBeNull();
    for (const schedule of [null, undefined, 'garbage', 5, {}]) expect(openTurn(damaged(schedule), now)).toBeNull();
  });

  it('looks back only from a first day: without one nobody knows whether a turn was missed', () => {
    expect(open(null, { repeat: 'weekly', weeklyDays: [1] })).toBeNull();
    expect(open(null, { repeat: 'weekly', weeklyDays: [3] })).toBe('2026-12-23');
    expect(open('garbage', { repeat: 'weekly', weeklyDays: [1] })).toBeNull();
  });
});

describe('cameBefore', () => {
  it('knows it from the first turn alone, and says the same as looking for the last one', () => {
    const today = at('2026-12-23');
    const kinds: Array<Partial<ReminderSchedule>> = [
      { repeat: 'none' },
      { repeat: 'daily' },
      { repeat: 'weekdays' },
      { repeat: 'weekly' },
      { repeat: 'weekly', weeklyDays: [1] },
      { repeat: 'weekly', weeklyDays: [3, 6] },
      { repeat: 'monthly' },
      { repeat: 'yearly' },
      { repeat: 'custom', customEvery: 3, customUnit: 'weeks' }
    ];
    const different: string[] = [];
    let came = 0;
    for (const kind of kinds) {
      for (let days = -400; days <= 8; days += 1) {
        const schedule = { date: toIsoDate(addDays(today, days)), time: null, repeat: 'none', ...kind } as ReminderSchedule;
        const says = cameBefore(schedule, at('2026-12-23', '09:40'));
        if (says) came += 1;
        if (says !== (lastOccurrenceBefore(schedule, today) !== null)) different.push(JSON.stringify(schedule));
      }
    }
    expect(different).toEqual([]);
    expect(came).toBeGreaterThan(3000);
  });

  it('is never so without a first day', () => {
    const saved = [null, undefined, 'garbage', 5, {}, { date: null, repeat: 'daily' }, { date: 'garbage', repeat: 'weekly', weeklyDays: [1] }];
    for (const schedule of saved) expect(cameBefore(damaged(schedule), at('2026-12-23')), JSON.stringify(schedule)).toBe(false);
  });
});

describe('scheduleOf', () => {
  /** Saved on Monday December 7, a quarter past three. */
  const madeAt = at('2026-12-07', '15:15').getTime();
  const read = (schedule: unknown, createdAt: unknown = madeAt) => scheduleOf({ schedule, createdAt } as ReminderItem);
  const without = (repeat: ReminderSchedule['repeat'], more: Partial<ReminderSchedule> = {}): ReminderSchedule =>
    ({ date: null, time: '09:00', repeat, ...more });

  it('counts a rhythm that was saved without any day from the day it was made', () => {
    const all = [
      without('weekly'),
      without('weekly', { weeklyDays: [] }),
      without('yearly'),
      without('custom', { customEvery: 2, customUnit: 'weeks' })
    ];
    for (const schedule of all) {
      const before = structuredClone(schedule);
      expect(fallsOnSomeDay(schedule)).toBe(false);
      expect(read(schedule)).toEqual({ ...schedule, date: '2026-12-07' });
      // It is only read like that. What is saved stays as it is.
      expect(schedule).toEqual(before);
    }
    expect(iso(nextOccurrenceAfter(read(all[0]), at('2026-12-23')))).toBe('2026-12-28');
  });

  it('gives every other one back as it is saved', () => {
    const all = [
      null,
      without('none'),
      without('daily'),
      without('weekdays'),
      without('monthly'),
      without('weekly', { weeklyDays: [1] }),
      { ...without('weekly'), date: '2026-12-01' },
      { ...without('weekly'), date: 'garbage' },
      'garbage'
    ];
    for (const schedule of all) expect(read(schedule), JSON.stringify(schedule)).toBe(schedule);
    expect(scheduleOf({})).toBeNull();
    // Nobody knows when it was made. Then it stays without a day.
    expect(scheduleOf({ schedule: without('weekly') })).toEqual(without('weekly'));
    for (const madeAtAll of [null, Number.NaN, 'yesterday', {}]) expect(read(without('weekly'), madeAtAll)).toEqual(without('weekly'));
  });
});

describe('comeOnSameDays', () => {
  const today = at('2026-12-23');
  const same = (a: Partial<ReminderSchedule>, b: Partial<ReminderSchedule>) => {
    const [one, other] = [a, b].map((some): ReminderSchedule => ({ date: null, time: null, repeat: 'none', ...some }));
    const answer = comeOnSameDays(one, other, today);
    expect(comeOnSameDays(other, one, today)).toBe(answer);
    return answer;
  };

  it('goes by the turns that are still to come, whenever the two began', () => {
    expect(same({ repeat: 'daily', date: '2026-12-01' }, { repeat: 'daily', date: '2026-12-23' })).toBe(true);
    expect(same({ repeat: 'daily', date: '2026-12-01' }, { repeat: 'daily' })).toBe(true);
    expect(same({ repeat: 'weekly', weeklyDays: [1], date: '2026-12-07' }, { repeat: 'weekly', date: '2026-12-28' })).toBe(true);
    expect(same({ repeat: 'monthly', date: '2026-11-05' }, { repeat: 'monthly', date: '2027-01-05' })).toBe(true);
    expect(same({ repeat: 'custom', customEvery: 2, date: '2026-12-21' }, { repeat: 'custom', customEvery: 2, date: '2026-12-25' })).toBe(true);
  });

  it('sees every difference, also a small or a late one', () => {
    expect(same({ repeat: 'weekly', weeklyDays: [1, 2, 3, 4, 5] }, { repeat: 'weekly', weeklyDays: [1, 2, 3, 4] })).toBe(false);
    expect(same({ repeat: 'custom', customEvery: 2, date: '2026-12-21' }, { repeat: 'custom', customEvery: 2, date: '2026-12-24' })).toBe(false);
    expect(same({ repeat: 'monthly', date: '2026-10-05' }, { repeat: 'monthly', date: '2026-10-06' })).toBe(false);
    // Both come on the last day of February.
    const january = { repeat: 'monthly', date: '2027-01-31' } as const;
    expect(same(january, { repeat: 'monthly', date: '2027-01-30' })).toBe(false);
    // One of them only begins in two weeks, so it leaves out what the other one still has.
    expect(same({ repeat: 'daily', date: '2026-12-01' }, { repeat: 'daily', date: '2027-01-06' })).toBe(false);
  });
});
