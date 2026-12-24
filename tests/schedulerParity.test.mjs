import { expect, it } from 'vitest';
import { doesScheduleOccurOnDate } from '../local-notifier/scheduler.mjs';
import { occursOnDate } from '../src/domain/reminders/occurrence';

// The Mac helper runs outside the browser and cannot load the app's code, so it keeps its own
// copy of the rule for which days a reminder falls on. This test fails as soon as the helper
// and the app disagree, so the two cannot drift apart unnoticed.

/** Every schedule the app's pickers and typing can save. */
function everySchedule() {
  const schedules = [];
  const starts = [null, '2025-07-04', '2026-01-29', '2026-01-30', '2026-01-31', '2026-03-08', '2026-06-15',
    '2026-11-01', '2026-12-31', '2027-02-28', '2028-02-29'];
  for (const date of starts) {
    for (const time of [null, '09:00']) {
      for (const repeat of ['none', 'daily', 'weekdays', 'monthly', 'yearly']) {
        schedules.push({ date, time, repeat });
      }
      for (const weeklyDays of [undefined, [], [0], [3], [1, 5], [0, 6], [0, 1, 2, 3, 4, 5, 6]]) {
        schedules.push({ date, time, repeat: 'weekly', weeklyDays });
      }
      for (const customUnit of [undefined, 'days', 'weeks', 'months', 'years']) {
        for (const customEvery of [undefined, 1, 2, 3, 7, 10]) {
          schedules.push({ date, time, repeat: 'custom', customEvery, customUnit });
        }
      }
    }
  }
  // "Next" can leave a kept day of the month in a schedule. Some of these belong to their date,
  // some were left behind by a later change of date, and some are damaged.
  for (const [date, day] of [['2027-02-28', 31], ['2027-02-28', 30], ['2027-02-28', 29], ['2028-02-29', 31],
    ['2026-04-30', 31], ['2026-06-15', 31], ['2026-01-31', 31]]) {
    for (const monthDay of [{ day, date }, { day, date: '2026-01-01' }, { day: 28, date }, { day: 45, date },
      { day: String(day), date }, { day: 30.5, date }, { day: 0, date }, { day: -31, date }, { day: Infinity, date },
      { day, date: 20270228 }, { day }, {}, null, 7, 'the 31st', []]) {
      schedules.push({ date, time: null, repeat: 'monthly', monthDay });
      schedules.push({ date, time: null, repeat: 'custom', customEvery: 2, customUnit: 'months', monthDay });
      schedules.push({ date, time: null, repeat: 'yearly', monthDay });
      schedules.push({ date, time: null, repeat: 'weekly', monthDay });
    }
  }
  return schedules;
}

/** Every day from the middle of 2025 to early 2029, which takes in a leap day. */
function everyDay() {
  const days = [];
  for (let day = new Date(2025, 5, 1); day <= new Date(2029, 2, 5);
    day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
    days.push(day);
  }
  return days;
}

it('the Mac helper and the app agree on which days every kind of reminder falls on', () => {
  const days = everyDay();
  const schedules = everySchedule();
  const disagreements = [];
  let fell = 0;
  for (const schedule of schedules) {
    for (const day of days) {
      const app = occursOnDate(schedule, day);
      if (app) fell += 1;
      if (doesScheduleOccurOnDate(schedule, day) !== app && disagreements.length < 10) {
        disagreements.push(`${JSON.stringify(schedule)} on ${day.toDateString()}: app says ${app}`);
      }
    }
  }
  expect(disagreements).toEqual([]);
  // The comparison means nothing if no schedule ever fell on a day, or if every one always did.
  expect(fell).toBeGreaterThan(schedules.length);
  expect(fell).toBeLessThan(schedules.length * days.length);
  // Almost two million comparisons. A busy machine needs more than the usual 5 seconds for them.
}, 30_000);

it('they agree at any time of day, not only at midnight', () => {
  const schedules = everySchedule();
  for (const [hour, minute] of [[0, 0], [9, 30], [23, 59]]) {
    for (const day of [new Date(2026, 0, 31, hour, minute), new Date(2026, 2, 8, hour, minute),
      new Date(2026, 10, 1, hour, minute), new Date(2028, 1, 29, hour, minute)]) {
      for (const schedule of schedules) {
        expect(doesScheduleOccurOnDate(schedule, day), `${JSON.stringify(schedule)} at ${day}`)
          .toBe(occursOnDate(schedule, day));
      }
    }
  }
});

// The comparison above would still pass if both copies were wrong in the same way, so the
// helper's own answers are pinned here too.
it('the Mac helper puts the 31st on the last day of a shorter month, and follows a kept day', () => {
  const on = (schedule, year, month, day) => doesScheduleOccurOnDate(schedule, new Date(year, month - 1, day));
  const monthly = { date: '2026-01-31', time: '09:00', repeat: 'monthly' };
  expect(on(monthly, 2026, 2, 28)).toBe(true);
  expect(on(monthly, 2026, 2, 27)).toBe(false);
  expect(on(monthly, 2026, 3, 28)).toBe(false);
  expect(on(monthly, 2026, 3, 31)).toBe(true);
  expect(on(monthly, 2026, 4, 30)).toBe(true);
  expect(on(monthly, 2028, 2, 29)).toBe(true);
  expect(on(monthly, 2028, 2, 28)).toBe(false);

  const everyTwoMonths = { date: '2026-12-31', time: null, repeat: 'custom', customEvery: 2, customUnit: 'months' };
  expect(on(everyTwoMonths, 2027, 2, 28)).toBe(true);
  expect(on(everyTwoMonths, 2027, 3, 31)).toBe(false);

  const kept = { date: '2027-02-28', time: null, repeat: 'monthly', monthDay: { day: 31, date: '2027-02-28' } };
  expect(on(kept, 2027, 3, 31)).toBe(true);
  expect(on(kept, 2027, 3, 28)).toBe(false);
  expect(on({ ...kept, monthDay: { day: 31, date: '2027-01-31' } }, 2027, 3, 28)).toBe(true);

  // A yearly reminder is not moved: February 29 comes round in leap years only.
  const leapDay = { date: '2028-02-29', time: null, repeat: 'yearly' };
  expect(on(leapDay, 2029, 2, 28)).toBe(false);
  expect(on(leapDay, 2032, 2, 29)).toBe(true);
});
