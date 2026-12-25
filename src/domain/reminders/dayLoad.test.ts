import { describe, expect, it } from 'vitest';
import { lightWords, loadOfDays, loadWords } from './dayLoad';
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

/** Wednesday to Saturday. It is Tuesday evening, unless a test says something else. */
const DAYS = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
const TUESDAY = new Date(2026, 11, 22, 20);
const WEDNESDAY = new Date(2026, 11, 23, 9, 40);
const counted = (reminders: unknown, { exceptId, now = TUESDAY }: { exceptId?: string; now?: Date } = {}) =>
  [...loadOfDays(reminders, DAYS, now, exceptId).values()].map(({ all, special }) => [all, special]);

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

  it('counts a rhythm that was saved without any day on the weekday it was made', () => {
    const made = { createdAt: new Date(2026, 11, 3, 15).getTime() };
    expect(counted([open(every('weekly', { date: null }), made)])).toEqual([[0, 0], [1, 1], [0, 0], [0, 0]]);
  });

  it('tells what comes almost every day from what makes a day special', () => {
    const almost = [every('daily'), every('weekdays'), every('weekly', { weeklyDays: [1, 2, 3, 4, 5] }), every('custom', { customEvery: 1 })];
    expect(counted(almost.map((schedule) => open(schedule)))).toEqual([[4, 0], [4, 0], [4, 0], [2, 0]]);
    expect(counted([open(every('custom', { customEvery: 2, customUnit: 'days' }))])).toEqual([[1, 1], [0, 0], [1, 1], [0, 0]]);
  });

  it('counts for today all that the list shows under "Today"', () => {
    const under = [
      open(once('2026-12-23')),
      open({ ...once('2026-12-23'), time: '08:00' }),
      open(once('2026-12-20')),
      open(null, { tag: 'Urgent' }),
      open(null, { tag: 'Today' }),
      open(every('daily'))
    ];
    expect(counted([...under, open(null), open(once('2026-12-24'))], { now: WEDNESDAY })).toEqual([[6, 5], [2, 1], [1, 0], [1, 0]]);
    // The evening before, what is late does not stand on Wednesday yet.
    expect(counted(under)[0]).toEqual([3, 2]);
  });

  it('leaves out the one that is being moved', () => {
    const [mine, other] = [open(once('2026-12-24')), open(once('2026-12-24'))];
    expect(counted([mine, other], { exceptId: mine.id })[1]).toEqual([1, 1]);
    const late = open(once('2026-12-22'));
    expect(counted([late, other], { exceptId: late.id, now: WEDNESDAY })[0]).toEqual([0, 0]);
  });

  it('is not thrown off by damaged entries', () => {
    const broken = [null, 7, {}, open('tomorrow' as never), open({ date: 5, repeat: 'daily' } as never), open({ repeat: 'none' } as never)];
    expect(counted([...broken, open(once('2026-12-23'))])).toEqual([[1, 1], [0, 0], [0, 0], [0, 0]]);
    expect(counted(undefined)).toEqual([[0, 0], [0, 0], [0, 0], [0, 0]]);
  });
});

describe('in words', () => {
  it('says what is there, and never "nothing" when something is', () => {
    expect(loadWords()).toBe('nothing there yet');
    expect(loadWords({ all: 2, special: 0 })).toBe('only the daily ones');
    expect(loadWords({ all: 1, special: 1 })).toBe('1 thing there');
  });

  it('says the same number for a day everywhere, also as a hint', () => {
    const several = { all: 4, special: 2 };
    expect([loadWords(several), lightWords(several)]).toEqual(['2 things there', 'only 2 things']);
    expect(lightWords({ all: 1, special: 1 })).toBe('only 1 thing');
    expect(lightWords({ all: 0, special: 0 })).toBe('nothing yet');
    expect(lightWords({ all: 2, special: 0 })).toBe('only the daily ones');
  });
});
