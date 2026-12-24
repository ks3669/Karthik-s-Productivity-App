import { describe, expect, it } from 'vitest';
import { loadOfDays, loadWords } from './dayLoad';
import type { ReminderItem, ReminderSchedule } from './types';

let ids = 0;
const open = (schedule: ReminderSchedule | null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: `r${(ids += 1)}`,
  title: 'One',
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule,
  ...more
});
const once = (date: string | null): ReminderSchedule => ({ date, time: null, repeat: 'none' });
const every = (repeat: ReminderSchedule['repeat'], more = {}): ReminderSchedule => ({ date: '2026-12-21', time: null, repeat, ...more });

/** Wednesday to Saturday. */
const DAYS = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
const counted = (reminders: unknown, exceptId?: string) =>
  [...loadOfDays(reminders, DAYS, exceptId).values()].map(({ all, special }) => [all, special]);

describe('how much is on a day', () => {
  it('counts what is open and really falls on it', () => {
    expect(
      counted([
        open(once('2026-12-24')),
        open(once('2026-12-24')),
        open(once('2026-12-24'), { completed: true }),
        open(once('2026-12-22')),
        open(once(null)),
        open(null),
        open(every('weekly', { weeklyDays: [5] }))
      ])
    ).toEqual([[0, 0], [2, 2], [1, 1], [0, 0]]);
  });

  it('tells what comes almost every day from what makes a day special', () => {
    const almost = [every('daily'), every('weekdays'), every('weekly', { weeklyDays: [1, 2, 3, 4, 5] }), every('custom', { customEvery: 1 })];
    expect(counted(almost.map((schedule) => open(schedule)))).toEqual([[4, 0], [4, 0], [4, 0], [2, 0]]);
    expect(counted([open(every('custom', { customEvery: 2, customUnit: 'days' }))])).toEqual([[1, 1], [0, 0], [1, 1], [0, 0]]);
  });

  it('leaves out the one that is being moved', () => {
    const [mine, other] = [open(once('2026-12-24')), open(once('2026-12-24'))];
    expect(counted([mine, other], mine.id)[1]).toEqual([1, 1]);
  });

  it('is not thrown off by damaged entries', () => {
    const broken = [null, 7, {}, open('tomorrow' as never), open({ date: 5, repeat: 'daily' } as never), open({ repeat: 'none' } as never)];
    expect(counted([...broken, open(once('2026-12-23'))])).toEqual([[1, 1], [0, 0], [0, 0], [0, 0]]);
    expect(counted(undefined)).toEqual([[0, 0], [0, 0], [0, 0], [0, 0]]);
  });
});

describe('in words', () => {
  it('says what is there, and never "nothing" when something is', () => {
    expect(loadWords({ all: 0, special: 0 })).toBe('nothing there yet');
    expect(loadWords()).toBe('nothing there yet');
    expect(loadWords({ all: 2, special: 0 })).toBe('only the daily ones');
    expect(loadWords({ all: 1, special: 1 })).toBe('1 thing there');
    expect(loadWords({ all: 4, special: 2 })).toBe('4 things there');
  });
});
