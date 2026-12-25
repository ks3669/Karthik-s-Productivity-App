import { describe, expect, it } from 'vitest';
import { suggestDoNow } from '../../domain/reminders/doNow';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { homeDays } from './days';
import { calmOffers } from './offers';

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
    // What stands first on the Reminders page is offered first.
    const anyDay = [task('shelf', 'Fix the shelf'), task('milk', 'Buy milk')];
    expect(lines(anyDay)).toEqual([
      'any | Fix the shelf | Any day is fine, even today',
      'any | Buy milk | Any day is fine, even today'
    ]);
    expect(lines([...anyDay, task('a', 'Write the report', on('2026-12-23', '15:00'))])).toEqual([
      'next | Write the report | Today at 3:00 PM'
    ]);
    // What is for another day has its day already.
    expect(lines([...anyDay, task('a', 'Dentist', on('2026-12-24', '14:30'))])).toHaveLength(2);
  });

  it('agrees with the list below it on what is late, to the minute and over midnight', () => {
    const all = [task('meeting', 'Team meeting', on('2026-12-23', '10:15')), task('milk', 'Buy milk', on('2026-12-23'))];
    const late = (now: Date) => [
      calmOffers(all, now).filter(({ kind }) => kind === 'late').map(({ title }) => title),
      homeDays(all, now).today.filter(({ isLate }) => isLate).map(({ words }) => words)
    ];
    expect(late(new Date(2026, 11, 23, 10, 15, 59))).toEqual([[], []]);
    expect(late(new Date(2026, 11, 23, 10, 16))).toEqual([['Team meeting'], ['Team meeting']]);
    expect(late(new Date(2026, 11, 23, 23, 59, 59))).toEqual([['Team meeting'], ['Team meeting']]);
    expect(late(new Date(2026, 11, 24))).toEqual([['Team meeting', 'Buy milk'], ['Team meeting', 'Buy milk']]);
  });

  it('still offers the others when some are damaged', () => {
    const damaged = [null, 'Buy milk', { id: 'x' }, { id: 'b', title: 'Broken', completed: false, schedule: { date: 20261223 } }];
    expect(lines([...damaged, task('plants', 'Water the plants', on('2026-12-22'))])).toEqual([
      'late | Water the plants | Since yesterday'
    ]);
    // Its day cannot be read, so it counts as one without a day.
    expect(lines(damaged)).toEqual(['any | Broken | Any day is fine, even today']);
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
