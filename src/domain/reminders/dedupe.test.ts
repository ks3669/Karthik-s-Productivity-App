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

  it('asks the user (conflict) on conflicting times on the same date', () => {
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Call dentist', { date: '2026-12-23', time: '14:00', repeat: 'none' })],
      { title: 'Call dentist', schedule: { date: '2026-12-23', time: '20:00', repeat: 'none' } },
      ref
    );
    expect(res).toMatchObject({ kind: 'conflict', reason: 'conflicting-time' });
  });

  it('asks the user (conflict) when both dates are today or in the future', () => {
    const res = evaluateDuplicateReminder(
      [makeRem('1', 'Call dentist', { date: '2026-12-23', time: '14:00', repeat: 'none' })],
      { title: 'Call dentist', schedule: { date: '2026-12-27', time: '14:00', repeat: 'none' } },
      ref
    );
    expect(res).toMatchObject({ kind: 'conflict', reason: 'conflicting-future-dates' });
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
