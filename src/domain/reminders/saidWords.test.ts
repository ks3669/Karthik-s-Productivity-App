import { describe, expect, it } from 'vitest';
import { applyPostponeToReminder } from './overdue';
import { addedWords, comesBackWords, moveOthersWords, movedTogetherWords, movedWords, updatedWords } from './saidWords';
import type { ReminderItem, ReminderSchedule, RepeatFrequency } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (schedule: ReminderSchedule | null, extra: Partial<ReminderItem> = {}): ReminderItem => ({
  id: 'one',
  title: 'One',
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule,
  ...extra
});
const on = (date: string | null, time: string | null = null, repeat: RepeatFrequency = 'none', more = {}): ReminderSchedule => ({
  date,
  time,
  repeat,
  ...more
});
const moved = (before: ReminderSchedule | null, after: ReminderSchedule | null) =>
  movedWords(reminder(before), reminder(after), NOW);

describe('after a reminder was moved', () => {
  it('names the new day when only the day is another one', () => {
    expect(moved(on('2026-12-22', '17:00'), on('2026-12-24', '17:00'))).toBe('Moved to tomorrow');
    expect(moved(null, on('2026-12-26'))).toBe('Moved to Saturday');
    expect(moved(on('2026-12-24', '10:00', 'daily'), on('2027-01-04', '10:00', 'daily'))).toBe('Moved to Jan 4');
  });

  it('does not mention a time that was over anyway', () => {
    expect(moved(on('2026-12-22', '08:00'), on('2026-12-23'))).toBe('Moved to today');
  });

  it('says everything when the time or the rhythm is new', () => {
    expect(moved(on('2026-12-24'), on('2026-12-24', '15:00'))).toBe('Set for tomorrow, 3:00 PM');
    expect(moved(null, on('2026-12-25', '10:00', 'weekly'))).toBe('Set for Friday, 10:00 AM, weekly');
    expect(moved(on('2026-12-24', '15:00'), on('2026-12-25'))).toBe('Set for Friday');
    expect(moved(on('2026-12-23', '17:00'), on('2026-12-23'))).toBe('Any time today is fine');
    expect(moved(on('2026-12-24', '17:00'), on('2026-12-24'))).toBe('Set for tomorrow');
    expect(moved(null, on(null, '15:00'))).toBe('Set for 3:00 PM');
  });

  it('says so when no day is left, and nothing when nothing changed', () => {
    expect(moved(on('2026-12-24', '15:00'), null)).toBe('Any day is fine now');
    expect(moved(on('2026-12-24', '15:00'), on('2026-12-24', '15:00'))).toBeNull();
    expect(moved(null, null)).toBeNull();
    expect(moved(on('2026-12-24', '', 'weekly', { weeklyDays: [] }), on('2026-12-24', null, 'weekly'))).toBeNull();
  });

  it('never promises a day on which it does not come', () => {
    const everyMonday = reminder(on('2026-12-21', null, 'weekly', { weeklyDays: [1] }));
    const tomorrow = applyPostponeToReminder(everyMonday, '2026-12-24', NOW);
    expect(movedWords(everyMonday, tomorrow, NOW)).toBe('Moved to Monday');
  });
});

describe('after a rhythm was moved', () => {
  const weekly = (date: string, ...weeklyDays: number[]) => on(date, '18:00', 'weekly', { weeklyDays });
  const every = (date: string, customEvery: number, customUnit: string) => on(date, null, 'custom', { customEvery, customUnit });

  it('says that it is for good, with every day it comes on', () => {
    const mondays = weekly('2026-12-28', 1);
    expect(moved(mondays, weekly('2026-12-24', 4))).toBe('Every Thursday from now on');
    expect(moved(weekly('2026-12-28', 1, 3), weekly('2026-12-24', 3, 4))).toBe('Every Wednesday and Thursday from now on');
    expect(moved(mondays, weekly('2026-12-28', 1, 3, 5))).toBe('Every Monday, Wednesday and Friday from now on');
    // Without a saved weekday it is the one of its first day.
    expect(moved(on('2026-12-28', null, 'weekly'), on('2026-12-26', null, 'weekly'))).toBe('Every Saturday from now on');
  });

  it('says it for months, years and rhythms of its own too', () => {
    expect(moved(on('2026-12-05', null, 'monthly'), on('2026-12-28', null, 'monthly'))).toBe('Every month on the 28th from now on');
    expect(moved(on('2027-03-03', null, 'yearly'), on('2027-04-01', null, 'yearly'))).toBe('Every year on April 1 from now on');
    expect(moved(every('2026-12-21', 2, 'weeks'), every('2026-12-24', 2, 'weeks'))).toBe('Every 2 weeks on Thursday from now on');
    expect(moved(every('2026-12-05', 3, 'months'), every('2027-01-22', 3, 'months'))).toBe('Every 3 months on the 22nd from now on');
    expect(moved(every('2026-12-05', 1, 'years'), every('2026-12-31', 1, 'years'))).toBe('Every year on December 31 from now on');
  });

  it('names the first day when it could have come earlier', () => {
    expect(moved(weekly('2026-12-28', 1), weekly('2026-12-30', 3))).toBe('Every Wednesday from December 30 on');
    expect(moved(weekly('2026-12-28', 1), weekly('2027-01-14', 4))).toBe('Every Thursday from January 14 on');
    expect(moved(on('2026-12-05', null, 'monthly'), on('2027-01-28', null, 'monthly'))).toBe('Every month on the 28th from January 28 on');
    expect(moved(on('2026-12-05', null, 'monthly'), on('2027-01-03', null, 'monthly'))).toBe('Every month on the 3rd from now on');
  });

  it('adds the time when that is another one as well', () => {
    const later = { ...weekly('2026-12-24', 4), time: '19:00' };
    expect(moved(weekly('2026-12-28', 1), later)).toBe('Every Thursday at 7:00 PM from now on');
    expect(moved(weekly('2026-12-28', 1), { ...later, time: null })).toBe('Every Thursday from now on');
    expect(moved(weekly('2026-12-24', 4), later)).toBe('Set for tomorrow, 7:00 PM, weekly');
  });

  it('does not say it when the rhythm goes on as it was', () => {
    expect(moved(weekly('2026-12-28', 1, 3), weekly('2026-12-30', 1, 3))).toBe('Moved to Dec 30');
    expect(moved(on('2026-12-05', null, 'monthly'), on('2027-01-05', null, 'monthly'))).toBe('Moved to Jan 5');
    expect(moved(every('2026-12-21', 3, 'days'), every('2026-12-24', 3, 'days'))).toBe('Moved to tomorrow');
    expect(moved(on('2026-12-24', null, 'weekdays'), on('2026-12-28', null, 'weekdays'))).toBe('Moved to Monday');
    // The last day of February stood in for the 31st, and March has one.
    const february = on('2027-02-28', null, 'monthly', { monthDay: { day: 31, date: '2027-02-28' } });
    expect(moved(february, on('2027-03-31', null, 'monthly'))).toBe('Moved to Mar 31');
    expect(moved(february, on('2027-03-28', null, 'monthly'))).toBe('Every month on the 28th from March 28 on');
  });

  it('names the new rhythm when it is another one', () => {
    expect(moved(weekly('2026-12-28', 1), on('2026-12-28', '18:00', 'daily'))).toBe('Set for Monday, 6:00 PM, daily');
    expect(moved(every('2026-12-24', 2, 'weeks'), every('2026-12-25', 3, 'weeks'))).toBe('Set for Friday, every 3 weeks');
  });
});

describe('after several were moved together', () => {
  const late = (id: string, more = {}) => reminder(on('2026-12-21', '17:00'), { id, ...more });
  const toTomorrow = (item: ReminderItem) => applyPostponeToReminder(item, '2026-12-24', NOW);

  it('counts them', () => {
    expect(movedTogetherWords([late('a')].map(toTomorrow), NOW)).toBe('Moved to tomorrow');
    expect(movedTogetherWords(['a', 'b'].map((id) => toTomorrow(late(id))), NOW)).toBe('Both moved to tomorrow');
    expect(movedTogetherWords(['a', 'b', 'c'].map((id) => toTomorrow(late(id))), NOW)).toBe('All 3 moved to tomorrow');
  });

  it('leaves the day out when they do not all stand on the same one', () => {
    const everyMonday = late('m', { schedule: on('2026-12-21', null, 'weekly', { weeklyDays: [1] }) });
    expect(movedTogetherWords([late('a'), everyMonday].map(toTomorrow), NOW)).toBe('Both moved');
  });

  it('says when the rhythm comes back of which only the missed turn went there', () => {
    const today = reminder(on('2026-12-23'));
    const mondays = reminder(on('2026-12-28', '08:00', 'weekly', { weeklyDays: [1] }));
    const birthday = reminder(on('2027-12-22', null, 'yearly'));
    expect(movedTogetherWords([today], NOW, [mondays])).toBe('Moved to today, and it comes back on Monday');
    expect(movedTogetherWords([today], NOW, [birthday])).toBe('Moved to today, and it comes back on December 22, 2027');
    expect(movedTogetherWords([today, today], NOW, [mondays])).toBe('Both moved to today, just this once');
    expect(movedTogetherWords([today, today, today, today], NOW, [mondays, birthday])).toBe('All 4 moved to today, just this once');
  });

  it('says of one that goes on with its next turn when that is, also when that is another day', () => {
    const thursdays = reminder(on('2026-12-24', '08:00', 'weekly', { weeklyDays: [4] }));
    expect(movedTogetherWords([thursdays], NOW)).toBe('It comes back tomorrow');
    expect(movedTogetherWords([thursdays, toTomorrow(late('a'))], NOW)).toBe('Both moved to tomorrow');
  });

  it('offers to take the other late ones along', () => {
    expect(moveOthersWords(1)).toBe('Move the other late one too');
    expect(moveOthersWords(4)).toBe('Move the other 4 late ones too');
  });
});

describe('after a rhythm without any day was done', () => {
  it('counts from the day it was made', () => {
    const made = { createdAt: new Date(2026, 11, 7, 15).getTime() };
    expect(comesBackWords(reminder(on(null, null, 'weekly'), made), NOW.getTime(), NOW)).toBe('on Monday');
  });
});

describe('after one was added', () => {
  it('says where to find it', () => {
    expect(addedWords(reminder(on('2026-12-24', '15:00')), NOW)).toBe('Added for tomorrow, 3:00 PM');
    expect(addedWords(reminder(on('2026-12-28', null, 'weekly', { weeklyDays: [1] })), NOW)).toBe('Added for Monday, weekly');
    expect(addedWords(reminder(null), NOW)).toBe('Added for any day');
    expect(addedWords(reminder(null, { tag: 'Urgent' }), NOW)).toBe('Added for today');
  });

  it('names the new day of one that was there before its title, because a phone cuts the end', () => {
    expect(updatedWords(reminder(on('2026-12-24', '17:00')), NOW)).toBe('Updated to tomorrow, 5:00 PM: One');
    expect(updatedWords(reminder(on('2026-12-28')), NOW)).toBe('Updated to Monday: One');
    expect(updatedWords(reminder(on('2026-12-28', null, 'weekly', { weeklyDays: [1] })), NOW)).toBe('Updated to Monday, weekly: One');
  });
});

describe('when a repeating one comes back', () => {
  const back = (schedule: ReminderSchedule | null) => comesBackWords(reminder(schedule), NOW.getTime(), NOW);

  it('names the next day, and nothing for one that does not repeat', () => {
    expect(back(on('2026-12-21', '08:00', 'daily'))).toBe('tomorrow');
    expect(back(on('2026-12-18', null, 'weekly', { weeklyDays: [5] }))).toBe('on Friday');
    expect(back(on('2026-12-01', null, 'monthly'))).toBe('on January 1');
    expect(back(on('2026-12-23'))).toBeNull();
    expect(back(null)).toBeNull();
  });
});
