import { describe, expect, it } from 'vitest';
import { groupByDay, inOneList, type ListedReminder } from './listGroups';
import { putDown, type PlaceGroup } from './putDown';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, twenty to three in the afternoon. */
const NOW = new Date(2026, 11, 23, 14, 40);

const on = (date: string | null, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date,
  time,
  repeat: 'none',
  ...more
});
const reminder = (schedule: ReminderSchedule | null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: 'one',
  title: 'One',
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule,
  ...more
});
const listed = (one: ReminderItem, now = NOW): ListedReminder => inOneList(groupByDay([one], now))[0];
const beside = (date: string | null) => listed(reminder(date ? on(date) : null));

/** Puts it down and says in short what it is then. */
function put(one: ReminderItem, group: PlaceGroup, [above, below]: Array<string | null> = [], now = NOW) {
  const place = { group, above: above ? beside(above) : null, below: below ? beside(below) : null };
  const down = putDown(listed(one, now), place, now);
  if ('refuses' in down) return down.refuses;
  const { change, key, words } = down;
  if (!('schedule' in change)) return `stays, ${key}`;
  const { date, time, repeat } = change.schedule ?? on(null);
  return [words || '(nothing)', key, date, time, repeat !== 'none' && repeat].filter(Boolean).join(', ');
}

const LATE = on('2026-12-21', '17:00');
const TODAY = on('2026-12-23', '15:30');
const FRIDAY = on('2026-12-25', '10:00');

describe('putting a reminder into a group by day', () => {
  it('gives it the day of the group, and keeps its time', () => {
    expect(put(reminder(FRIDAY), 'today')).toBe('today, today, 2026-12-23');
    expect(put(reminder(on('2026-12-25', '18:00')), 'today')).toBe('today, today, 2026-12-23, 18:00');
    expect(put(reminder(null), 'today')).toBe('today, today, 2026-12-23');
    expect(put(reminder(FRIDAY), 'anyDay')).toBe('any day, anyDay');
    expect(put(reminder(LATE), 'anyDay')).toBe('any day, anyDay');
  });

  it('changes only the order inside its own group, also for a late one', () => {
    expect(put(reminder(LATE), 'today')).toBe('stays, today');
    expect(put(reminder(TODAY), 'today')).toBe('stays, today');
    expect(put(reminder(null), 'anyDay')).toBe('stays, anyDay');
  });

  it('takes the day of its neighbours among what comes later, and its own one when it is beside that', () => {
    expect(put(reminder(TODAY), 'later', ['2026-12-24', '2026-12-26'])).toBe('tomorrow, day:2026-12-24, 2026-12-24, 15:30');
    expect(put(reminder(TODAY), 'later', [null, '2026-12-26'])).toBe('Saturday, day:2026-12-26, 2026-12-26, 15:30');
    expect(put(reminder(FRIDAY), 'later', ['2026-12-24', '2026-12-25'])).toBe('stays, day:2026-12-25');
    expect(put(reminder(FRIDAY), 'later', ['2026-12-25', '2026-12-26'])).toBe('stays, day:2026-12-25');
    expect(put(reminder(FRIDAY), 'later', ['2026-12-26', '2027-01-04'])).toBe('Saturday, day:2026-12-26, 2026-12-26, 10:00');
    expect(put(reminder(FRIDAY), 'later', ['2027-01-04', null])).toBe('Jan 4, day:2027-01-04, 2027-01-04, 10:00');
  });

  it('means tomorrow where nothing comes later yet', () => {
    expect(put(reminder(null), 'later')).toBe('tomorrow, day:2026-12-24, 2026-12-24');
    expect(put(reminder(FRIDAY), 'later')).toBe('stays, day:2026-12-25');
  });

  it('moves a whole rhythm along, and says the day it really stands on', () => {
    const mondays = reminder(on('2026-12-28', '18:00', { repeat: 'weekly', weeklyDays: [1] }));
    expect(put(mondays, 'today')).toBe('today, today, 2026-12-23, 18:00, weekly');
    const workdays = reminder(on('2026-12-23', '16:00', { repeat: 'weekdays' }));
    expect(put(workdays, 'later', ['2026-12-26'])).toBe('Monday, day:2026-12-28, 2026-12-28, 16:00, weekdays');
  });

  it('says why one that belongs to today without a day cannot lose it', () => {
    const urgent = 'Urgent ones without a day stay in Today';
    expect(put(reminder(null, { tag: 'Urgent' }), 'anyDay')).toBe(urgent);
    expect(put(reminder(FRIDAY, { tag: 'Urgent' }), 'anyDay')).toBe(urgent);
    expect(put(reminder(null, { tag: 'Today' }), 'anyDay')).toBe('It is marked for today');
  });
});

describe('putting a reminder into a part of today', () => {
  it('gives it the usual time of that part, or the next half hour', () => {
    expect(put(reminder(TODAY), 'part:evening')).toBe('6 PM, 2026-12-23, 18:00');
    expect(put(reminder(on('2026-12-23')), 'part:afternoon')).toBe('3 PM, 2026-12-23, 15:00');
    expect(put(reminder(LATE), 'part:night')).toBe('9 PM, 2026-12-23, 21:00');
    expect(put(reminder(FRIDAY, { tag: 'Today' }), 'part:evening')).toBe('6 PM, 2026-12-23, 18:00');
    expect(put(reminder(null, { tag: 'Today' }), 'part:evening')).toBe('6 PM, 2026-12-23, 18:00');
  });

  it('changes nothing in the part it stands in, because there the clock decides', () => {
    expect(put(reminder(TODAY), 'part:afternoon')).toBe('stays, null');
    expect(put(reminder(on('2026-12-23', '09:00')), 'part:morning')).toBe('stays, null');
  });

  it('keeps its own hour from another day when that belongs to this part', () => {
    expect(put(reminder(on('2026-12-25', '16:15')), 'part:afternoon')).toBe('4:15 PM, 2026-12-23, 16:15');
    expect(put(reminder(on('2026-12-25', '13:00')), 'part:afternoon')).toBe('3 PM, 2026-12-23, 15:00');
    expect(put(reminder(on('2026-12-25', '10:00')), 'part:evening')).toBe('6 PM, 2026-12-23, 18:00');
  });

  it('takes the time away from what would have to wait, once somebody puts it to what can be done now', () => {
    expect(put(reminder(on('2026-12-23', '18:00')), 'now')).toBe('any time, today, 2026-12-23');
    expect(put(reminder(on('2026-12-25', '18:00')), 'now')).toBe('any time, today, 2026-12-23');
    expect(put(reminder(on('2026-12-25', '16:15')), 'now')).toBe('today, today, 2026-12-23, 16:15');
    expect(put(reminder(TODAY), 'now')).toBe('stays, today');
    expect(put(reminder(LATE), 'now')).toBe('stays, today');
    expect(put(reminder(null), 'now')).toBe('today, today, 2026-12-23');
  });

  it('takes nothing where the time is over', () => {
    expect(put(reminder(TODAY), 'part:morning')).toBe('It is too late for that today');
    const lateAtNight = new Date(2026, 11, 23, 23, 40);
    expect(put(reminder(on('2026-12-23')), 'part:night', [], lateAtNight)).toBe('It is too late for that today');
  });

  it('takes the time away in the group for any time, and keeps the order there', () => {
    expect(put(reminder(TODAY), 'part:anyTime')).toBe('any time, today, 2026-12-23');
    expect(put(reminder(on('2026-12-23')), 'part:anyTime')).toBe('stays, today');
    expect(put(reminder(LATE), 'part:anyTime')).toBe('stays, today');
    expect(put(reminder(FRIDAY, { tag: 'Today' }), 'part:anyTime')).toBe('any time, today, 2026-12-23');
  });

  it('leaves a rhythm as it is that comes today anyway', () => {
    const everyOtherDay = on('2026-12-21', '16:00', { repeat: 'custom', customEvery: 2, customUnit: 'days' });
    expect(put(reminder(everyOtherDay), 'part:evening')).toBe('6 PM, 2026-12-21, 18:00, custom');
    expect(put(reminder(everyOtherDay), 'part:anyTime')).toBe('any time, today, 2026-12-21, custom');
  });
});

describe('putting a reminder into a category', () => {
  const category = (one: ReminderItem, group: PlaceGroup) => {
    const down = putDown(listed(one), { group, above: null, below: null }, NOW);
    return 'refuses' in down ? down.refuses : [down.words, down.key, down.change];
  };

  it('gives it that category and leaves its day alone', () => {
    expect(category(reminder(FRIDAY), 'category:finance')).toEqual(['Finance', 'category:finance', { category: 'finance' }]);
    expect(category(reminder(null, { category: 'work' }), 'category:none')).toEqual(['No category', 'category:none', { category: null }]);
  });

  it('changes only the order inside its own category', () => {
    expect(category(reminder(TODAY, { category: 'work' }), 'category:work')).toEqual(['', 'category:work', {}]);
    expect(category(reminder(null), 'category:none')).toEqual(['', 'category:none', {}]);
  });
});
