import { describe, expect, it } from 'vitest';
import { fallsOnSomeDay } from '../../../domain/reminders/occurrence';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import {
  daysOnShow,
  fillDays,
  firstOf,
  monthOnShow,
  specialFirst,
  turnOf,
  withoutDay,
  type CalendarView
} from './calendarModel';

function makeScheduled(id: string, title: string, date: string, time?: string): ReminderItem {
  return {
    id,
    title,
    tag: 'General',
    completed: false,
    subReminders: [],
    schedule: { date, time: time ?? null, repeat: 'none' }
  };
}

/** One named like its id, with any schedule, also a damaged one. */
const planned = (id: string, schedule: Partial<ReminderSchedule> | null): ReminderItem => ({
  ...makeScheduled(id, id, ''),
  schedule: schedule && ({ date: null, time: null, repeat: 'none', ...schedule } as ReminderSchedule)
});
const ids = (items: readonly { reminder: ReminderItem }[] | undefined) => items?.map(({ reminder }) => reminder.id);
const show = (items: ReminderItem[], view: CalendarView, offset: number, now: Date) =>
  fillDays(daysOnShow(view, offset, now), items, now);
const isos = (view: CalendarView, offset: number, now: Date) => show([], view, offset, now).map(({ iso }) => iso);

describe('calendarModel', () => {
  const ref = new Date(2026, 11, 22, 10, 0); // Tue, Dec 22, 2026

  it('builds the full Sun–Sat current week with today highlighted', () => {
    const items: ReminderItem[] = [
      makeScheduled('1', 'Sun prep', '2026-12-20', '09:00'),
      makeScheduled('2', 'Tue standup', '2026-12-22', '10:30'),
      makeScheduled('3', 'Sat hike', '2026-12-26', '08:00'),
      { id: '4', title: 'No date yet', tag: 'General', completed: false, subReminders: [] }
    ];

    const days = show(items, 'week', 0, ref);
    expect(days).toHaveLength(7);
    expect(days[0]?.iso).toBe('2026-12-20'); // Sunday
    expect(days[6]?.iso).toBe('2026-12-26'); // Saturday
    expect(days[2]?.isToday).toBe(true);
    expect(ids(days[2]?.items)).toEqual(['2']);
    expect(ids(withoutDay(items))).toEqual(['4']);
  });

  it('builds a valid month grid with per-day reminder counts', () => {
    const items: ReminderItem[] = [
      makeScheduled('1', 'Morning run', '2026-12-15', '07:00'),
      makeScheduled('2', 'Dentist', '2026-12-15', '14:00'),
      {
        id: '3',
        title: 'Daily vitamins',
        tag: 'General',
        completed: false,
        subReminders: [],
        schedule: { date: '2026-12-14', time: '08:00', repeat: 'daily' }
      }
    ];

    const month = monthOnShow(0, ref);
    expect(month.getFullYear()).toBe(2026);
    expect(month.getMonth()).toBe(11);
    const cells = show(items, 'month', 0, ref);
    expect(cells.length % 7).toBe(0);

    const dec15 = cells.find((c) => c.iso === '2026-12-15');
    expect(dec15?.date.getMonth()).toBe(month.getMonth());
    expect(dec15?.items).toHaveLength(3); // 2 scheduled + 1 daily repeat
    expect(ids(dec15?.items)).toEqual(['1', '3', '2']);
  });
});

describe('which days are on show', () => {
  const wednesday = new Date(2026, 11, 23, 9, 40);

  it('goes on week by week and back again, without an end', () => {
    expect(isos('week', 1, wednesday)).toEqual([
      '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'
    ]);
    expect(isos('week', -1, wednesday)[0]).toBe('2026-12-13');
    expect(isos('week', 520, wednesday)[0]).toBe('2036-12-07');
    expect(isos('month', -13, wednesday)).toContain('2025-11-15');
    // On a Saturday and on a Sunday it is still the week they are in.
    expect(isos('week', 0, new Date(2026, 11, 26, 23, 59))[0]).toBe('2026-12-20');
    expect(isos('week', 0, new Date(2026, 11, 27))[0]).toBe('2026-12-27');
  });

  it('fills the first and the last week of a month, and no week more', () => {
    const december = isos('month', 0, wednesday);
    expect([december[0], december.at(-1), december.length]).toEqual(['2026-11-29', '2027-01-02', 35]);
    // February 2026 is exactly four weeks long, and August 2026 touches six.
    expect(isos('month', -10, wednesday)).toHaveLength(28);
    expect(isos('month', -4, wednesday)).toHaveLength(42);
    // From the 31st, one month on is still the month after, although it has no 31st.
    expect(monthOnShow(1, new Date(2027, 0, 31)).getMonth()).toBe(1);
  });

  it('has every day once, also where the clocks change', () => {
    for (let offset = -12; offset <= 12; offset += 1) {
      const days = isos('month', offset, wednesday);
      expect(new Set(days).size).toBe(days.length);
      expect([...days].sort()).toEqual(days);
    }
  });

  it('knows which day it is, and which ones are over', () => {
    const days = show([], 'week', 0, new Date(2026, 11, 23, 23, 59));
    expect(days.filter(({ isToday }) => isToday).map(({ iso }) => iso)).toEqual(['2026-12-23']);
    expect(days.filter(({ isOver }) => isOver).map(({ iso }) => iso)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22']);
  });
});

describe('what stands on a day', () => {
  const now = new Date(2026, 11, 23, 9, 40);
  /** Everything that is shown in the days, by its date. */
  const read = (items: ReminderItem[], view: CalendarView = 'week', offset = 0) =>
    Object.fromEntries(
      show(items, view, offset, now).flatMap(({ iso, items: there }) =>
        there.length ? [[iso.slice(5), ids(there)!.join()]] : []
      )
    );

  it('goes by the clock, and what has no time comes last, in the order of the saved list', () => {
    const items = ([
      ['none', null],
      ['three', '15:00'],
      ['nine', '09:00'],
      ['nothing', null],
      ['early', '07:05'],
      ['also nine', '09:00']
    ] as const).map(([id, time]) => planned(id, { date: '2026-12-24', time }));
    expect(read(items)).toEqual({ '12-24': 'early,nine,also nine,three,none,nothing' });
  });

  it('shows a rhythm on each of its days, but never before it begins', () => {
    expect(read([planned('daily', { repeat: 'daily', date: '2026-12-25' })])).toEqual({
      '12-25': 'daily',
      '12-26': 'daily'
    });
    expect(read([planned('weekly', { repeat: 'weekly', date: '2026-12-01', weeklyDays: [1, 4] })])).toEqual({
      '12-21': 'weekly',
      '12-24': 'weekly'
    });
    expect(read([planned('monthly', { repeat: 'monthly', date: '2026-10-31' })], 'month')).toEqual({
      '11-30': 'monthly',
      '12-31': 'monthly'
    });
    const everyTen = planned('ten', { repeat: 'custom', customEvery: 10, customUnit: 'days', date: '2026-12-02' });
    expect(Object.keys(read([everyTen], 'month')).sort()).toEqual(['01-01', '12-02', '12-12', '12-22']);
    // Months ahead it is there too.
    expect(Object.keys(read([planned('weekdays', { repeat: 'weekdays', date: '2026-12-01' })], 'week', 30))).toHaveLength(5);
  });

  it('says late once, on the day it was due, and never for a turn that is still to come', () => {
    const late = (items: ReminderItem[], at = now) =>
      show(items, 'month', 0, at).flatMap((day) =>
        day.items.filter((item) => item.late).map(({ reminder }) => `${reminder.id} ${day.iso.slice(5)}`)
      );
    expect(
      late([
        planned('invoice', { date: '2026-12-22', time: '17:00' }),
        planned('books', { date: '2026-12-20' }),
        planned('plants', { date: '2026-12-01', time: '08:00', repeat: 'daily' }),
        planned('walk', { date: '2026-12-23', time: '18:00', repeat: 'daily' }),
        planned('dentist', { date: '2026-12-23', time: '15:00' }),
        planned('milk', { date: '2026-12-23' }),
        planned('train', { date: '2026-12-24', time: '08:00' })
      ])
    ).toEqual(['books 12-20', 'invoice 12-22', 'plants 12-23']);
    // The same dentist, a minute after three.
    const dentist = planned('dentist', { date: '2026-12-23', time: '15:00' });
    expect(late([dentist], new Date(2026, 11, 23, 15, 1))).toEqual(['dentist 12-23']);
  });

  it('follows the order somebody gave a day, but what has a time stays in the order of the times', () => {
    const on = (date: string) => ([['a', null], ['b', null], ['six', '18:00'], ['nine', '09:00']] as const)
      .map(([id, time]) => planned(`${id}${date.slice(8)}`, { date, time }));
    const items = [...on('2026-12-23'), ...on('2026-12-24'), ...on('2026-12-25')];
    const own = { today: ['six23', 'b23', 'nine23', 'a23'], 'day:2026-12-24': ['b24', 'nine24', 'six24', 'a24'] };
    const days = fillDays(daysOnShow('week', 0, now), items, now, own);
    expect(days.slice(3, 6).map((day) => ids(day.items)!.join())).toEqual([
      'nine23,b23,six23,a23',
      'b24,nine24,six24,a24',
      'nine25,six25,a25,b25'
    ]);
  });

  it('gives every turn of a rhythm a name of its own', () => {
    const turns = show([planned('plants', { date: '2026-12-25', repeat: 'daily' })], 'week', 0, now).flatMap((day) => day.items.map(turnOf));
    expect(turns).toEqual(['plants@2026-12-25', 'plants@2026-12-26']);
    expect(withoutDay([planned('mom', null)]).map(turnOf)).toEqual(['mom@']);
  });

  it('says for each one which day it stands for, so that a row can say it as well', () => {
    const train = planned('train', { date: '2026-12-24', time: '10:00' });
    const [thursday] = show([train], 'week', 0, now).filter(({ items }) => items.length);
    expect(thursday.items).toEqual([{ reminder: train, group: 'later', day: '2026-12-24', minutes: 600, late: false }]);
    expect(show([planned('milk', { date: '2026-12-23' })], 'week', 0, now)[3].items[0].group).toBe('today');
  });
});

describe('what falls on no day', () => {
  const now = new Date(2026, 11, 23, 9, 40);
  const odd = (id: string, schedule: unknown) => ({ ...planned(id, null), schedule: schedule as ReminderSchedule });

  it('is never missing: it waits under "Any day", also when it is damaged or has only a time', () => {
    const items = [
      planned('nothing', null),
      { ...planned('older data', null), schedule: undefined },
      planned('only a time', { time: '15:00' }),
      planned('weekly on no day', { repeat: 'weekly', weeklyDays: [] }),
      planned('no real date', { date: '2026-02-31' }),
      odd('no date at all', { date: 'soon', time: '25:99', repeat: 'none' }),
      odd('an unknown rhythm', { date: '2026-12-23', time: null, repeat: 'hourly' }),
      planned('today', { date: '2026-12-23' })
    ];
    expect(ids(withoutDay(items))).toEqual([
      'nothing', 'older data', 'only a time', 'weekly on no day', 'no real date', 'no date at all', 'an unknown rhythm'
    ]);
    expect(withoutDay(items).map(({ minutes }) => minutes)).toEqual([null, null, 900, null, null, null, null]);
    expect(show(items, 'month', 0, now).flatMap((day) => ids(day.items))).toEqual(['today']);
  });

  it('is not a rhythm that was saved without a day: that counts from the day it was made', () => {
    const now = new Date(2026, 11, 22, 10, 0);
    const weekly = { ...planned('weekly', { repeat: 'weekly' }), createdAt: new Date(2026, 11, 3, 15).getTime() };
    expect(withoutDay([weekly])).toEqual([]);
    expect(show([weekly], 'week', 0, now).filter(({ items }) => items.length > 0).map(({ iso }) => iso)).toEqual(['2026-12-24']);
    expect(show([weekly], 'week', -3, now).flatMap(({ items }) => ids(items))).toEqual(['weekly']);
    expect(show([weekly], 'week', -4, now).flatMap(({ items }) => ids(items))).toEqual([]);
  });

  it('can stand in an order somebody gave it', () => {
    const items = ['a', 'b', 'c'].map((id) => planned(id, null));
    expect(ids(withoutDay(items, { anyDay: ['c', 'a', 'b'] }))).toEqual(['c', 'a', 'b']);
  });

  it('is either there or on a day, and never at both places', () => {
    const rhythms = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'] as const;
    const items = rhythms.flatMap((repeat) =>
      [null, '2026-12-23', '2026-12-31'].map((date) =>
        planned(`${repeat} ${date}`, { repeat, date, customEvery: 2, customUnit: 'weeks' })
      )
    );
    const onDays = new Set(show(items, 'month', 0, now).flatMap((day) => ids(day.items)));
    const waiting = ids(withoutDay(items))!;
    for (const { id, schedule } of items) {
      expect([id, onDays.has(id)]).toEqual([id, fallsOnSomeDay(schedule)]);
      expect([id, waiting.includes(id)]).toEqual([id, !onDays.has(id)]);
    }
  });
});

describe('where a day has little room', () => {
  const now = new Date(2026, 11, 23, 9, 40);

  it('shows first what makes the day special, and what comes nearly every day after it', () => {
    const items = [
      planned('plants', { date: '2026-12-01', time: '08:00', repeat: 'daily' }),
      planned('train', { date: '2026-12-24', time: '10:00' }),
      planned('words', { date: '2026-12-01', time: '11:00', repeat: 'weekdays' }),
      planned('swim', { date: '2026-12-01', time: '12:00', repeat: 'weekly', weeklyDays: [4] }),
      planned('book', { date: '2026-12-24' })
    ];
    const [thursday] = show(items, 'week', 0, now).filter(({ iso }) => iso === '2026-12-24');
    expect(ids(thursday.items)).toEqual(['plants', 'train', 'words', 'swim', 'book']);
    expect(ids(specialFirst(thursday.items))).toEqual(['train', 'swim', 'book', 'plants', 'words']);
  });

  it('says how many more there are, but never "1 more"', () => {
    expect(firstOf([], 3)).toEqual({ shown: [], more: 0 });
    expect(firstOf([1, 2, 3], 3)).toEqual({ shown: [1, 2, 3], more: 0 });
    expect(firstOf([1, 2, 3, 4], 3)).toEqual({ shown: [1, 2], more: 2 });
    expect(firstOf([1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual({ shown: [1, 2], more: 7 });
  });

  it('always shows the one that was just put there, and still no more than there is room for', () => {
    const with9 = (count: number) => firstOf([...Array(count)].map((_, i) => i + 1), 3, (one) => one === 9);
    expect(with9(9)).toEqual({ shown: [1, 9], more: 7 });
    expect(with9(12)).toEqual({ shown: [1, 9], more: 10 });
    expect(firstOf([1, 9, 3, 4], 3, (one) => one === 9)).toEqual({ shown: [1, 9], more: 2 });
    expect(firstOf([1, 2, 9], 3, (one) => one === 9)).toEqual({ shown: [1, 2, 9], more: 0 });
  });
});
