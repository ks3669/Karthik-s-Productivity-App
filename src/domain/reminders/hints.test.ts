import { describe, expect, it } from 'vitest';
import { asksForDay, freeTime, lightDay, usualPerDay } from './hints';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const at = (hour: number, minute = 0) => new Date(2026, 11, 23, hour, minute);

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
const on = (day: string | null, time: string | null = null): ReminderSchedule => ({ date: day, time, repeat: 'none' });
const daily = (time: string | null = null): ReminderSchedule => ({ date: '2026-12-01', time, repeat: 'daily' });
const several = (count: number, day: string) => Array.from({ length: count }, () => open(on(day)));
/** Something that was finished so many days ago. */
const doneBefore = (days: number, more: Partial<ReminderItem> = {}) =>
  open(null, { completed: true, completedAt: new Date(2026, 11, 23 - days, 15).getTime(), ...more });
/** So many finished on each day before today, yesterday first. */
const history = (...counts: number[]) =>
  counts.flatMap((count, index) => Array.from({ length: count }, () => doneBefore(index + 1)));

const mine = open(null, { id: 'mine' });
const hint = (others: unknown[], one: ReminderItem = mine, now = NOW) => lightDay([one, ...others], one.id, now);
const dayAndWords = (...given: Parameters<typeof hint>) => {
  const found = hint(...given);
  return found && [found.day, found.words];
};

describe('how much somebody usually finishes in a day', () => {
  it('is what every second day reached, over the last four weeks', () => {
    expect(usualPerDay(history(4, 4, 3, 3, 3, 0, 1), NOW)).toBe(3);
    // One day of tidying up changes nothing.
    expect(usualPerDay(history(1, 1, 1, 2, 1, 0, 0, 2), NOW)).toBe(1);
    expect(usualPerDay(history(40, 1, 1, 2, 1, 0, 0, 2), NOW)).toBe(1);
    // Longer ago than four weeks does not count any more.
    const longAgo = Array.from({ length: 9 }, () => doneBefore(29));
    expect(usualPerDay([...history(2, 2, 2, 2, 2, 2, 2), ...longAgo], NOW)).toBe(2);
  });

  it('is not known from a few days, from today, or for somebody who mostly finishes nothing', () => {
    expect(usualPerDay(history(5, 5, 5, 5, 5, 5), NOW)).toBeNull();
    expect(usualPerDay([...history(3, 3), ...Array.from({ length: 6 }, () => doneBefore(0))], NOW)).toBeNull();
    expect(usualPerDay(history(0, 0, 9, 0, 0, 0, 9), NOW)).toBeNull();
    expect(usualPerDay([], NOW)).toBeNull();
  });

  it('leaves out what comes every day, and everything it cannot read', () => {
    const plants = Array.from({ length: 28 }, (_, index) => doneBefore(index + 1, { schedule: daily() }));
    expect(usualPerDay(plants, NOW)).toBeNull();
    const broken = [null, 5, {}, { completedAt: 'yesterday' }, { completedAt: NaN }, { completedAt: Infinity }, doneBefore(-3)];
    expect(usualPerDay([...broken, ...history(1, 1, 1, 1, 1, 1, 1)], NOW)).toBe(1);
    expect(usualPerDay(undefined, NOW)).toBeNull();
  });
});

describe('who gets a hint', () => {
  const asks = (schedule: ReminderSchedule | null, more: Partial<ReminderItem> = {}) => {
    const one = open(schedule, more);
    return asksForDay([one], one.id, NOW);
  };

  it('is what has no day yet, and what is late', () => {
    expect(asks(null)).toBe(true);
    expect(asks(on(null, '17:00'))).toBe(true);
    expect(asks(on('2026-12-20'))).toBe(true);
    expect(asks(on('2026-12-23', '08:00'))).toBe(true);
  });

  it('is not what has its day, what comes again and again, or what is finished', () => {
    expect(asks(on('2026-12-23', '15:00'))).toBe(false);
    expect(asks(on('2026-12-30'))).toBe(false);
    expect(asks(daily('08:00'))).toBe(false);
    expect(asks({ date: '2026-12-14', time: null, repeat: 'weekly', weeklyDays: [1] })).toBe(false);
    expect(asks(on('2026-12-20'), { completed: true })).toBe(false);
    expect(asksForDay([], 'gone', NOW)).toBe(false);
    expect(asksForDay(undefined, undefined, NOW)).toBe(false);
  });
});

describe('the near day with less on it than usual', () => {
  const usualIsThree = history(3, 3, 3, 3, 3, 3, 3);

  it('is the nearest one, not the emptiest: later must never look better than soon', () => {
    expect(dayAndWords([...usualIsThree, ...several(2, '2026-12-23')])).toEqual(['2026-12-23', 'only 2 things']);
    expect(dayAndWords([...usualIsThree, ...several(3, '2026-12-23'), ...several(1, '2026-12-24')])).toEqual([
      '2026-12-24',
      'only 1 thing'
    ]);
    expect(dayAndWords([...usualIsThree, ...several(3, '2026-12-23'), ...several(5, '2026-12-24')])).toEqual([
      '2026-12-25',
      'nothing yet'
    ]);
  });

  it('counts for today what is late and what is meant for today, because that stands there as well', () => {
    const late = open(on('2026-12-20'));
    const urgent = open(null, { tag: 'Urgent' });
    expect(dayAndWords([...usualIsThree, late, urgent, open(on('2026-12-23'))])).toEqual(['2026-12-24', 'nothing yet']);
    expect(dayAndWords([...usualIsThree, late, urgent])).toEqual(['2026-12-23', 'only 2 things']);
  });

  it('does not count the one it is for', () => {
    const late = open(on('2026-12-22'));
    expect(dayAndWords([...several(1, '2026-12-23'), ...several(2, '2026-12-24')], late)).toEqual(['2026-12-23', 'only 1 thing']);
  });

  it('knows no usual yet at the beginning. Then a day with one thing or none is a light one', () => {
    expect(dayAndWords([...several(1, '2026-12-23'), ...several(4, '2026-12-24')])).toEqual(['2026-12-23', 'only 1 thing']);
    expect(dayAndWords([...several(2, '2026-12-23'), ...several(4, '2026-12-24')])).toEqual(['2026-12-25', 'nothing yet']);
    // Who usually finishes one thing in a day has enough with one.
    expect(dayAndWords([...history(1, 1, 1, 1, 1, 1, 1), ...several(1, '2026-12-23')])).toEqual(['2026-12-24', 'nothing yet']);
  });

  it('leaves today alone in the evening', () => {
    const others = several(1, '2026-12-23');
    expect(dayAndWords(others, mine, at(16, 59))).toEqual(['2026-12-23', 'only 1 thing']);
    expect(dayAndWords(others, mine, at(17))).toEqual(['2026-12-24', 'nothing yet']);
  });

  it('says nothing when all near days are alike, when none is light, or when nobody asked', () => {
    expect(hint([])).toBeNull();
    // What is further away than a week does not make them different, and neither does what comes daily.
    expect(hint([open(on('2026-12-30')), open(daily())])).toBeNull();
    const full = ['23', '24', '25', '26', '27', '28', '29'].flatMap((day, index) => several(3 + index, `2026-12-${day}`));
    expect(hint([...usualIsThree, ...full])).toBeNull();
    expect(hint(several(1, '2026-12-23'), open(on('2026-12-28')))).toBeNull();
    expect(lightDay(undefined, 'mine', NOW)).toBeNull();
  });

  it('says how it was counted, and only what it knows', () => {
    const today = several(2, '2026-12-23');
    expect(hint([...usualIsThree, ...today])?.why).toBe('Counted from your reminders. You usually finish about 3 in a day.');
    expect(hint([...several(1, '2026-12-23')])?.why).toBe('Counted from your reminders.');
    expect(hint([...usualIsThree, ...today, open(daily())])?.why).toBe(
      'Counted from your reminders, without the daily ones. You usually finish about 3 in a day.'
    );
    const onlyDaily = hint([...several(4, '2026-12-23'), open(daily())]);
    expect([onlyDaily?.day, onlyDaily?.words, onlyDaily?.why]).toEqual(['2026-12-24', 'only the daily ones', 'Counted from your reminders.']);
  });
});

describe('the first time of a day with nothing near it', () => {
  const tomorrow = '2026-12-24';
  const free = (others: unknown[], schedule: ReminderSchedule | null = on(tomorrow), now = NOW) =>
    freeTime([mine, ...others], schedule, now, 'mine');

  it('is the first of the quick times with nothing within an hour of it', () => {
    expect(free([open(on(tomorrow, '09:30'))])).toBe('13:00');
    expect(free([open(on(tomorrow, '10:00'))])).toBe('13:00');
    expect(free([open(on(tomorrow, '10:01'))])).toBeNull();
    expect(free([open(on(tomorrow, '12:15')), open(daily('09:00')), open(on(tomorrow, '18:45'))])).toBe('21:00');
  });

  it('knows on which day one comes that was saved without any', () => {
    const made = { createdAt: new Date(2026, 11, 3, 15).getTime() };
    const weekly = { date: null, time: '09:30', repeat: 'weekly' } as const;
    expect(free([open(weekly, made)])).toBe('13:00');
    expect(free([open(weekly, { createdAt: new Date(2026, 11, 4, 15).getTime() })])).toBeNull();
  });

  it('says nothing when all of them are free, or none', () => {
    expect(free([])).toBeNull();
    expect(free([open(on(tomorrow)), open(on('2026-12-25', '09:00')), open(on(tomorrow, '09:00'), { completed: true })])).toBeNull();
    expect(free(['09:00', '13:00', '18:00', '21:00'].map((time) => open(on(tomorrow, time))))).toBeNull();
  });

  it('offers for today only what is still ahead', () => {
    const today = on('2026-12-23');
    expect(free([open(on('2026-12-23', '09:00'))], today)).toBeNull();
    expect(free([open(on('2026-12-23', '13:30'))], today)).toBe('18:00');
    expect(free([open(on('2026-12-23', '18:00'))], today, at(17, 30))).toBe('21:00');
    expect(free([open(on('2026-12-23', '21:00'))], today, at(21, 30))).toBeNull();
  });

  it('is only for a day that is chosen and has no time yet', () => {
    const busy = [open(on(tomorrow, '09:00')), open(on('2026-12-22', '09:00'))];
    expect(free(busy)).toBe('13:00');
    expect(free(busy, on(tomorrow, '20:00'))).toBeNull();
    expect(free(busy, null)).toBeNull();
    expect(free(busy, on('2026-12-22'))).toBeNull();
    expect(free(busy, { date: tomorrow, time: null, repeat: 'daily' })).toBeNull();
  });

  it('does not count the one it is for, and is not thrown off by damaged entries', () => {
    const same = open(on(tomorrow, '09:00'), { id: 'mine' });
    expect(freeTime([same], on(tomorrow), NOW, 'mine')).toBeNull();
    const broken = [null, 7, {}, open({ date: 5, time: 9, repeat: 'none' } as never)];
    expect(free([...broken, open(on(tomorrow, '09:00'))])).toBe('13:00');
    expect(freeTime(undefined, on(tomorrow), NOW)).toBeNull();
  });
});
