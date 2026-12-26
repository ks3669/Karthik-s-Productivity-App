import { describe, expect, it } from 'vitest';
import {
  addWhen,
  clockTime,
  dayName,
  dayTitle,
  doneWords,
  inSentence,
  onDay,
  repeatWords,
  scheduleWords,
  whenFound,
  whenInFull,
  whenInLine,
  type SaidAbove
} from './inWords';
import { groupByDay, inOneList } from './listGroups';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

function reminder(schedule: ReminderSchedule | null, extra: Partial<ReminderItem> = {}): ReminderItem {
  return { id: 'one', title: 'One', tag: 'General', completed: false, subReminders: [], schedule, ...extra };
}
const once = (date: string | null, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const weekly = (date: string | null, weeklyDays: number[], time: string | null = null): ReminderSchedule => ({
  date,
  time,
  repeat: 'weekly',
  weeklyDays
});

const placed = (item: ReminderItem, now = NOW) => inOneList(groupByDay([item], now))[0];
const inLine = (schedule: ReminderSchedule | null, above?: SaidAbove, extra?: Partial<ReminderItem>) =>
  whenInLine(placed(reminder(schedule, extra)), NOW, above);
const inFull = (schedule: ReminderSchedule | null, extra?: Partial<ReminderItem>) =>
  whenInFull(placed(reminder(schedule, extra)), NOW);

describe('the names of days', () => {
  it('says the near days by their name and the others by their date', () => {
    const names = ['2026-12-16', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-29', '2026-12-30'];
    expect(names.map((day) => dayName(day, NOW))).toEqual([
      'Dec 16',
      'Dec 21',
      'Yesterday',
      'Today',
      'Tomorrow',
      'Friday',
      'Tuesday',
      'Dec 30'
    ]);
  });

  it('says the year only when the day is more than half a year away', () => {
    expect(dayName('2027-01-02', NOW)).toBe('Jan 2');
    expect(dayName('2027-09-01', NOW)).toBe('Sep 1, 2027');
    expect(dayName('2025-12-31', NOW)).toBe('Dec 31, 2025');
    expect(dayName('2026-02-03', NOW)).toBe('Feb 3');
    expect(dayName('2026-12-30', new Date(2027, 0, 2, 8))).toBe('Dec 30');
  });

  it('goes by the calendar, also when a clock change makes a day shorter or longer', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      expect(dayName('2026-03-09', new Date(2026, 2, 8, 23, 30))).toBe('Tomorrow');
      expect(dayName('2026-11-02', new Date(2026, 10, 1, 0, 30))).toBe('Tomorrow');
      expect(dayName('2026-10-31', new Date(2026, 10, 1, 23, 30))).toBe('Yesterday');
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('fits into a sentence', () => {
    expect(['Today', 'Tomorrow, 5:00 PM', 'Any day', 'Friday', 'Dec 29'].map(inSentence)).toEqual([
      'today',
      'tomorrow, 5:00 PM',
      'any day',
      'Friday',
      'Dec 29'
    ]);
    expect(['2026-12-24', '2026-12-25', '2026-12-30', '2027-09-01'].map((day) => onDay(day, NOW))).toEqual([
      'tomorrow',
      'on Friday',
      'on December 30',
      'on September 1, 2027'
    ]);
  });

  it('makes a heading, long and short', () => {
    expect(dayTitle('2026-12-23', NOW)).toBe('Wednesday, December 23');
    expect(dayTitle('2026-12-23', NOW, { short: true })).toBe('Wed, Dec 23');
    expect(dayTitle('2027-09-01', NOW)).toBe('Wednesday, September 1, 2027');
    expect(dayTitle('2027-09-01', NOW, { short: true })).toBe('Wed, Sep 1, 2027');
  });
});

describe('clockTime', () => {
  it('says the hour alone where there is little room', () => {
    expect([0, 540, 725, 900].map((minutes) => clockTime(minutes))).toEqual(['12:00 AM', '9:00 AM', '12:05 PM', '3:00 PM']);
    expect([0, 540, 725, 900].map((minutes) => clockTime(minutes, { short: true }))).toEqual(['12 AM', '9 AM', '12:05 PM', '3 PM']);
  });
});

describe('repeatWords', () => {
  const words = (schedule: Partial<ReminderSchedule>, dayIsSaid?: boolean) =>
    repeatWords({ date: null, time: null, repeat: 'none', ...schedule }, dayIsSaid);

  it('says how often something comes', () => {
    expect(words({ repeat: 'daily' })).toBe('daily');
    expect(words({ repeat: 'weekdays' })).toBe('on weekdays');
    expect(words({ repeat: 'weekly', weeklyDays: [3, 1] })).toBe('every Mon, Wed');
    expect(words({ repeat: 'weekly', weeklyDays: [0, 1, 2, 3, 4, 5, 6] })).toBe('daily');
    expect(words({ repeat: 'monthly' })).toBe('monthly');
    expect(words({ repeat: 'yearly' })).toBe('yearly');
    expect(words({ repeat: 'custom', customEvery: 3, customUnit: 'weeks' })).toBe('every 3 weeks');
    expect(words({ repeat: 'custom', customEvery: 1, customUnit: 'months' })).toBe('monthly');
  });

  it('names the weekday of a weekly one, unless the day stands next to it', () => {
    expect(words({ repeat: 'weekly', weeklyDays: [1] })).toBe('every Monday');
    expect(words({ repeat: 'weekly', weeklyDays: [1] }, true)).toBe('weekly');
    // Without chosen weekdays it is the weekday it began on. December 25 is a Friday.
    expect(words({ repeat: 'weekly', date: '2026-12-25' })).toBe('every Friday');
    expect(words({ repeat: 'weekly' })).toBe('weekly');
  });

  it('says nothing for one that does not repeat, or that cannot be read', () => {
    expect(words({ repeat: 'none' })).toBe('');
    expect(words({ repeat: 'hourly' as ReminderSchedule['repeat'] })).toBe('');
    expect(repeatWords(null)).toBe('');
    expect(words({ repeat: 'custom', customEvery: 0 })).toBe('daily');
    expect(words({ repeat: 'weekly', weeklyDays: 'Monday' as unknown as number[] })).toBe('weekly');
  });
});

describe('whenInLine', () => {
  it('says since when a late one has waited, without the hour of an earlier day', () => {
    expect(inLine(once('2026-12-22', '17:00'), 'today')).toBe('since yesterday');
    expect(inLine(once('2026-12-20'), 'today')).toBe('since Dec 20');
    expect(inLine(once('2026-12-23', '08:00'), 'today')).toBe('since 8:00 AM');
    expect(inLine({ ...once('2026-12-01', '08:00'), repeat: 'daily' }, 'today')).toBe('since 8:00 AM, daily');
    expect(inLine(weekly('2026-12-14', [1]))).toBe('since Dec 21, weekly');
  });

  it('leaves out what the heading above says already', () => {
    expect(inLine(once('2026-12-23', '15:00'), 'today')).toBe('3:00 PM');
    expect(inLine(once('2026-12-23'), 'today')).toBe('any time');
    expect(inLine(once('2026-12-23'), 'partOfToday')).toBe('');
    expect(inLine(once('2026-12-25'), 'thisDay')).toBe('any time');
    expect(inLine(null, 'anyDay')).toBe('');
    expect(inLine(once(null, '08:00'), 'anyDay')).toBe('8:00 AM');
  });

  it('says the day where no heading does', () => {
    expect(inLine(once('2026-12-23', '15:00'))).toBe('today, 3:00 PM');
    expect(inLine(once('2026-12-23'))).toBe('today');
    expect(inLine(null, undefined, { tag: 'Urgent' })).toBe('today');
    expect(inLine(once('2026-12-24', '10:00'))).toBe('tomorrow, 10:00 AM');
    expect(inLine(weekly('2026-12-26', [6], '10:00'))).toBe('Saturday, 10:00 AM, weekly');
    expect(inLine(once('2027-01-01', '09:00'))).toBe('Jan 1, 9:00 AM');
    expect(inLine(null)).toBe('any day');
  });
});

describe('whenInFull', () => {
  it('says everything there is to say about when', () => {
    expect(inFull(once('2026-12-22', '17:00'))).toBe('Since yesterday, 5:00 PM');
    expect(inFull(once('2026-12-23', '08:00'))).toBe('Since 8:00 AM');
    expect(inFull(once('2026-12-20'))).toBe('Since Dec 20');
    expect(inFull(once('2026-12-01', '08:00'))).toBe('Since Dec 1, 8:00 AM');
    expect(inFull(once('2025-12-31', '08:00'))).toBe('Since Dec 31, 2025, 8:00 AM');
    expect(inFull(weekly('2026-12-14', [1], '08:00'))).toBe('Since Dec 21, 8:00 AM, weekly');
    expect(inFull(once('2026-12-25', '10:00'))).toBe('Friday, 10:00 AM');
    expect(inFull(weekly('2026-12-28', [1], '09:00'))).toBe('Monday, 9:00 AM, weekly');
    expect(inFull(once('2026-12-23'))).toBe('Today');
    expect(inFull(null)).toBe('Any day');
  });

  it('never says "since" without saying since when', () => {
    expect(whenInFull({ ...placed(reminder(once('2026-12-23'))), late: true }, NOW)).toBe('Since today');
  });
});

describe('scheduleWords', () => {
  it('says what was just chosen or typed', () => {
    expect(scheduleWords(once('2026-12-24', '17:00'), NOW)).toBe('Tomorrow, 5:00 PM');
    expect(scheduleWords(weekly('2026-12-28', [1], '09:00'), NOW)).toBe('Monday, 9:00 AM, weekly');
    expect(scheduleWords(weekly(null, [1], '09:00'), NOW)).toBe('every Monday, 9:00 AM');
    expect(scheduleWords(once(null, '09:00'), NOW)).toBe('9:00 AM');
    expect(scheduleWords(once(null), NOW)).toBe('');
    expect(scheduleWords(null, NOW)).toBe('');
  });
});

describe('whenFound', () => {
  it('says the day it is due, also when it is done or began long ago', () => {
    const found = (schedule: ReminderSchedule | null, extra?: Partial<ReminderItem>) => whenFound(reminder(schedule, extra), NOW);
    expect(found(once('2026-12-22', '17:00'))).toBe('Yesterday, 5:00 PM');
    expect(found(once('2026-12-22', '17:00'), { completed: true })).toBe('Yesterday, 5:00 PM');
    expect(found({ ...once('2026-11-03', '18:00'), repeat: 'daily' })).toBe('Today, 6:00 PM, daily');
    expect(found(null)).toBe('');
  });
});

describe('doneWords', () => {
  it('says when something was done', () => {
    const done = (completedAt?: number | null) => doneWords(reminder(null, { completed: true, completedAt }), NOW);
    expect(done(NOW.getTime() - 60_000)).toBe('done today');
    expect(done(new Date(2026, 11, 22, 20).getTime())).toBe('done yesterday');
    expect(done(new Date(2026, 11, 19, 20).getTime())).toBe('done Dec 19');
    expect(done(null)).toBe('');
    expect(done()).toBe('');
  });
});

describe('addWhen', () => {
  it('goes on behind "Add" and says a full hour without its minutes', () => {
    expect(addWhen(once('2026-12-24', '17:00'), NOW)).toBe('for tomorrow, 5 PM');
    expect(addWhen(once('2026-12-25', '17:30'), NOW)).toBe('for Friday, 5:30 PM');
    expect(addWhen(once('2026-12-23'), NOW)).toBe('for today');
    expect(addWhen(once(null, '09:00'), NOW)).toBe('for 9 AM');
    expect(addWhen(weekly('2026-12-28', [1], '09:00'), NOW)).toBe('for Monday, 9 AM, weekly');
    expect(addWhen(weekly(null, [1], '10:00'), NOW)).toBe('every Monday, 10 AM');
  });

  it('says nothing when nothing was understood', () => {
    expect(addWhen(null, NOW)).toBe('');
    expect(addWhen(once(null), NOW)).toBe('');
  });
});
