import { describe, expect, it } from 'vitest';
import { groupByDay, inOneList } from './listGroups';
import { addDays, occursOnDate, startOfDay } from './occurrence';
import {
  applyPostponeToReminder,
  getOverdueReminders,
  isReminderOverdue,
  moveOpenTurn,
  resolveOverdueTargetDate,
  takeBackMoves,
  thingsToDo
} from './overdue';
import { parseIsoDate, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
const SATURDAY = '2026-12-26';

const on = (date: string | null, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date,
  time,
  repeat: 'none',
  ...more
});
const reminder = (schedule: ReminderSchedule | null, extra: Partial<ReminderItem> = {}): ReminderItem => ({
  id: 'one',
  title: 'One',
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  subReminders: [],
  schedule,
  ...extra
});
const daily = { repeat: 'daily' } as const;
const weekly = (...weeklyDays: number[]): Partial<ReminderSchedule> => ({ repeat: 'weekly', weeklyDays });
const every = (customEvery: number, customUnit: ReminderSchedule['customUnit']): Partial<ReminderSchedule> => ({
  repeat: 'custom',
  customEvery,
  customUnit
});

/** One of every kind of rhythm: long going on, begun yesterday, today and tomorrow, with a time that is over and one to come. */
function everyRhythm(): ReminderItem[] {
  const kinds: Array<Partial<ReminderSchedule>> = [
    daily,
    { repeat: 'weekdays' },
    { repeat: 'weekly' },
    weekly(1),
    weekly(2, 4),
    weekly(1, 3, 6),
    weekly(0, 1, 2, 3, 4, 5, 6),
    { repeat: 'monthly' },
    { repeat: 'yearly' },
    every(1, 'days'),
    every(2, 'days'),
    every(5, 'days'),
    every(2, 'weeks'),
    every(3, 'months'),
    every(2, 'years')
  ];
  const starts = ['2025-10-31', '2026-01-31', '2026-12-07', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2027-01-04'];
  return kinds.flatMap((kind) =>
    starts.flatMap((date) =>
      [null, '08:00', '17:00'].map((time) => reminder(on(date, time, kind), { id: `${JSON.stringify(kind)} ${date} ${time}` }))
    )
  );
}

describe('late, and left from earlier', () => {
  const lateNow = (schedule: ReminderSchedule, now = NOW) => isReminderOverdue(reminder(schedule), now);
  const fromEarlier = (schedule: ReminderSchedule, now = NOW) => getOverdueReminders([reminder(schedule)], now).length === 1;

  it('goes by the turn of a rhythm that is open now, not by the day on which it began', () => {
    const all: Array<[ReminderSchedule, late: boolean, earlier: boolean]> = [
      // Every evening, and the one of tonight is still to come.
      [on('2026-12-01', '20:00', daily), false, false],
      [on('2026-12-01', null, daily), false, false],
      // Its time of today is over. The row says so, and tomorrow it comes again anyway.
      [on('2026-12-01', '08:00', daily), true, false],
      [on('2026-12-02', '08:00', weekly(3)), true, false],
      [on('2026-12-02', '20:00', weekly(3)), false, false],
      // On Monday, and yesterday. Nothing comes today.
      [on('2026-12-07', '17:00', weekly(1)), true, true],
      [on('2020-12-22', null, { repeat: 'yearly' }), true, true],
      [on('2026-08-31', null, { repeat: 'monthly' }), true, true],
      [on('2026-12-22', null, every(2, 'days')), true, true],
      [on('2026-12-21', null, every(2, 'days')), false, false],
      [on('2026-12-01', null, { repeat: 'weekdays' }), false, false],
      // It begins today, but it only comes on Mondays and Fridays. So nothing was missed yet.
      [on('2026-12-23', '09:00', weekly(1, 5)), false, false],
      [on('2026-12-24', '08:00', daily), false, false]
    ];
    for (const [schedule, late, earlier] of all) {
      expect([lateNow(schedule), fromEarlier(schedule)], JSON.stringify(schedule)).toEqual([late, earlier]);
    }
    // On a Saturday the one of Friday is what is open.
    const saturday = new Date(2026, 11, 26, 9, 40);
    expect(fromEarlier(on('2026-12-01', null, { repeat: 'weekdays' }), saturday)).toBe(true);
  });

  it('counts one that comes once as before, also when its time of today is over', () => {
    expect([on('2026-12-22'), on('2026-12-23', '09:00')].map((one) => fromEarlier(one))).toEqual([true, true]);
    expect([on('2026-12-23'), on('2026-12-23', '18:00'), on('2026-12-24')].map((one) => fromEarlier(one))).toEqual([false, false, false]);
  });

  it('never calls a turn missed when nobody knows since when the rhythm counts', () => {
    expect(fromEarlier(on(null, null, weekly(1)))).toBe(false);
    expect([lateNow(on(null, '08:00', daily)), fromEarlier(on(null, '08:00', daily))]).toEqual([true, false]);
  });

  it('gives the same answer as the row in the list, whatever repeats and whenever it began', () => {
    for (const one of everyRhythm()) {
      for (const now of [NOW, new Date(2026, 11, 26, 0, 0), new Date(2027, 1, 28, 23, 59)]) {
        const [row] = inOneList(groupByDay([one], now));
        expect(isReminderOverdue(one, now), `${JSON.stringify(one.schedule)} at ${now}`).toBe(row.late);
      }
    }
  });
});

describe('moving what is open to another day', () => {
  const steps = [
    { id: 's', title: 'Buy a card', completed: true },
    { id: 't', title: 'Call at noon', completed: false }
  ];

  it('is just another day for one that comes once', () => {
    for (const schedule of [on('2026-12-22', '08:00'), on('2026-12-20', '17:00'), on('2026-12-21')]) {
      for (const day of [TODAY, TOMORROW, SATURDAY]) {
        const one = reminder(schedule, { subReminders: steps, postponeCount: 1 });
        expect(moveOpenTurn(one, day, NOW, 'new')).toEqual([applyPostponeToReminder(one, day, NOW)]);
      }
    }
  });

  it('makes a reminder for just that day of a missed turn, and the rhythm waits for its next one', () => {
    const birthday = reminder(on('2019-12-22', '17:00', { repeat: 'yearly' }), {
      title: 'Birthday of Mia',
      tag: 'Urgent',
      category: 'home',
      categoryFeedback: { s: 'applied', c: 'home', t: 7 },
      completedAt: 5,
      postponeCount: 2,
      lastPostponedAt: 9,
      sourceNoteId: 'n',
      sourceNoteTitle: 'Family',
      subReminders: steps
    });
    const [once, rhythm, ...more] = moveOpenTurn(birthday, TODAY, NOW, 'new');
    expect(more).toEqual([]);
    // Its steps go along with their ticks, and so does the note. It knows when it was moved, and the
    // rhythm how often that happened, so one move is never counted twice.
    expect(once).toEqual({
      id: 'new',
      title: 'Birthday of Mia',
      tag: 'Urgent',
      category: 'home',
      completed: false,
      sourceNoteId: 'n',
      sourceNoteTitle: 'Family',
      subReminders: steps,
      schedule: on(TODAY, '17:00'),
      createdAt: NOW.getTime(),
      updatedAt: NOW.getTime(),
      lastPostponedAt: NOW.getTime()
    });
    expect(rhythm).toEqual({
      ...birthday,
      schedule: on('2027-12-22', '17:00', { repeat: 'yearly' }),
      subReminders: [{ ...steps[0], completed: false }, steps[1]],
      postponeCount: 3,
      updatedAt: NOW.getTime()
    });
    expect(getOverdueReminders([once, rhythm], NOW)).toEqual([]);
  });

  it('drops a time that is over today only where it is for just today', () => {
    const rent = reminder(on('2026-12-07', '08:00', weekly(1)));
    const [today, rhythm] = moveOpenTurn(rent, TODAY, NOW, 'new');
    expect([today.schedule, rhythm.schedule]).toEqual([on(TODAY), on('2026-12-28', '08:00', weekly(1))]);
    expect(moveOpenTurn(rent, TOMORROW, NOW, 'new')[0].schedule).toEqual(on(TOMORROW, '08:00'));
  });

  it('goes on with the turn of that day where the rhythm has one anyway, with its time and its steps', () => {
    const thursdays = reminder(on('2026-12-03', '08:00', weekly(4)), { subReminders: steps });
    expect(moveOpenTurn(thursdays, TOMORROW, NOW, 'new')).toEqual([
      {
        ...thursdays,
        schedule: on(TOMORROW, '08:00', weekly(4)),
        postponeCount: 1,
        lastPostponedAt: NOW.getTime(),
        updatedAt: NOW.getTime()
      }
    ]);
    // Its time of today is over. "Tomorrow" is its next turn, with the time that all the turns after it need.
    const pills = reminder(on('2026-12-01', '08:00', daily));
    expect(moveOpenTurn(pills, TOMORROW, NOW, 'new').map(({ schedule }) => schedule)).toEqual([on(TOMORROW, '08:00', daily)]);
  });

  it('leaves it as it is on the day where it stands', () => {
    const pills = reminder(on('2026-12-01', '08:00', daily));
    expect(moveOpenTurn(pills, TODAY, NOW, 'new')).toEqual([pills]);
  });

  it('loses no turn that comes before the chosen day', () => {
    // On Tuesday it was missed. It comes on Saturday anyway, but on Thursday as well.
    const often = reminder(on('2026-12-01', '17:00', weekly(2, 4, 6)));
    expect(moveOpenTurn(often, SATURDAY, NOW, 'new').map(({ schedule }) => schedule)).toEqual([on(TOMORROW, '17:00', weekly(2, 4, 6))]);
    // And here it does not come on Saturday: the missed one then, and the one of tomorrow as always.
    const lessOften = reminder(on('2026-12-01', '17:00', weekly(2, 4)));
    expect(moveOpenTurn(lessOften, SATURDAY, NOW, 'new').map(({ schedule }) => schedule)).toEqual([
      on(SATURDAY, '17:00'),
      on(TOMORROW, '17:00', weekly(2, 4))
    ]);
  });

  it('keeps "the 31st" through a shorter month', () => {
    const february = new Date(2027, 1, 10, 9, 40);
    const [, rhythm] = moveOpenTurn(reminder(on('2026-12-31', null, { repeat: 'monthly' })), '2027-02-10', february, 'new');
    expect(rhythm.schedule).toEqual({
      ...on('2027-02-28', null, { repeat: 'monthly' }),
      monthDay: { day: 31, date: '2027-02-28' }
    });
  });

  it('moves one whose next turn is out of reach like one that comes once', () => {
    const once = reminder(on('2026-12-22', null, every(101, 'years')));
    expect(moveOpenTurn(once, TODAY, NOW, 'new')).toEqual([applyPostponeToReminder(once, TODAY, NOW)]);
  });

  it('puts it on that day, and changes nothing about any turn to come, whatever repeats', () => {
    const nextYears = Array.from({ length: 800 }, (_, index) => addDays(startOfDay(NOW), index + 1));
    const comesOn = ({ schedule }: ReminderItem) => nextYears.filter((day) => occursOnDate(schedule, day)).map(toIsoDate);
    let split = 0;
    for (const one of everyRhythm()) {
      if (!isReminderOverdue(one, NOW)) continue;
      for (const target of ['today', 'tomorrow', 'weekend'] as const) {
        const day = resolveOverdueTargetDate(target, NOW);
        const becomes = moveOpenTurn(one, day, NOW, 'new');
        const what = `${one.id} to ${day}`;
        const rhythm = becomes.find(({ id }) => id === one.id)!;
        const [once] = becomes.filter(({ id }) => id !== one.id);
        const { date: _, monthDay: _day, ...kept } = rhythm.schedule!;
        const { date: _date, ...before } = one.schedule!;
        expect(kept, what).toEqual(before);
        expect(comesOn(rhythm), what).toEqual(comesOn(one));
        expect(becomes.some(({ schedule }) => occursOnDate(schedule, parseIsoDate(day))), what).toBe(true);
        expect(Boolean(once), what).toBe(!occursOnDate(one.schedule, parseIsoDate(day)));
        expect(getOverdueReminders(becomes, NOW), what).toEqual([]);
        if (once) split += 1;
      }
    }
    expect(split).toBeGreaterThan(100);
  });

  it('moves one as well that is damaged and was saved without its steps', () => {
    const missed = reminder(on('2026-12-21', null, weekly(1)), { subReminders: undefined });
    const becomes = moveOpenTurn(missed, TODAY, NOW, 'new');
    expect(becomes.map(({ schedule, subReminders }) => [schedule?.date, subReminders])).toEqual([[TODAY, []], ['2026-12-28', []]]);
  });

  it('knows a day by its name and by its date', () => {
    expect(resolveOverdueTargetDate('weekend', NOW)).toBe(SATURDAY);
    expect(resolveOverdueTargetDate({ day: '2027-01-04' }, NOW)).toBe('2027-01-04');
  });
});

describe('what there is to do', () => {
  const ids = (reminders: ReminderItem[]) => thingsToDo(reminders).map(({ id }) => id);
  const moved = (schedule: ReminderSchedule, day: string) => moveOpenTurn(reminder(schedule, { id: 'rhythm' }), day, NOW, 'once');

  it('counts a missed turn that was moved and its rhythm as one: the one that comes first', () => {
    expect(ids(moved(on('2026-12-07', '08:00', weekly(1)), TODAY))).toEqual(['once']);
    expect(ids(moved(on('2020-12-22', null, { repeat: 'yearly' }), SATURDAY))).toEqual(['once']);
    // Moved to Saturday, but the rhythm has a turn tomorrow already. When that one is done, it is the other way round.
    const [once, rhythm] = moved(on('2026-12-01', '17:00', weekly(2, 4)), SATURDAY);
    expect(ids([once, rhythm])).toEqual(['rhythm']);
    expect(ids([once, { ...rhythm, schedule: on('2026-12-29', '17:00', weekly(2, 4)) }])).toEqual(['once']);
    // Done, or with no day any more.
    expect(ids([{ ...once, completed: true }, rhythm])).toEqual(['rhythm']);
    expect(ids([{ ...once, schedule: null }, rhythm])).toEqual(['once']);
  });

  it('leaves all others alone, also two with one title', () => {
    const others = [
      reminder(on(TODAY), { id: 'bank today' }),
      reminder(on(SATURDAY), { id: 'bank on Saturday' }),
      reminder(on('2026-12-01', '08:00', daily), { id: 'pills in the morning', title: 'Pills' }),
      reminder(on('2026-12-01', '20:00', daily), { id: 'pills in the evening', title: 'Pills' }),
      reminder(null, { id: 'any day', title: 'Any day' })
    ];
    expect(thingsToDo([...others, reminder(null, { id: 'done', title: 'Done', completed: true })])).toEqual(others);
  });
});

describe('taking such a move back', () => {
  const step = (id: string, completed = false) => ({ id, title: `Step ${id}`, completed });
  const rent = reminder(on('2026-12-07', '17:00', weekly(1)), {
    postponeCount: 1,
    lastPostponedAt: 5,
    subReminders: [step('s', true), step('t')]
  });
  const other = reminder(null, { id: 'other' });
  const LATER = NOW.getTime() + 4000;

  /** Moves the rent to today, does something with the list, and takes the move back. */
  const backAfter = (meanwhile: (list: ReminderItem[]) => ReminderItem[] = (list) => list) => {
    const becomes = moveOpenTurn(rent, '2026-12-23', NOW, 'new');
    const { id, schedule = null, postponeCount, lastPostponedAt } = rent;
    return takeBackMoves(meanwhile([other, ...becomes]), [{ id, schedule, postponeCount, lastPostponedAt, becomes }], LATER);
  };
  const change = (id: string, by: Partial<ReminderItem>) => (list: ReminderItem[]) =>
    list.map((one) => (one.id === id ? { ...one, ...by } : one));

  it('brings back the one as it was, and the one for just that day is gone', () => {
    expect(backAfter()).toEqual([other, { ...rent, updatedAt: LATER }]);
  });

  it('keeps what was done meanwhile, on either of the two', () => {
    const ticked = [step('s', true), step('t', true), step('u')];
    expect(backAfter(change('new', { subReminders: ticked, title: 'Pay the rent' }))[1]).toEqual({
      ...rent,
      title: 'Pay the rent',
      subReminders: ticked,
      updatedAt: LATER
    });
    const added = [step('s'), step('t'), step('v')];
    expect(backAfter(change('one', { subReminders: added, title: 'The rent' }))[1]).toEqual({
      ...rent,
      title: 'The rent',
      subReminders: [step('s', true), step('t'), step('v')],
      updatedAt: LATER
    });
  });

  it('keeps it done when the missed turn was done meanwhile', () => {
    const list = backAfter(change('new', { completed: true, completedAt: LATER - 1000 }));
    expect(list[1]).toEqual({ ...rent, completed: true, completedAt: LATER - 1000, updatedAt: LATER });
  });

  it('takes nothing away that would be the last of it', () => {
    const without = (gone: string) => backAfter((list) => list.filter(({ id }) => id !== gone));
    expect(without('one').map(({ id }) => id)).toEqual(['other', 'new']);
    expect(without('new')).toEqual([other, { ...rent, updatedAt: LATER }]);
  });

  it('works for one that only got another day, as before', () => {
    const once = reminder(on('2026-12-22', '08:00'));
    const list = [applyPostponeToReminder(once, '2026-12-23', NOW), other];
    expect(takeBackMoves(list, [{ id: 'one', schedule: once.schedule! }], LATER)).toEqual([{ ...once, updatedAt: LATER }, other]);
  });
});
