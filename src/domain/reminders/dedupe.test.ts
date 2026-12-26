import { describe, expect, it } from 'vitest';
import { evaluateDuplicateReminder, normalizeReminderKey, schedulesEqual } from './dedupe';
import type { ReminderItem, ReminderSchedule } from './types';

function makeRem(
  id: string,
  title: string,
  schedule: ReminderSchedule | null = null,
  completed = false
): ReminderItem {
  return {
    id,
    title,
    tag: 'General',
    completed,
    schedule,
    subReminders: []
  };
}

const ref = new Date(2026, 11, 22, 10, 0); // Tue Dec 22, 2026

describe('evaluateDuplicateReminder', () => {
  it('ignores completed (striked off) reminders and lets the new one be added', () => {
    const reminders = [
      makeRem('1', 'Call dentist', { date: '2026-12-23', time: '15:00', repeat: 'none' }, true)
    ];
    expect(
      evaluateDuplicateReminder(
        reminders,
        { title: 'call dentist', schedule: { date: '2026-12-25', time: '10:00', repeat: 'none' } },
        ref
      )
    ).toEqual({ kind: 'none' });
  });

  it('merges into one when both schedules are identical (including both unscheduled)', () => {
    const sched: ReminderSchedule = { date: '2026-12-23', time: '20:00', repeat: 'none' };
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Call sister', sched)],
      { title: 'call sister!', schedule: sched },
      ref
    );
    expect(res).toMatchObject({ kind: 'auto-replace', reason: 'same-schedule' });

    const unsched = evaluateDuplicateReminder(
      [makeRem('2', 'Buy milk', null)],
      { title: 'buy milk', schedule: null },
      ref
    );
    expect(unsched).toMatchObject({ kind: 'auto-replace', reason: 'same-schedule' });
  });

  it('replaces an unscheduled duplicate with a scheduled one (and never wipes an existing schedule)', () => {
    const sched: ReminderSchedule = { date: '2026-12-23', time: '15:00', repeat: 'none' };
    const upgrade = evaluateDuplicateReminder(
      [makeRem('1', 'Call dentist', null)],
      { title: 'Call dentist', schedule: sched },
      ref
    );
    expect(upgrade).toMatchObject({
      kind: 'auto-replace',
      reason: 'more-info',
      nextSchedule: sched
    });

    const preserve = evaluateDuplicateReminder(
      [makeRem('1', 'Call dentist', sched)],
      { title: 'Call dentist', schedule: null },
      ref
    );
    expect(preserve).toMatchObject({
      kind: 'auto-replace',
      reason: 'keep-existing-richer',
      nextSchedule: sched
    });
  });

  it('replaces an older past date with today or a future schedule without asking', () => {
    const future: ReminderSchedule = { date: '2026-12-24', time: '09:00', repeat: 'none' };
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Pay internet bill', { date: '2026-12-18', time: '10:00', repeat: 'none' })],
      { title: 'Pay internet bill', schedule: future },
      ref
    );
    expect(res).toMatchObject({
      kind: 'auto-replace',
      reason: 'newer-date',
      nextSchedule: future
    });
  });

  it('auto-keeps the richer time on the same date when one side is missing time', () => {
    const timed: ReminderSchedule = { date: '2026-12-23', time: '20:00', repeat: 'none' };
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Call sister', { date: '2026-12-23', time: null, repeat: 'none' })],
      { title: 'Call sister', schedule: timed },
      ref
    );
    expect(res).toMatchObject({
      kind: 'auto-replace',
      reason: 'more-info',
      nextSchedule: timed
    });
  });

  it.each([
    ['2026-12-19', '2026-12-20', 'newer-date'],
    ['2026-12-20', '2026-12-19', 'keep-existing-richer'],
    ['2026-12-22', '2026-12-19', 'keep-existing-richer']
  ])('keeps the later of two dates when at least one has passed (%s and %s)', (date, incoming, reason) => {
    const old = makeRem('a', 'Order tea', { date, time: null, repeat: 'none' });
    const decision = evaluateDuplicateReminder([old], {
      title: old.title, schedule: { date: incoming, time: null, repeat: 'none' }
    }, ref);
    expect(decision).toMatchObject({
      kind: 'auto-replace', reason, nextSchedule: { date: date > incoming ? date : incoming }
    });
  });

  it('asks the user (conflict) on conflicting times on the same date', () => {
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Call dentist', { date: '2026-12-23', time: '14:00', repeat: 'none' })],
      { title: 'Call dentist', schedule: { date: '2026-12-23', time: '20:00', repeat: 'none' } },
      ref
    );
    expect(res).toMatchObject({ kind: 'conflict', reason: 'conflicting-time' });
  });

  it.each([
    ['2026-12-19', '2026-12-20', 'newer-date'],
    ['2026-12-20', '2026-12-19', 'keep-existing-richer'],
    ['2026-12-22', '2026-12-19', 'keep-existing-richer']
  ])('keeps the later of two dates when at least one has passed (%s and %s)', (date, incoming, reason) => {
    const old = makeRem('a', 'Order tea', { date, time: null, repeat: 'none' });
    const decision = evaluateDuplicateReminder([old], {
      title: old.title, schedule: { date: incoming, time: null, repeat: 'none' }
    }, ref);
    expect(decision).toMatchObject({
      kind: 'auto-replace', reason, nextSchedule: { date: date > incoming ? date : incoming }
    });
  });

  it('asks the user (conflict) when both dates are today or in the future', () => {
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Call dentist', { date: '2026-12-23', time: '14:00', repeat: 'none' })],
      { title: 'Call dentist', schedule: { date: '2026-12-27', time: '14:00', repeat: 'none' } },
      ref
    );
    expect(res).toMatchObject({ kind: 'conflict', reason: 'conflicting-future-dates' });
  });

  it.each([
    ['2026-12-19', '2026-12-20', 'newer-date'],
    ['2026-12-20', '2026-12-19', 'keep-existing-richer'],
    ['2026-12-22', '2026-12-19', 'keep-existing-richer']
  ])('keeps the later of two dates when at least one has passed (%s and %s)', (date, incoming, reason) => {
    const old = makeRem('a', 'Order tea', { date, time: null, repeat: 'none' });
    const decision = evaluateDuplicateReminder([old], {
      title: old.title, schedule: { date: incoming, time: null, repeat: 'none' }
    }, ref);
    expect(decision).toMatchObject({
      kind: 'auto-replace', reason, nextSchedule: { date: date > incoming ? date : incoming }
    });
  });

  it('asks the user (conflict) when repeat rules differ', () => {
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Pay rent', { date: '2026-12-25', time: null, repeat: 'monthly' })],
      { title: 'Pay rent', schedule: { date: '2026-12-25', time: null, repeat: 'weekly' } },
      ref
    );
    expect(res).toMatchObject({ kind: 'conflict', reason: 'conflicting-repeat' });
  });

  it('normalizes keys and compares weekly days order-insensitively', () => {
    expect(normalizeReminderKey('  Call   Dentist!!  ')).toBe('call dentist');
    expect(
      schedulesEqual(
        { date: '2026-12-22', time: '09:00', repeat: 'weekly', weeklyDays: [3, 1] },
        { date: '2026-12-22', time: '09:00', repeat: 'weekly', weeklyDays: [1, 3] }
      )
    ).toBe(true);
  });

  it('merges into the matching duplicate instead of conflicting after Keep both (8pm -> 9pm Keep both -> 8pm)', () => {
    const ninePm: ReminderSchedule = { date: '2026-12-23', time: '21:00', repeat: 'none' };
    const eightPm: ReminderSchedule = { date: '2026-12-23', time: '20:00', repeat: 'none' };
    // Newest card ("Keep both" prepends) is 9pm; older card is 8pm.
    const reminders = [
      makeRem('2', 'Call Jordan', ninePm),
      makeRem('1', 'Call Jordan', eightPm)
    ];

    const res = evaluateDuplicateReminder(
      reminders,
      { title: 'Call Jordan', schedule: eightPm },
      ref
    );

    expect(res).toMatchObject({
      kind: 'auto-replace',
      reason: 'same-schedule',
      existing: { id: '1' },
      nextSchedule: eightPm
    });
  });

  it('prefers safe auto-upgrade across multiple duplicates before reporting a conflict', () => {
    const ninePm: ReminderSchedule = { date: '2026-12-23', time: '21:00', repeat: 'none' };
    const eightPm: ReminderSchedule = { date: '2026-12-23', time: '20:00', repeat: 'none' };
    const reminders = [
      makeRem('2', 'Call Jordan', ninePm),
      makeRem('1', 'Call Jordan', null)
    ];

    const res = evaluateDuplicateReminder(
      reminders,
      { title: 'Call Jordan', schedule: eightPm },
      ref
    );

    expect(res).toMatchObject({
      kind: 'auto-replace',
      reason: 'more-info',
      existing: { id: '1' },
      nextSchedule: eightPm
    });
  });
});

describe('a monthly reminder whose day of the month was kept by "Next"', () => {
  it('counts as the same schedule as its saved date, so typing it again merges without a question', () => {
    // "The 31st", sitting on the last day of February. Its card reads "Feb 28 · Monthly".
    const kept: ReminderSchedule = {
      date: '2027-02-28',
      time: null,
      repeat: 'monthly',
      monthDay: { day: 31, date: '2027-02-28' }
    };
    const typed: ReminderSchedule = { date: '2027-02-28', time: null, repeat: 'monthly' };
    expect(schedulesEqual(kept, typed)).toBe(true);
    // Asking would show two choices that read exactly the same. The merge keeps the kept day:
    // that is tested where the merge is saved, in overdueAndTracking.test.tsx.
    expect(
      evaluateDuplicateReminder([makeRem('1', 'Pay rent', kept)], { title: 'pay rent', schedule: typed }, ref)
    ).toMatchObject({ kind: 'auto-replace', reason: 'same-schedule' });
  });
});

describe('when one of the two repeats', () => {
  type Some = Partial<ReminderSchedule>;
  const plan = (some: Some | null): ReminderSchedule | null => some && { date: null, time: null, repeat: 'none', ...some };
  /** The one in the list, saved on Monday December 7, and the same words typed again on Tuesday the 22nd. */
  const typedAgain = (there: Some | null, typed: Some | null, more: Partial<ReminderItem> = {}) => {
    const existing = { ...makeRem('1', 'Take pills', plan(there)), createdAt: new Date(2026, 11, 7, 15).getTime(), ...more };
    const decision = evaluateDuplicateReminder([existing], { title: 'take pills', schedule: plan(typed) }, ref);
    if (decision.kind === 'none') throw new Error('It was not seen that the two have the same name');
    const { kind, reason } = decision;
    return { kind, reason, schedule: decision.kind === 'auto-replace' ? decision.nextSchedule : undefined };
  };
  const daily: ReminderSchedule = { repeat: 'daily', date: '2026-12-01', time: '08:00' };
  const mondays: ReminderSchedule = { repeat: 'weekly', weeklyDays: [1], date: '2026-12-07', time: '08:00' };

  it('asks before another time takes the place of one that repeats, also when that began long ago', () => {
    expect(typedAgain(daily, { ...daily, date: '2026-12-22', time: '20:00' })).toEqual({ kind: 'conflict', reason: 'conflicting-time' });
    expect(typedAgain(mondays, { ...mondays, date: '2026-12-28', time: '20:00' })).toEqual({ kind: 'conflict', reason: 'conflicting-time' });
  });

  it('asks when the two come on other days', () => {
    const others: Array<[Some, Some]> = [
      [mondays, { ...mondays, weeklyDays: [2], date: '2026-12-22' }],
      [mondays, { ...mondays, weeklyDays: [1, 4], date: '2026-12-24' }],
      [{ repeat: 'monthly', date: '2026-11-05' }, { repeat: 'monthly', date: '2027-01-20' }],
      [{ repeat: 'yearly', date: '2020-03-03' }, { repeat: 'yearly', date: '2027-04-01' }],
      [{ repeat: 'custom', customEvery: 2, customUnit: 'days', date: '2026-12-21' }, { repeat: 'custom', customEvery: 2, customUnit: 'days', date: '2026-12-22' }],
      // The new one only begins in January.
      [daily, { ...daily, date: '2027-01-11' }]
    ];
    for (const [there, typed] of others) {
      expect(typedAgain(there, typed), JSON.stringify([there, typed])).toEqual({ kind: 'conflict', reason: 'conflicting-future-dates' });
    }
  });

  it('asks when only one of the two repeats, or when they repeat differently', () => {
    const others: Array<[Some, Some]> = [
      [daily, { date: '2026-12-22', time: '08:00' }],
      [{ date: '2026-12-18', time: '08:00' }, daily],
      [{ date: '2026-12-22' }, { ...mondays, date: '2026-12-28' }],
      [{ time: '08:00' }, { ...daily, date: '2026-12-22', time: '20:00' }],
      [{ time: '08:00' }, { ...daily, date: '2026-12-22', time: null }],
      [mondays, { ...daily, date: '2026-12-22' }],
      [{ repeat: 'custom', customEvery: 2, customUnit: 'days', date: '2026-12-21' }, { repeat: 'custom', customEvery: 3, customUnit: 'days', date: '2026-12-23' }],
      [{ repeat: 'custom', customEvery: 1, customUnit: 'weeks', date: '2026-12-21' }, { repeat: 'custom', customEvery: 1, customUnit: 'months', date: '2027-01-21' }]
    ];
    for (const [there, typed] of others) {
      expect(typedAgain(there, typed), JSON.stringify([there, typed])).toEqual({ kind: 'conflict', reason: 'conflicting-repeat' });
    }
  });

  it('sees that it is the same rhythm, and leaves the one in the list as it is', () => {
    const same: Array<[Some, Some]> = [
      [daily, { ...daily, date: '2026-12-22' }],
      // The time of today is over, so the new one would begin tomorrow.
      [daily, { ...daily, date: '2026-12-23' }],
      [mondays, { ...mondays, date: '2026-12-28' }],
      [mondays, { repeat: 'weekly', date: '2026-12-28', time: '08:00' }],
      [{ repeat: 'monthly', date: '2026-11-05' }, { repeat: 'monthly', date: '2027-01-05' }],
      [{ repeat: 'daily' }, { repeat: 'daily', date: '2026-12-22' }]
    ];
    for (const [there, typed] of same) {
      expect(typedAgain(there, typed), JSON.stringify([there, typed])).toEqual({
        kind: 'auto-replace',
        reason: 'same-schedule',
        schedule: plan(there)
      });
    }
  });

  it('gives it a time it did not have, and never takes one away, without losing a turn that is still open', () => {
    expect(typedAgain({ ...mondays, time: null }, { ...mondays, date: '2026-12-28' })).toEqual({
      kind: 'auto-replace',
      reason: 'more-info',
      schedule: plan(mondays)
    });
    expect(typedAgain(mondays, { ...mondays, date: '2026-12-28', time: null })).toEqual({
      kind: 'auto-replace',
      reason: 'keep-existing-richer',
      schedule: plan(mondays)
    });
    expect(typedAgain({ time: '08:00' }, { ...daily, date: '2026-12-22' })).toMatchObject({ kind: 'auto-replace', reason: 'more-info' });
  });

  it('knows on which day one comes that was saved without any', () => {
    // It counts from the Monday it was made on.
    expect(typedAgain({ repeat: 'weekly' }, { repeat: 'weekly', date: '2026-12-28' })).toMatchObject({ reason: 'same-schedule' });
    expect(typedAgain({ repeat: 'weekly' }, { repeat: 'weekly', date: '2026-12-22' })).toMatchObject({ kind: 'conflict' });
  });

  it('never takes a missed turn and its rhythm for the same', () => {
    const once = makeRem('new', 'Take pills', { date: '2026-12-22', time: null, repeat: 'none' });
    const rhythm = makeRem('1', 'Take pills', { ...mondays, date: '2026-12-28' });
    const typed = (schedule: ReminderSchedule | null) => {
      const decision = evaluateDuplicateReminder([once, rhythm], { title: 'Take pills', schedule }, ref);
      return decision.kind === 'none' ? decision : [decision.reason, decision.existing.id];
    };
    expect(typed({ ...mondays, weeklyDays: [1], date: '2026-12-28' })).toEqual(['same-schedule', '1']);
    expect(typed(once.schedule!)).toEqual(['same-schedule', 'new']);
    // Another rhythm is about the rhythm, and another day is about the one that comes once.
    expect(typed({ ...mondays, weeklyDays: [5], date: '2026-12-25' })).toEqual(['conflicting-future-dates', '1']);
    expect(typed({ date: '2026-12-24', time: null, repeat: 'none' })).toEqual(['conflicting-future-dates', 'new']);
  });
});
