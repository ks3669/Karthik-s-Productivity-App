// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startSprint, type SprintState } from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import { QuickSprint } from './QuickSprint';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let log: string[];
/** Lets a test change the list from outside, as another tab or the list behind the sprint would. */
let setList: (change: (list: ReminderItem[]) => ReminderItem[]) => void;

const task = (id: string, title: string, overrides: Partial<ReminderItem> = {}): ReminderItem => ({
  id,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  ...overrides
});

const calls = () => [task('a', 'Call the dentist'), task('b', 'Call mom back'), task('c', 'Call the plumber')];
// Late, with a time of day: 8:00 this morning. The clock below says 10:15.
const meeting = () =>
  task('m', 'Team meeting', { schedule: { date: '2026-12-23', time: '08:00', repeat: 'none' } });
// Late, with no time of day: it was for yesterday.
const plants = () => task('p', 'Water the plants', { schedule: { date: '2026-12-22', time: null, repeat: 'none' } });

/** Keeps the sprint and the list the way the Reminders page does, and writes down what was asked of it. */
function Harness({ ids, initial }: { ids: string[]; initial: ReminderItem[] }) {
  const [list, setListState] = useState(initial);
  const [sprint, setSprint] = useState<SprintState | null>(() => startSprint(ids));
  setList = setListState;
  if (!sprint) return <p>no sprint</p>;
  return (
    <QuickSprint
      sprint={sprint}
      reminders={list.filter((item) => !item.completed)}
      onChange={setSprint}
      onDone={(id) => {
        log.push(`done ${id}`);
        setListState((now) => now.map((item) => (item.id === id ? { ...item, completed: true } : item)));
      }}
      onMove={(id, target) => log.push(`move ${id} ${target}`)}
      onKeepGoing={(title) => log.push(`keep going ${title}`)}
      onClose={() => {
        log.push('close');
        setSprint(null);
      }}
    />
  );
}

const start = (initial: ReminderItem[], ids = initial.map((item) => item.id)) =>
  act(() => root.render(<Harness ids={ids} initial={initial} />));

const text = () => host.textContent ?? '';
const dialogName = () => host.querySelector('[role="dialog"]')?.getAttribute('aria-label');
const buttons = () => Array.from(host.querySelectorAll('button')).map((b) => b.textContent?.trim());
/** Presses a button at once, without waiting for the task to settle on screen. */
const pressAtOnce = (label: string) => {
  const found = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  expect(found, `a button called "${label}"`).toBeTruthy();
  act(() => found!.click());
};
/** Presses a button the way a person does: a moment after the task came up. */
const press = (label: string) => {
  act(() => {
    vi.advanceTimersByTime(400);
  });
  pressAtOnce(label);
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  vi.useFakeTimers();
  // Wednesday December 23, 2026, a quarter past ten in the morning.
  vi.setSystemTime(new Date(2026, 11, 23, 10, 15));
  log = [];
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a quick sprint', () => {
  it('walks through the tasks one at a time: 1 of 3, Done, Skip, and says what happened', () => {
    start(calls());
    expect(dialogName()).toBe('Quick sprint, task 1 of 3: Call the dentist');
    expect(text()).toContain('Quick sprint · 1 of 3');
    expect(text()).toContain('2:00');
    expect(text()).not.toContain('Call mom back');

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(text()).toContain('1:55');

    press('Done');
    expect(log).toEqual(['done a']);
    expect(dialogName()).toBe('Quick sprint, task 2 of 3: Call mom back');
    // The next task gets its own two minutes.
    expect(text()).toContain('2:00');

    press('Skip');
    expect(log).toEqual(['done a']);
    expect(dialogName()).toBe('Quick sprint, task 3 of 3: Call the plumber');

    press('Done');
    expect(log).toEqual(['done a', 'done c']);
    expect(dialogName()).toBe('Quick sprint finished');
    expect(text()).toContain('Sprint finished');
    expect(text()).toContain('2 done · 1 skipped');
    expect(buttons()).toEqual(['Close']);

    press('Close');
    expect(log).toEqual(['done a', 'done c', 'close']);
    expect(text()).toBe('no sprint');
  });

  it('asks about a late task that has a time of day, and does not start the timer for it', () => {
    start([meeting(), plants()]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Team meeting');
    expect(text()).toContain('Its time has passed. Is it done, or should it move?');
    expect(text()).toContain('Was due:');
    expect(text()).toContain('8:00 AM');
    expect(host.querySelector('.ignition-clock')).toBeNull();
    expect(buttons()).toEqual(['Done', 'Move it', 'Skip', 'Stop sprint']);

    press('Move it');
    expect(text()).toContain('Move it to:');
    expect(buttons()).toEqual(['Today', 'Tomorrow', 'This Weekend', 'Back', 'Stop sprint']);
    press('Back');
    expect(buttons()).toEqual(['Done', 'Move it', 'Skip', 'Stop sprint']);
    expect(log).toEqual([]);

    press('Move it');
    press('Tomorrow');
    expect(log).toEqual(['move m tomorrow']);

    // The late task with no time of day gets the timer.
    expect(dialogName()).toBe('Quick sprint, task 2 of 2: Water the plants');
    expect(host.querySelector('.ignition-clock')?.textContent).toBe('2:00');
    expect(buttons()).toEqual(['Pause', 'Done', 'Skip', 'Keep going (25m)', 'Stop sprint']);

    press('Done');
    expect(log).toEqual(['move m tomorrow', 'done p']);
    expect(text()).toContain('1 done · 1 moved');
  });

  it('ticks a late task with a time when the answer is Done, and can skip it', () => {
    start([meeting(), { ...meeting(), id: 'n', title: 'Dentist' }]);
    press('Done');
    expect(log).toEqual(['done m']);
    expect(dialogName()).toBe('Quick sprint, task 2 of 2: Dentist');
    press('Skip');
    expect(log).toEqual(['done m']);
    expect(text()).toContain('1 done · 1 skipped');
  });

  it('passes over a task that was finished or deleted somewhere else in the meantime', () => {
    start(calls());
    // While the first task is up, the second is ticked in the list behind and the third stays.
    act(() => setList((list) => list.map((item) => (item.id === 'b' ? { ...item, completed: true } : item))));
    expect(dialogName()).toBe('Quick sprint, task 1 of 3: Call the dentist');
    press('Skip');
    expect(dialogName()).toBe('Quick sprint, task 3 of 3: Call the plumber');

    // The task that is up is deleted: the sprint has nothing left.
    act(() => setList((list) => list.filter((item) => item.id !== 'c')));
    expect(dialogName()).toBe('Quick sprint finished');
    expect(text()).toContain('1 skipped');
  });

  it('takes a second press that comes right after the first as a double tap, not as an answer', () => {
    start(calls());
    press('Done');
    expect(dialogName()).toBe('Quick sprint, task 2 of 3: Call mom back');

    // The second task's buttons are now where the finger just was.
    pressAtOnce('Done');
    pressAtOnce('Skip');
    expect(log).toEqual(['done a']);
    expect(dialogName()).toBe('Quick sprint, task 2 of 3: Call mom back');

    act(() => {
      vi.advanceTimersByTime(349);
    });
    pressAtOnce('Done');
    expect(log).toEqual(['done a']);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    pressAtOnce('Done');
    expect(log).toEqual(['done a', 'done b']);
    expect(dialogName()).toBe('Quick sprint, task 3 of 3: Call the plumber');

    // Stopping is always allowed, even at once.
    pressAtOnce('Stop sprint');
    expect(log).toEqual(['done a', 'done b', 'close']);
  });

  it('holds back a double tap on a question too, but lets its choices open at once', () => {
    start([meeting(), plants()]);
    pressAtOnce('Done');
    pressAtOnce('Skip');
    expect(log).toEqual([]);
    pressAtOnce('Move it');
    pressAtOnce('Tomorrow');
    expect(log).toEqual([]);
    expect(buttons()).toEqual(['Today', 'Tomorrow', 'This Weekend', 'Back', 'Stop sprint']);
    press('Tomorrow');
    expect(log).toEqual(['move m tomorrow']);
  });

  it('says so when it could change nothing', () => {
    start([], ['gone-1', 'gone-2']);
    expect(dialogName()).toBe('Quick sprint finished');
    expect(text()).toContain('Nothing was changed');
  });

  it('stops without touching the task when asked to, from every kind of step', () => {
    start(calls());
    press('Stop sprint');
    expect(log).toEqual(['close']);
    expect(text()).toBe('no sprint');

    log = [];
    start([meeting()]);
    // The same list was kept by React, so start afresh for a late task with a time.
    act(() => root.unmount());
    root = createRoot(host);
    start([meeting()]);
    press('Stop sprint');
    expect(log).toEqual(['close']);
  });

  it('closes on Escape, on a timer step, a question and the end', () => {
    const escape = () => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));

    start(calls());
    escape();
    expect(log).toEqual(['close']);

    for (const initial of [[meeting()], []]) {
      act(() => root.unmount());
      root = createRoot(host);
      log = [];
      start(initial, ['m']);
      escape();
      expect(log).toEqual(['close']);
    }
  });

  it('ends the sprint when the user chooses to keep going on one task', () => {
    start([plants(), ...calls()]);
    press('Keep going (25m)');
    expect(log).toEqual(['keep going Water the plants', 'close']);
    expect(text()).toBe('no sprint');
  });

  it('keeps the kind of step it started with while the clock moves on', () => {
    // Due at 10:16, one minute from now: not late yet, so it gets the timer.
    const soon = task('s', 'Stand-up', { schedule: { date: '2026-12-23', time: '10:16', repeat: 'none' } });
    start([soon]);
    expect(host.querySelector('.ignition-clock')?.textContent).toBe('2:00');
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    // Its time has passed in the meantime. The timer stays.
    expect(host.querySelector('.ignition-clock')?.textContent).toBe('0:30');
    expect(text()).not.toContain('Its time has passed');
  });
});
