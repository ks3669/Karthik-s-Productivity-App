import { describe, expect, it } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../reminders/types';
import { countWords, dueText, listFacts, noteFacts, noteLength, noteTicks, planChange, taskFacts, taskOfLabel } from './facts';

/** Tuesday January 5, 2027, a quarter past ten. */
const NOW = new Date(2027, 0, 5, 10, 15);
const HOUR = 3_600_000;
const plan = (date: string | null, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderSchedule =>
  ({ date, time, repeat: 'none', ...more });
const task = (more: Partial<ReminderItem> = {}): ReminderItem =>
  ({ id: 't1', title: 'Call the bank', tag: 'General', completed: false, subReminders: [], ...more });

describe('how a task stood', () => {
  it('holds everything that will be gone when the task changes', () => {
    const facts = taskFacts(task({
      category: 'finance', tag: 'Urgent', schedule: plan('2027-01-05', '09:30'), postponeCount: 4, sourceNoteId: 'n1',
      createdAt: NOW.getTime() - 50 * HOUR,
      subReminders: [{ id: 's1', title: 'Find the number', completed: true }, { id: 's2', title: 'Ask', completed: false }]
    }), [], NOW);
    expect(facts).toMatchObject({
      words: 3, category: 'finance', tag: 'urgent', due: '2027-01-05T09:30', late: 45, moves: 4, age: 50, steps: 2, steps_done: 1,
      note: 'n1'
    });
    expect(JSON.stringify(facts)).not.toMatch(/bank|number/i);
  });

  it('counts a task without a time as due at the end of its day', () => {
    expect(taskFacts(task({ schedule: plan('2027-01-05') }), [], NOW).late).toBe(-(13 * 60 + 45));
    expect(taskFacts(task({ schedule: plan('2027-01-03') }), [], NOW).late).toBe(24 * 60 + 10 * 60 + 15);
    expect(taskFacts(task(), [], NOW)).toMatchObject({ due: undefined, late: undefined, repeat: undefined, category: 'none' });
  });

  it('says how it repeats', () => {
    expect(taskFacts(task({ schedule: plan('2027-01-05', null, { repeat: 'custom', customEvery: 3, customUnit: 'days' }) }), [], NOW))
      .toMatchObject({ repeat: 'custom', every: 3 });
    expect(taskFacts(task({ schedule: plan('2027-01-05', null, { repeat: 'weekly', weeklyDays: [1] }) }), [], NOW))
      .toMatchObject({ repeat: 'weekly', every: undefined });
  });

  it('says how full the list was', () => {
    const all = [
      task({ schedule: plan('2027-01-04') }), task({ id: 't2' }), task({ id: 't3', completed: true, schedule: plan('2027-01-01') })
    ];
    expect(listFacts(all, NOW)).toEqual({ open: 2, overdue: 1 });
    expect(taskFacts(all[1], all, NOW)).toMatchObject({ open: 2, overdue: 1 });
  });

  it('copes with a damaged task from an old version', () => {
    expect(taskFacts({ id: 't1', title: 'Old' } as ReminderItem, [], NOW)).toMatchObject({ words: 1, category: 'none', open: 0 });
  });
});

describe('what changed about a date', () => {
  const change = (was: ReminderSchedule | null, next: ReminderSchedule | null) => planChange(was, next);
  it('tells later from earlier, and names both dates', () => {
    expect(change(plan('2027-01-05', '09:30'), plan('2027-01-08', '09:30')))
      .toEqual({ change: 'later', due_was: '2027-01-05T09:30', due: '2027-01-08T09:30' });
    expect(change(plan('2027-01-05'), plan('2027-01-04'))).toMatchObject({ change: 'earlier' });
    expect(change(plan('2027-01-05', '09:30'), plan('2027-01-05', '18:00'))).toMatchObject({ change: 'later' });
    expect(change(plan('2027-01-05', '09:30'), plan('2027-01-05', '08:00'))).toMatchObject({ change: 'earlier' });
    expect(change(plan('2027-01-05'), plan('2027-01-05', '08:00'))).toMatchObject({ change: 'time' });
    expect(change(null, plan('2027-01-05'))).toEqual({ change: 'set', due_was: undefined, due: '2027-01-05' });
    expect(change(plan('2027-01-05'), null)).toEqual({ change: 'clear', due_was: '2027-01-05', due: undefined });
  });

  it('notices a new rhythm, also next to a new date', () => {
    const daily = plan('2027-01-05', null, { repeat: 'daily' });
    expect(change(plan('2027-01-05'), daily)).toMatchObject({ change: 'repeat', repeat_was: 'none', repeat: 'daily' });
    expect(change(daily, plan('2027-01-06'))).toMatchObject({ change: 'later', repeat_was: 'daily', repeat: 'none' });
    const days = (weeklyDays: number[]) => plan('2027-01-05', null, { repeat: 'weekly', weeklyDays });
    expect(change(days([1]), days([1, 3]))).toMatchObject({ change: 'repeat' });
  });

  it('says nothing when nothing changed', () => {
    expect(change(plan('2027-01-05', '09:30'), plan('2027-01-05', '09:30'))).toBeUndefined();
    expect(change(null, null)).toBeUndefined();
    // Leftovers of a rhythm that is not used.
    expect(change(plan('2027-01-05'), plan('2027-01-05', null, { weeklyDays: [2], customEvery: 4 }))).toBeUndefined();
  });
});

it('measures notes without their words', () => {
  const html = '<h1>Trip</h1><ul><li data-type="taskItem" data-checked="true"><p>Pack</p></li>'
    + '<li data-type="taskItem" data-checked="false"><p>Tom &amp; Ann</p></li></ul>';
  expect(noteLength(html)).toBe('TripPackTom . Ann'.length);
  expect(noteLength(undefined)).toBe(0);
  expect(noteTicks(html)).toEqual({ steps: 2, steps_done: 1 });
  expect(noteFacts({ title: 'Trip to Rome', html, createdAt: NOW.getTime() - 2 * HOUR, pinned: true }, NOW))
    .toEqual({ words: 3, chars: 17, age: 2, pinned: true, steps: 2, steps_done: 1 });
  expect(noteFacts({ title: '', html: '<p>Hi</p>', createdAt: NOW.getTime() }, NOW))
    .toEqual({ words: 0, chars: 2, age: 0, pinned: undefined });
});

it('finds the task that a timer label is about', () => {
  const pay = task({ id: 'a1', title: 'Pay' });
  const rent = task({ id: 'a2', title: 'Pay: rent' });
  const done = task({ id: 'a3', title: 'Pay', completed: true });
  expect(taskOfLabel('Pay', [done, pay, rent])?.id).toBe('a1');
  expect(taskOfLabel(' Pay: open the page ', [pay, rent])?.id).toBe('a1');
  expect(taskOfLabel('Pay: rent', [pay, rent])?.id).toBe('a2');
  expect(taskOfLabel('Payday', [pay, rent])).toBeUndefined();
  expect(taskOfLabel('  ', [pay])).toBeUndefined();
});

it('counts words and writes due dates', () => {
  expect([countWords(''), countWords('  one  two\nthree ')]).toEqual([0, 3]);
  expect([dueText(null), dueText(plan(null, '09:00')), dueText(plan('2027-01-05', '09:00'))])
    .toEqual([undefined, undefined, '2027-01-05T09:00']);
});
