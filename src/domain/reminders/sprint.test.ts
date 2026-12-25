import { describe, expect, it } from 'vitest';
import {
  advanceSprint,
  currentSprintStep,
  sprintStepKind,
  sprintSummary,
  startSprint,
  takeBackDone,
  type SprintState
} from './sprint';
import type { ReminderItem, ReminderSchedule } from './types';

const task = (id: string, overrides: Partial<ReminderItem> = {}): ReminderItem => ({
  id,
  title: `Task ${id}`,
  tag: 'General',
  completed: false,
  subReminders: [],
  ...overrides
});

const begin = (...ids: string[]) => startSprint(ids) as SprintState;

describe('startSprint', () => {
  it('walks the tasks in the order it was given', () => {
    expect(startSprint(['b', 'a', 'c'])).toEqual({ ids: ['b', 'a', 'c'], index: 0, done: 0, skipped: 0, moved: 0 });
  });

  it('has nothing to start without tasks', () => {
    expect(startSprint([])).toBeNull();
  });

  it('takes a task that is named twice only once, at its first place', () => {
    expect(startSprint(['a', 'b', 'a', 'c', 'b'])?.ids).toEqual(['a', 'b', 'c']);
  });

  it('leaves the list it was given alone', () => {
    const ids = ['a', 'b'];
    const sprint = begin(...ids);
    sprint.ids.push('c');
    expect(ids).toEqual(['a', 'b']);
  });
});

describe('currentSprintStep', () => {
  const open = [task('a'), task('b'), task('c')];

  it('starts on the first task and says where it is', () => {
    expect(currentSprintStep(begin('a', 'b', 'c'), open)).toEqual({ reminder: open[0], position: 1, total: 3 });
  });

  it('follows the order of the sprint, not the order of the list', () => {
    expect(currentSprintStep(begin('c', 'a'), open)).toEqual({ reminder: open[2], position: 1, total: 2 });
  });

  it('passes over a task that was finished or deleted in the meantime', () => {
    const sprint = begin('a', 'b', 'c');
    // "a" is gone from the list and "b" was ticked somewhere else.
    const now = [task('b', { completed: true }), task('c')];
    expect(currentSprintStep(sprint, now)).toEqual({ reminder: now[1], position: 3, total: 3 });
  });

  it('is over when no task of the sprint is left open', () => {
    expect(currentSprintStep(begin('a', 'b'), [])).toBeNull();
    expect(currentSprintStep(begin('a', 'b'), [task('z')])).toBeNull();
    expect(currentSprintStep({ ...begin('a', 'b'), index: 2 }, open)).toBeNull();
  });

  it('never goes back to a task it has already been past', () => {
    const sprint = { ...begin('a', 'b', 'c'), index: 1 };
    expect(currentSprintStep(sprint, open)?.reminder.id).toBe('b');
    expect(currentSprintStep({ ...sprint, index: 2 }, open)?.reminder.id).toBe('c');
  });

  it('reads a place before the start as the start', () => {
    expect(currentSprintStep({ ...begin('a', 'b'), index: -5 }, open)?.reminder.id).toBe('a');
  });
});

describe('advanceSprint', () => {
  it('counts what happened and moves on to the task after it', () => {
    let sprint = begin('a', 'b', 'c', 'd');
    sprint = advanceSprint(sprint, 'a', 'done');
    expect(sprint).toMatchObject({ index: 1, done: 1, skipped: 0, moved: 0 });
    sprint = advanceSprint(sprint, 'b', 'skipped');
    expect(sprint).toMatchObject({ index: 2, done: 1, skipped: 1, moved: 0 });
    sprint = advanceSprint(sprint, 'c', 'moved');
    expect(sprint).toMatchObject({ index: 3, done: 1, skipped: 1, moved: 1 });
    sprint = advanceSprint(sprint, 'd', 'done');
    expect(sprint).toMatchObject({ index: 4, done: 2, skipped: 1, moved: 1 });
    expect(currentSprintStep(sprint, [task('a'), task('b'), task('c'), task('d')])).toBeNull();
  });

  it('moves past the tasks that were passed over on the way', () => {
    // "a" and "b" were finished elsewhere, so the sprint was already showing "c".
    const sprint = advanceSprint(begin('a', 'b', 'c', 'd'), 'c', 'done');
    expect(sprint).toMatchObject({ index: 3, done: 1 });
  });

  it('changes nothing for a task that is not in the sprint, or one it is already past', () => {
    const sprint = advanceSprint(begin('a', 'b'), 'a', 'done');
    expect(advanceSprint(sprint, 'zzz', 'done')).toBe(sprint);
    expect(advanceSprint(sprint, 'a', 'done')).toBe(sprint);
  });

  it('leaves the sprint it was given alone', () => {
    const sprint = begin('a', 'b');
    advanceSprint(sprint, 'a', 'done');
    expect(sprint).toEqual({ ids: ['a', 'b'], index: 0, done: 0, skipped: 0, moved: 0 });
  });
});

describe('sprintStepKind', () => {
  // Wednesday December 23, 2026, a quarter past ten in the morning.
  const now = new Date(2026, 11, 23, 10, 15);
  const kind = (schedule: ReminderSchedule | null, overrides: Partial<ReminderItem> = {}) =>
    sprintStepKind(task('a', { schedule, ...overrides }), now);

  it('asks about a late task that has a time of day', () => {
    // A meeting at 8:00 this morning, and one at 2:00 PM yesterday.
    expect(kind({ date: '2026-12-23', time: '08:00', repeat: 'none' })).toBe('decide');
    expect(kind({ date: '2026-12-22', time: '14:00', repeat: 'none' })).toBe('decide');
    // Every morning at 8:00, and every Monday.
    expect(kind({ date: '2026-12-01', time: '08:00', repeat: 'daily' })).toBe('decide');
    expect(kind({ date: '2026-12-07', time: '14:00', repeat: 'weekly' })).toBe('decide');
  });

  it('starts the timer for a late task with no time of day', () => {
    expect(kind({ date: '2026-12-22', time: null, repeat: 'none' })).toBe('timer');
    expect(kind({ date: '2026-12-01', time: null, repeat: 'weekly' })).toBe('timer');
  });

  it('starts the timer for a task that is not late', () => {
    expect(kind({ date: '2026-12-23', time: '10:15', repeat: 'none' })).toBe('timer');
    expect(kind({ date: '2026-12-23', time: '21:00', repeat: 'none' })).toBe('timer');
    // It began weeks ago, but its turn of today is still to come.
    expect(kind({ date: '2026-12-01', time: '23:30', repeat: 'daily' })).toBe('timer');
    expect(kind({ date: '2026-12-24', time: '08:00', repeat: 'none' })).toBe('timer');
    expect(kind({ date: '2026-12-23', time: null, repeat: 'none' })).toBe('timer');
    expect(kind({ date: null, time: '08:00', repeat: 'none' })).toBe('timer');
    expect(kind(null)).toBe('timer');
    expect(sprintStepKind(task('a'), now)).toBe('timer');
  });

  it('starts the timer when the time of day cannot be used', () => {
    for (const time of ['', '25:00', '08:60', '8:00', 'soon']) {
      expect(kind({ date: '2026-12-22', time, repeat: 'none' }), time).toBe('timer');
    }
  });

  it('turns to asking at the minute after the time', () => {
    const meeting = task('a', { schedule: { date: '2026-12-23', time: '10:15', repeat: 'none' } });
    expect(sprintStepKind(meeting, new Date(2026, 11, 23, 10, 15))).toBe('timer');
    expect(sprintStepKind(meeting, new Date(2026, 11, 23, 10, 16))).toBe('decide');
  });
});

describe('sprintSummary', () => {
  const after = (done: number, moved: number, skipped: number) =>
    sprintSummary({ ids: ['a'], index: 1, done, moved, skipped });

  it('names only what really happened', () => {
    expect(after(2, 1, 1)).toBe('2 done · 1 moved · 1 skipped');
    expect(after(3, 0, 0)).toBe('3 done');
    expect(after(0, 2, 0)).toBe('2 moved');
    expect(after(0, 0, 4)).toBe('4 skipped');
    expect(after(1, 0, 2)).toBe('1 done · 2 skipped');
  });

  it('says so when nothing was changed', () => {
    expect(after(0, 0, 0)).toBe('Nothing was changed');
  });
});

describe('takeBackDone', () => {
  it('counts one less and goes on from where the sprint is', () => {
    const second = advanceSprint(begin('a', 'b'), 'a', 'done');
    expect(takeBackDone(second)).toEqual({ ids: ['a', 'b'], index: 1, done: 0, skipped: 0, moved: 0 });
    expect(sprintSummary(takeBackDone(second))).toBe('Nothing was changed');
  });

  it('never counts below nothing, when the one before was done in another sprint', () => {
    expect(takeBackDone(begin('a')).done).toBe(0);
  });
});
