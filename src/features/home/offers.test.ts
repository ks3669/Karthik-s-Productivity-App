import { describe, expect, it } from 'vitest';
import { suggestDoNow } from '../../domain/reminders/doNow';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { calmOffers, daysToMoveTo } from './offers';

/** Wednesday December 23, 2026, 10:15 in the morning. */
const NOW = new Date(2026, 11, 23, 10, 15);

const on = (date: string | null, time: string | null = null, repeat: ReminderSchedule['repeat'] = 'none') =>
  ({ date, time, repeat }) as ReminderSchedule;
const task = (id: string, title: string, schedule: ReminderSchedule | null = null, more: Partial<ReminderItem> = {}) =>
  ({ id, title, tag: 'General', completed: false, subReminders: [], schedule, ...more }) as ReminderItem;
const lines = (reminders: unknown) => calmOffers(reminders, NOW).map(({ kind, title, detail }) => `${kind} | ${title} | ${detail}`);

const FULL_DAY = [
  task('next', 'Write the report', on('2026-12-23', '15:00')),
  task('c1', 'Call the dentist'),
  task('c2', 'Call mom back'),
  task('c3', 'Call the plumber'),
  task('meeting', 'Team meeting', on('2026-12-23', '08:00')),
  task('plants', 'Water the plants', on('2026-12-22'))
];

describe('what the start card offers', () => {
  it('is what the day needs most, in the same order as before, and never called "overdue"', () => {
    expect(lines(FULL_DAY)).toEqual([
      'late | Water the plants | Since yesterday',
      'batch | 3 Quick Calls | Call the dentist, Call mom back, Call the plumber',
      'next | Write the report | Today at 3:00 PM',
      'late | Team meeting | Since 8:00 AM'
    ]);
    const plain = ({ key, ids, kind, title, missed }: ReturnType<typeof suggestDoNow>[number]) => ({ key, ids, kind, title, missed });
    expect(calmOffers(FULL_DAY, NOW).map((offer) => plain(offer as never))).toEqual(suggestDoNow(FULL_DAY, NOW).map(plain));
  });

  it('says in words when it is, also for what comes again and for what has no time', () => {
    expect(lines([task('a', 'Pay the bill', on('2026-12-21', '17:00'))])).toEqual(['late | Pay the bill | Since Dec 21, 5:00 PM']);
    expect(lines([task('a', 'Take the pills', on('2026-12-20', '08:00', 'daily'))])).toEqual(['late | Take the pills | Since 8:00 AM, daily']);
    expect(lines([task('a', 'Take the pills', on('2026-12-23', '18:00', 'daily'))])).toEqual(['next | Take the pills | Today at 6:00 PM, daily']);
    expect(lines([task('a', 'Buy milk', on('2026-12-23'))])).toEqual(['next | Buy milk | Any time today']);
    expect(lines([task('a', 'Buy milk', null, { tag: 'Today' })])).toEqual(['next | Buy milk | Any time today']);
  });

  it('falls back to what has no day, but only when nothing else is there', () => {
    // New ones are saved at the front. The one that waits longest is offered first, as on the Reminders page.
    const anyDay = [task('shelf', 'Fix the shelf'), task('milk', 'Buy milk')];
    expect(lines(anyDay)).toEqual([
      'any | Buy milk | Any day is fine, even today',
      'any | Fix the shelf | Any day is fine, even today'
    ]);
    expect(lines([...anyDay, task('a', 'Write the report', on('2026-12-23', '15:00'))])).toEqual([
      'next | Write the report | Today at 3:00 PM'
    ]);
    // What is for another day has its day already.
    expect(lines([...anyDay, task('a', 'Dentist', on('2026-12-24', '14:30'))])).toHaveLength(2);
  });

  it('offers nothing when everything is done, for later, without words or damaged', () => {
    expect(lines([])).toEqual([]);
    expect(lines(null)).toEqual([]);
    expect(lines('not a list')).toEqual([]);
    expect(lines([
      task('a', 'Buy milk', null, { completed: true }),
      task('b', 'Dentist', on('2026-12-24')),
      task('c', '   '),
      null,
      { id: 'd' }
    ])).toEqual([]);
  });
});

describe('the days a late one can move to', () => {
  it.each([
    ['a Wednesday', new Date(2026, 11, 23, 10), ['2026-12-23 Today', '2026-12-24 Tomorrow', '2026-12-26 Saturday']],
    ['a Friday, when the weekend is tomorrow', new Date(2026, 11, 25, 10), ['2026-12-25 Today', '2026-12-26 Tomorrow', '2026-12-28 Monday']],
    ['a Saturday', new Date(2026, 11, 26, 10), ['2026-12-26 Today', '2026-12-27 Tomorrow', '2026-12-28 Monday']],
    ['a Sunday', new Date(2026, 11, 27, 10), ['2026-12-27 Today', '2026-12-28 Tomorrow', '2027-01-02 Saturday']],
    ['the last evening of a year', new Date(2026, 11, 31, 23, 59), ['2026-12-31 Today', '2027-01-01 Tomorrow', '2027-01-02 Saturday']]
  ])('are three different ones on %s', (_, now, days) => {
    expect(daysToMoveTo(now).map(({ day, name }) => `${day} ${name}`)).toEqual(days);
  });
});
