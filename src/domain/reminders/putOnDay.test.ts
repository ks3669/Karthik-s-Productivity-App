import { describe, expect, it } from 'vitest';
import type { ListedReminder } from './listGroups';
import { addDays, nextOccurrenceAfter, occursOnDate } from './occurrence';
import { putOnDay } from './putOnDay';
import { parseIsoDate, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, twenty to three in the afternoon. */
const NOW = new Date(2026, 11, 23, 14, 40);
const TODAY = '2026-12-23';

const once = (date: string | null, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const every = (
  repeat: ReminderSchedule['repeat'],
  date: string | null,
  more: Partial<ReminderSchedule> = {}
): ReminderSchedule => ({ date, time: null, repeat, ...more });
const custom = (customEvery: number, customUnit: ReminderSchedule['customUnit'], date: string) =>
  every('custom', date, { customEvery, customUnit });

/** One in the calendar, on the day it is taken from. */
const taken = (schedule: ReminderSchedule | null, day: string | null): ListedReminder => {
  const reminder: ReminderItem = { id: 'one', title: 'One', tag: 'General', completed: false, subReminders: [], schedule };
  return { reminder, group: day ? 'later' : 'anyDay', day, minutes: null, late: false };
};
const put = (schedule: ReminderSchedule | null, from: string | null, to: string | null, now = NOW) =>
  putOnDay(taken(schedule, from), to, now);
/** The schedule after it, or why not. */
function after(schedule: ReminderSchedule | null, from: string | null, to: string | null, now = NOW) {
  const down = put(schedule, from, to, now);
  return 'refuses' in down ? down.refuses : down.change.schedule;
}

/** The first days it comes on. */
function turnsOf(schedule: ReminderSchedule, count: number): Date[] {
  const turns: Date[] = [];
  for (let day = addDays(parseIsoDate(schedule.date!), -1); turns.length < count; turns.push(day)) {
    day = nextOccurrenceAfter(schedule, day)!;
  }
  return turns;
}
/** Four of them, in short: "12-25 01-01 01-08 01-15". */
const firstTurns = (schedule: ReminderSchedule) =>
  turnsOf(schedule, 4).map((day) => toIsoDate(day).slice(5)).join(' ');
const turnsAfter = (schedule: ReminderSchedule, from: string, to: string) => {
  const next = after(schedule, from, to);
  return typeof next === 'object' && next ? firstTurns(next) : next;
};

const WEEKLY = every('weekly', '2026-12-25', { weeklyDays: [5] });
const MON_FRI = every('weekly', '2026-12-25', { weeklyDays: [1, 5] });
const RENT = every('monthly', '2027-01-01');

describe('one that comes once, put on another day', () => {
  it('gets that day and keeps its time', () => {
    expect(after(once('2026-12-24', '17:00'), '2026-12-24', '2026-12-28')).toEqual(once('2026-12-28', '17:00'));
    expect(after(once(null, '17:00'), null, '2026-12-28')).toEqual(once('2026-12-28', '17:00'));
    expect(after(null, null, '2026-12-28')).toMatchObject({ date: '2026-12-28', time: null, repeat: 'none' });
  });

  it('has any time today when its time is over there, or it would be late again at once', () => {
    expect(after(once('2026-12-22', '09:00'), '2026-12-22', TODAY)).toEqual(once(TODAY, null));
    expect(after(once('2026-12-22', '18:00'), '2026-12-22', TODAY)).toEqual(once(TODAY, '18:00'));
  });

  it('has no day at all under "Any day", and neither has a rhythm', () => {
    expect(after(once('2026-12-24', '17:00'), '2026-12-24', null)).toBeNull();
    expect(after(WEEKLY, '2027-01-01', null)).toBeNull();
  });
});

describe('where nothing changes', () => {
  it('stays as it is on its own day, also on one that is over', () => {
    expect(put(WEEKLY, '2026-12-25', '2026-12-25')).toEqual({ change: {}, key: 'day:2026-12-25', words: '' });
    expect(put(once('2026-12-21'), '2026-12-21', '2026-12-21')).toMatchObject({ change: {} });
    expect(put(null, null, null)).toEqual({ change: {}, key: 'anyDay', words: '' });
  });

  it('cannot be put on a day that is over', () => {
    const refuses = 'That day is over, so it stays where it was';
    expect(put(once('2026-12-24'), '2026-12-24', '2026-12-22')).toEqual({ refuses });
    expect(put(null, null, '2026-12-22')).toEqual({ refuses });
    expect(put(WEEKLY, '2027-01-01', '2026-12-22')).toEqual({ refuses });
  });
});

describe('the group whose order it goes into', () => {
  const keyOf = (schedule: ReminderSchedule | null, to: string | null, from: string | null = null) => {
    const down = put(schedule, from, to);
    return 'refuses' in down ? down.refuses : down.key;
  };

  it('is the one of its day, and none where the clock decides', () => {
    expect(keyOf(null, TODAY)).toBe('today');
    expect(keyOf(null, '2026-12-28')).toBe('day:2026-12-28');
    expect(keyOf(once(null, '18:00'), '2026-12-28')).toBeNull();
    expect(keyOf(once(null, '18:00'), null)).toBe('anyDay');
    // Its time is over today, so there it has none any more.
    expect(keyOf(once(null, '09:00'), TODAY)).toBe('today');
  });

  it('is none for a turn of a rhythm that comes first on another day, and on a day that is over', () => {
    expect(keyOf(WEEKLY, '2027-01-02', '2027-01-01')).toBeNull();
    expect(keyOf(WEEKLY, '2026-12-26', '2026-12-25')).toBe('day:2026-12-26');
    expect(keyOf(once('2026-12-21'), '2026-12-21', '2026-12-21')).toBeNull();
  });
});

/*
 * What becomes of a rhythm: its name, the turn that is taken, the day it is put on, and its first turns then.
 * Today is Wednesday the 23rd. A first turn before that is late.
 */
const TABLE: Array<[string, ReminderSchedule, string, string, string]> = [
  // Every Friday. The next turn begins where it was put.
  ['the next turn, later', WEEKLY, '2026-12-25', '2026-12-28', '12-28 01-04 01-11 01-18'],
  ['the next turn, to today', WEEKLY, '2026-12-25', TODAY, '12-23 12-30 01-06 01-13'],
  ['the next turn, almost two weeks later', WEEKLY, '2026-12-25', '2027-01-07', '01-07 01-14 01-21 01-28'],
  // A later turn takes those before it along.
  ['a later turn, one day later', WEEKLY, '2027-01-08', '2027-01-09', '12-26 01-02 01-09 01-16'],
  ['a later turn, one day earlier', WEEKLY, '2027-01-08', '2027-01-07', '12-24 12-31 01-07 01-14'],
  ['a later turn, five days later', WEEKLY, '2027-01-01', '2027-01-06', '12-30 01-06 01-13 01-20'],
  ['a later turn, more than a week later', WEEKLY, '2027-01-01', '2027-01-14', '12-31 01-07 01-14 01-21'],
  // Monday the 28th is nearer to Friday the 25th than Monday the 21st, and it is not over.
  ['a later turn, four days earlier', WEEKLY, '2027-01-08', '2027-01-04', '12-28 01-04 01-11 01-18'],
  ['a later turn, more than a week earlier', WEEKLY, '2027-01-15', '2027-01-04', '12-28 01-04 01-11 01-18'],
  // Tuesday the 22nd is over, so the one of this week is late and not gone.
  ['a later turn, to a weekday that is over this week', WEEKLY, '2027-01-08', '2027-01-05', '12-22 12-29 01-05 01-12'],
  ['the weekday of its first day, when none was chosen', every('weekly', '2026-12-25'), '2027-01-01', '2027-01-02', '12-26 01-02 01-09 01-16'],
  ['a weekday without a first day', every('weekly', null, { weeklyDays: [5] }), '2027-01-01', '2027-01-02', '12-26 01-02 01-09 01-16'],
  ['one that begins later, some weeks earlier', every('weekly', '2027-01-15', { weeklyDays: [5] }), '2027-01-15', '2027-01-01', '01-01 01-08 01-15 01-22'],

  // Every Monday and Friday. Only the weekday that was taken goes to another day.
  ['Monday to Tuesday', MON_FRI, '2026-12-28', '2026-12-29', '12-25 12-29 01-01 01-05'],
  ['Friday to Thursday', MON_FRI, '2026-12-25', '2026-12-24', '12-24 12-28 12-31 01-04'],
  ['the Friday of next week to Saturday', MON_FRI, '2027-01-01', '2027-01-02', '12-26 12-28 01-02 01-04'],
  ['Friday far away, and no Monday gets lost', MON_FRI, '2026-12-25', '2027-01-07', '12-28 12-31 01-04 01-07'],

  // Every month on the 1st.
  ['the next rent', RENT, '2027-01-01', '2027-01-05', '01-05 02-05 03-05 04-05'],
  ['a later rent, later', RENT, '2027-03-01', '2027-03-05', '01-05 02-05 03-05 04-05'],
  ['a later rent, over the end of the month', RENT, '2027-03-01', '2027-02-27', '12-27 01-27 02-27 03-27'],
  ['a later rent, to a day that is over this month', RENT, '2027-02-01', '2027-01-22', '12-22 01-22 02-22 03-22'],
  ['from the end of a month into the next one', every('monthly', '2026-12-28'), '2027-02-28', '2027-03-01', '01-01 02-01 03-01 04-01'],
  ['to the 31st, or the last day of a short month', RENT, '2027-01-01', '2027-01-31', '01-31 02-28 03-31 04-30'],
  ['away from the 31st', every('monthly', '2026-12-31'), '2027-02-28', '2027-02-26', '12-26 01-26 02-26 03-26'],
  ['one without a first day comes on the 1st', every('monthly', null), '2027-02-01', '2027-02-03', '01-03 02-03 03-03 04-03'],

  // Every 3 days: 23, 26, 29, 1.
  ['every 3 days, one day later', custom(3, 'days', TODAY), '2026-12-29', '2026-12-30', '12-24 12-27 12-30 01-02'],
  ['every 3 days, one day earlier, and the one of today is late', custom(3, 'days', TODAY), '2026-12-29', '2026-12-28', '12-22 12-25 12-28 12-31'],
  ['every 3 days, far away', custom(3, 'days', TODAY), '2026-12-26', '2027-01-05', '12-24 12-27 12-30 01-02'],
  ['every 3 days, the next one far away', custom(3, 'days', TODAY), TODAY, '2027-01-05', '01-05 01-08 01-11 01-14'],
  // In the middle between two days the later one is taken, or it would be late for nothing.
  ['every 2 days, one day earlier', custom(2, 'days', TODAY), '2026-12-29', '2026-12-28', '12-24 12-26 12-28 12-30'],
  ['every 2 weeks, one day later', custom(2, 'weeks', '2026-12-25'), '2027-01-08', '2027-01-09', '12-26 01-09 01-23 02-06'],
  ['every 2 weeks, in the week between', custom(2, 'weeks', '2026-12-25'), '2026-12-25', '2027-01-01', '01-01 01-15 01-29 02-12'],
  ['every 2 months, two days later', custom(2, 'months', '2027-01-10'), '2027-03-10', '2027-03-12', '01-12 03-12 05-12 07-12'],
  ['every 2 months, in the month between', custom(2, 'months', '2027-01-10'), '2027-01-10', '2027-02-10', '02-10 04-10 06-10 08-10'],

  // Late since Monday the 21st.
  ['a late one, put on today', every('weekly', '2026-12-07', { weeklyDays: [1] }), '2026-12-21', TODAY, '12-23 12-30 01-06 01-13'],
  ['one that is late, by a later turn', every('weekly', '2026-12-07', { weeklyDays: [1] }), '2026-12-28', '2026-12-31', '12-24 12-31 01-07 01-14'],
  ['one that is late stays late', every('weekly', '2026-12-07', { weeklyDays: [1] }), '2027-01-04', '2027-01-05', '12-22 12-29 01-05 01-12'],
  ['the rent that nobody has paid stays late', every('monthly', '2026-12-01'), '2027-01-01', '2027-01-05', '12-05 01-05 02-05 03-05'],
  ['a turn that was missed before the last one', every('weekly', '2026-12-07', { weeklyDays: [1] }), '2026-12-14', '2026-12-29', '12-29 01-05 01-12 01-19']
];

describe('a rhythm, taken by one of its turns', () => {
  it.each(TABLE)('%s', (_, schedule, from, to, turns) => {
    expect(turnsAfter(schedule, from, to)).toBe(turns);
  });

  it('comes on another date every year', () => {
    const birthday = every('yearly', '2027-01-10', { time: '09:00' });
    expect(after(birthday, '2027-01-10', '2027-02-03')).toEqual({ ...birthday, date: '2027-02-03' });
    // Taken in a later year, the one before it goes along, also over New Year.
    expect(after(birthday, '2028-01-10', '2027-12-30')).toEqual({ ...birthday, date: '2026-12-30' });
    expect(after(custom(2, 'years', '2027-01-10'), '2029-01-10', '2029-01-12')).toEqual(custom(2, 'years', '2027-01-12'));
    // There is no February 29 in 2027, and on the 28th it would be another rhythm.
    expect(after(birthday, '2028-01-10', '2028-02-29')).toEqual({ ...birthday, date: '2028-02-29' });
  });

  it('keeps the 31st while it stands on the last day of a shorter month', () => {
    const now = new Date(2027, 1, 10, 9, 0);
    const moved = after(every('monthly', '2027-02-20'), '2027-03-20', '2027-03-31', now) as ReminderSchedule;
    expect(moved).toMatchObject({ date: '2027-02-28', monthDay: { day: 31, date: '2027-02-28' } });
    expect(firstTurns(moved)).toBe('02-28 03-31 04-30 05-31');
    // And it forgets it when it goes to another day.
    expect(after(moved, '2027-03-31', '2027-03-15', now)).not.toHaveProperty('monthDay');
  });

  it('keeps its time', () => {
    expect(after({ ...WEEKLY, time: '08:30' }, '2027-01-01', '2027-01-02')).toEqual({
      date: '2026-12-26',
      time: '08:30',
      repeat: 'weekly',
      weeklyDays: [6]
    });
  });
});

describe('a rhythm that was saved without any day', () => {
  it('counts from the day it was made, a Thursday', () => {
    const item = taken(every('weekly', null), '2026-12-24');
    const made = { ...item.reminder, createdAt: new Date(2026, 11, 3, 15).getTime() };
    const onFriday = put(every('weekly', '2026-12-03'), '2026-12-24', '2026-12-25');
    // The one of last Thursday was missed, so that one counts as Friday's now.
    expect(onFriday).toMatchObject({ change: { schedule: { date: '2026-12-18', weeklyDays: [5] } } });
    expect(putOnDay({ ...item, reminder: made }, '2026-12-25', NOW)).toEqual(onFriday);
  });
});

describe('a rhythm that comes there anyway', () => {
  it.each([
    ['daily', every('daily', TODAY), '2026-12-24', '2026-12-28', 'It comes every day anyway'],
    ['every 1 day', custom(1, 'days', TODAY), '2026-12-24', '2026-12-28', 'It comes every day anyway'],
    ['on weekdays', every('weekdays', TODAY), '2026-12-24', '2026-12-28', 'It comes on weekdays anyway'],
    ['on weekdays, to a Saturday', every('weekdays', TODAY), '2026-12-24', '2026-12-26', 'It comes on weekdays anyway'],
    ['weekly, to the same weekday', WEEKLY, '2026-12-25', '2027-01-08', 'It comes on Fridays anyway'],
    ['on two weekdays, from one to the other', MON_FRI, '2026-12-28', '2027-01-01', 'It comes on Fridays anyway'],
    ['on two weekdays, before it begins', every('weekly', '2027-01-11', { weeklyDays: [1, 5] }), '2027-01-11', '2027-01-08', 'It comes on Fridays anyway'],
    ['monthly, to the same day', RENT, '2027-01-01', '2027-03-01', 'It comes on that day anyway'],
    ['the 31st, to the last day of a short month', every('monthly', '2026-12-31'), '2026-12-31', '2027-02-28', 'It comes on that day anyway'],
    ['every 3 days, to another turn', custom(3, 'days', TODAY), TODAY, '2026-12-29', 'It comes on that day anyway']
  ])('%s', (_, schedule, from, to, why) => {
    expect(after(schedule, from, to)).toBe(why);
  });
});

/* Every rhythm, taken by its next turn and by later ones, and put on every day of nine weeks. */
describe('whatever is moved, and wherever it goes', () => {
  const DAYS = Array.from({ length: 63 }, (_, index) => toIsoDate(addDays(parseIsoDate(TODAY), index)));
  const fallsOn = (schedule: ReminderSchedule, day: string) => occursOnDate(schedule, parseIsoDate(day));

  it.each<[string, ReminderSchedule, number]>([
    ['every Friday', WEEKLY, 7],
    ['every Monday, late', every('weekly', '2026-12-21', { weeklyDays: [1] }), 7],
    ['every 2 days', custom(2, 'days', '2026-12-24'), 2],
    ['every 5 days, late', custom(5, 'days', '2026-12-22'), 5],
    ['every 3 weeks', custom(3, 'weeks', '2026-12-30'), 21],
    ['monthly on the 1st', RENT, 31],
    ['monthly on the 31st', every('monthly', '2026-12-31'), 31],
    ['every 2 months', custom(2, 'months', '2026-12-29'), 62]
  ])('%s: each turn goes along, and by less than one round', (_, schedule, round) => {
    const old = turnsOf(schedule, 5);
    /** The months are not all as long as each other. */
    const half = round / 2 + (round > 30 ? 3 : 0);

    const isRight = (at: number, from: string, to: string) => {
      const next = after(schedule, from, to);
      if (typeof next === 'string' || !next) return fallsOn(schedule, to);
      if (fallsOn(schedule, to) || !fallsOn(next, to)) return false;
      if (at === 0 || to < toIsoDate(old[0])) return next.date === to;
      const ways = turnsOf(next, 4).map((day, index) => Math.round((day.getTime() - old[index].getTime()) / 86_400_000));
      return ways.every((way) => (to > from ? way >= 0 && way <= round : Math.abs(way) <= half));
    };
    const wrong = [0, 1, 3].flatMap((at) => {
      const from = toIsoDate(old[at]);
      return DAYS.filter((to) => to !== from && !isRight(at, from, to)).map((to) => `${from} to ${to}`);
    });
    expect(wrong).toEqual([]);
  });

  it.each([
    ['2026-12-25', 1],
    ['2026-12-28', 5],
    ['2027-01-08', 1],
    ['2027-01-11', 5]
  ])('on Mondays and Fridays, taken on %s: the other weekday keeps all its turns', (from, other) => {
    const itsOther = DAYS.filter((day) => parseIsoDate(day).getDay() === other);
    const isRight = (to: string) => {
      const next = after(MON_FRI, from, to);
      const weekday = parseIsoDate(to).getDay();
      if (typeof next === 'string' || !next) return [1, 5].includes(weekday);
      const isOnBoth = String(next.weeklyDays) === String([other, weekday].sort());
      return isOnBoth && fallsOn(next, to) && itsOther.every((day) => fallsOn(next, day));
    };
    expect(DAYS.filter((to) => !isRight(to))).toEqual([]);
  });
});

describe('with damaged data', () => {
  it('never throws', () => {
    const broken = [
      { date: 'soon', time: 5, repeat: 'weekly', weeklyDays: 'Monday' },
      { date: '2026-12-25', repeat: 'custom', customEvery: 'x', customUnit: 'moons' },
      { date: '2026-12-25', repeat: 'custom', customEvery: 0, customUnit: 'weeks' },
      { date: '2026-12-25', repeat: 'weekly', weeklyDays: [9, 5, 5, null] },
      { repeat: 'hourly' },
      {},
      'tomorrow'
    ] as unknown as ReminderSchedule[];
    for (const schedule of broken) {
      for (const from of [null, '2026-12-25', '2027-01-01']) {
        for (const to of [null, TODAY, '2026-12-26', '2027-01-05']) expect(() => put(schedule, from, to)).not.toThrow();
      }
    }
  });
});
