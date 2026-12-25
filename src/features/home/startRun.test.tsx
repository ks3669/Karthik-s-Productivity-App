// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { advanceSprint, startSprint } from '../../domain/reminders/sprint';
import type { ReminderItem } from '../../domain/reminders/types';
import { nextRun, restOrGoOn, runSummary, secondsLeft, TWO_MINUTES, useStartRun, type StartRun } from './startRun';

const NOW = new Date(2026, 11, 23, 10, 15);
const task = (id: string, more: Partial<ReminderItem> = {}) =>
  ({ id, title: id, tag: 'General', completed: false, subReminders: [], schedule: null, ...more }) as ReminderItem;
const missed = { schedule: { date: '2026-12-23', time: '08:00', repeat: 'none' } } as Partial<ReminderItem>;
const later = (seconds: number) => NOW.getTime() + seconds * 1000;

describe('two minutes', () => {
  const run = nextRun(startSprint(['a']), [task('a')], NOW)!;

  it('count down in whole seconds and stop at zero', () => {
    expect([0, 0.4, 1, 60, 119.5, 120, 500].map((at) => secondsLeft(run, later(at)))).toEqual([120, 120, 119, 60, 1, 0, 0]);
  });

  it('never get longer when the clock of the device is set back', () => {
    expect(secondsLeft(run, later(-3600))).toBe(120);
    expect(restOrGoOn(run, later(-3600)).left).toBe(TWO_MINUTES);
  });

  it('wait while they are paused, and go on with what was left', () => {
    const resting = restOrGoOn(run, later(30));
    expect([resting.endsAt, secondsLeft(resting, later(30)), secondsLeft(resting, later(900))]).toEqual([null, 90, 90]);
    const goingOn = restOrGoOn(resting, later(900));
    expect([secondsLeft(goingOn, later(900)), secondsLeft(goingOn, later(990))]).toEqual([90, 0]);
  });
});

describe('several, one after the other', () => {
  it('passes over what was finished or deleted meanwhile, and ends when none is left', () => {
    const sprint = startSprint(['a', 'b', 'c', 'd'])!;
    const open = [task('a'), task('b', { completed: true }), task('d')];
    expect(nextRun(sprint, open, NOW)!.id).toBe('a');
    const second = advanceSprint(sprint, 'a', 'done');
    expect(nextRun(second, open, NOW)!.id).toBe('d');
    expect(nextRun(advanceSprint(second, 'd', 'done'), open, NOW)).toBeNull();
    expect(nextRun(null, open, NOW)).toBeNull();
  });

  it('asks about one whose time has passed, and gives every other one a full clock', () => {
    const sprint = startSprint(['a', 'b'])!;
    const open = [task('a', missed), task('b')];
    expect(nextRun(sprint, open, NOW)!.kind).toBe('decide');
    const next = nextRun(advanceSprint(sprint, 'a', 'moved'), open, new Date(later(90)))!;
    expect([next.kind, secondsLeft(next, later(90))]).toEqual(['timer', 120]);
  });

  it('says at the end what really happened', () => {
    const three = startSprint(['a', 'b', 'c'])!;
    const all = ['a', 'b', 'c'].reduce((sprint, id) => advanceSprint(sprint, id, 'done'), three);
    expect(runSummary(all, () => true)).toBe('All 3 done');
    // One was taken back with Undo in the meantime.
    expect(runSummary(all, (id) => id !== 'a')).toBe('2 done');

    const two = advanceSprint(advanceSprint(startSprint(['a', 'b'])!, 'a', 'done'), 'b', 'done');
    expect(runSummary(two, () => true)).toBe('Both done');

    const mixed = advanceSprint(advanceSprint(advanceSprint(three, 'a', 'done'), 'b', 'moved'), 'c', 'skipped');
    expect(runSummary(mixed, (id) => id === 'a')).toBe('1 done, 1 moved, 1 skipped');
    // For a single one the quiet line has already said it.
    expect(runSummary(advanceSprint(startSprint(['a'])!, 'a', 'done'), () => true)).toBe('');
  });
});

describe('a run and the page', () => {
  afterEach(() => setActiveUserScopeId(null));

  it('goes on while another page is open, and never comes to another account', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    let now: readonly [StartRun | null, (next: StartRun | null) => void];
    const Card = () => {
      now = useStartRun();
      return null;
    };
    const visit = async () => {
      const root = createRoot(document.createElement('div'));
      await act(async () => root.render(<Card />));
      return () => act(async () => root.unmount());
    };
    const run = nextRun(startSprint(['a']), [task('a')], NOW);

    let leave = await visit();
    act(() => now[1](run));
    await leave();
    leave = await visit();
    expect(now![0]).toBe(run);
    await leave();

    setActiveUserScopeId('account-b');
    leave = await visit();
    expect(now![0]).toBeNull();
    await leave();
    vi.unstubAllGlobals();
  });
});
