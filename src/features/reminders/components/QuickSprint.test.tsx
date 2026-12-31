// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSay } from '../../../core/ui/useSay';
import { startSprint, type SprintState } from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import { QuickSprint } from './QuickSprint';

/** Stands in for the app's own layer: the element the whole app is drawn in. */
let appLayer: HTMLDivElement;
/** Stands in for the page the sprint is started from, somewhere inside the app. */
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
/** Throws the page away and starts a sprint on a new one. */
const startAfresh = (initial: ReminderItem[], ids = initial.map((item) => item.id)) => {
  act(() => root.unmount());
  root = createRoot(host);
  log = [];
  start(initial, ids);
};

// The sprint is drawn outside the page that started it, so the tests look at the whole document
// and not only inside that page.
const text = () => document.body.textContent ?? '';
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
const dialogName = () => dialog()?.getAttribute('aria-label');
const clock = () => document.body.querySelector('.ignition-clock')?.textContent;
const buttons = () => Array.from(document.body.querySelectorAll('button')).map((b) => b.textContent?.trim());
/** Presses a button at once, without waiting for the task to settle on screen. */
const pressAtOnce = (label: string) => {
  const found = Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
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
  appLayer = document.createElement('div');
  appLayer.id = 'root';
  host = document.createElement('div');
  appLayer.appendChild(host);
  document.body.appendChild(appLayer);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  appLayer.remove();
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
    expect(text()).toContain('Since 8:00 AM');
    expect(clock()).toBeUndefined();
    expect(buttons()).toEqual(['Done', 'Move it', 'Skip', 'Stop sprint']);

    press('Move it');
    expect(dialog()!.querySelector('[role="status"]')!.textContent).toBe('Move it to');
    expect(buttons()).toEqual(['Today', 'Tomorrow', 'This weekend', 'Back', 'Stop sprint']);
    press('Back');
    expect(buttons()).toEqual(['Done', 'Move it', 'Skip', 'Stop sprint']);
    expect(log).toEqual([]);

    press('Move it');
    press('Tomorrow');
    expect(log).toEqual(['move m tomorrow']);

    // The late task with no time of day gets the timer.
    expect(dialogName()).toBe('Quick sprint, task 2 of 2: Water the plants');
    expect(clock()).toBe('2:00');
    expect(buttons()).toEqual(['Done', 'Pause', 'Keep going (25m)', 'Add time', 'Skip', 'Stop sprint']);

    press('Done');
    expect(log).toEqual(['move m tomorrow', 'done p']);
    expect(text()).toContain('1 done · 1 moved');
  });

  it('says since when a task is late the way the rest of the app does, and never "due"', () => {
    start([task('i', 'Send the invoice', { schedule: { date: '2026-12-22', time: '17:00', repeat: 'none' } })]);
    expect(dialog()!.querySelector('.is-late')!.textContent).toBe('Since yesterday, 5:00 PM');
    expect(text()).not.toMatch(/due|overdue/i);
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
  });

  it('does not let a double tap stop the sprint, start the long timer or close the end unseen', () => {
    const escape = () => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    const outside = () => act(() => dialog()!.click());

    // The windows differ in height, so a second press can land on any button of the next one.
    start([plants(), ...calls()]);
    press('Done');
    expect(dialogName()).toBe('Quick sprint, task 2 of 4: Call the dentist');
    pressAtOnce('Stop sprint');
    pressAtOnce('Keep going (25m)');
    outside();
    escape();
    expect(log).toEqual(['done p']);
    expect(dialogName()).toBe('Quick sprint, task 2 of 4: Call the dentist');

    // A moment later each of them is taken as meant.
    press('Stop sprint');
    expect(log).toEqual(['done p', 'close']);

    // The same on a question about a late task with a time.
    startAfresh([plants(), meeting()]);
    press('Done');
    expect(dialogName()).toBe('Quick sprint, task 2 of 2: Team meeting');
    pressAtOnce('Stop sprint');
    outside();
    escape();
    expect(log).toEqual(['done p']);

    // And at the end: the last "Done" does not close what it led to.
    press('Done');
    expect(dialogName()).toBe('Quick sprint finished');
    pressAtOnce('Close');
    outside();
    escape();
    expect(log).toEqual(['done p', 'done m']);
    expect(text()).toContain('2 done');
    press('Close');
    expect(log).toEqual(['done p', 'done m', 'close']);
  });

  it('closes when the page around the window is pressed, once the window has been seen', () => {
    start(calls());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    act(() => dialog()!.click());
    expect(log).toEqual(['close']);

    startAfresh([meeting()]);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    // A press inside the window is not a press outside it.
    act(() => document.body.querySelector<HTMLElement>('.dialog')!.click());
    expect(log).toEqual([]);
    act(() => dialog()!.click());
    expect(log).toEqual(['close']);
  });

  it('holds back a double tap on a question: nothing is taken right after it comes up', () => {
    start([meeting(), plants()]);
    for (const label of ['Done', 'Skip', 'Move it', 'Stop sprint']) pressAtOnce(label);
    expect(log).toEqual([]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Team meeting');
    // "Move it" was held back too: the days did not come up.
    expect(buttons()).toEqual(['Done', 'Move it', 'Skip', 'Stop sprint']);
  });

  it('does not take a double tap on "Move it" as a choice of day', () => {
    const escape = () => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    const days = ['Today', 'Tomorrow', 'This weekend', 'Back', 'Stop sprint'];

    start([meeting(), plants()]);
    // The window has been up for a while. The days come up right where "Move it" was.
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    pressAtOnce('Move it');
    expect(buttons()).toEqual(days);

    // The second tap, wherever it lands, is not an answer.
    for (const label of days) pressAtOnce(label);
    act(() => dialog()!.click());
    escape();
    expect(log).toEqual([]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Team meeting');
    expect(buttons()).toEqual(days);

    // Still not just before the wait is over.
    act(() => {
      vi.advanceTimersByTime(349);
    });
    pressAtOnce('Tomorrow');
    expect(log).toEqual([]);

    // A day chosen after the wait does move the task.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    pressAtOnce('Tomorrow');
    expect(log).toEqual(['move m tomorrow']);
    expect(dialogName()).toBe('Quick sprint, task 2 of 2: Water the plants');
  });

  it('does not take a double tap on "Back" as an answer or as stopping the sprint', () => {
    const answers = ['Done', 'Move it', 'Skip', 'Stop sprint'];

    start([meeting(), plants()]);
    press('Move it');
    press('Back');
    expect(buttons()).toEqual(answers);

    // The answers come back right where "Back" was.
    for (const label of answers) pressAtOnce(label);
    act(() => dialog()!.click());
    expect(log).toEqual([]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Team meeting');
    expect(buttons()).toEqual(answers);

    // After the wait each of them is taken as meant.
    press('Move it');
    expect(buttons()).toEqual(['Today', 'Tomorrow', 'This weekend', 'Back', 'Stop sprint']);
    press('Stop sprint');
    expect(log).toEqual(['close']);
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

    startAfresh([meeting()]);
    press('Stop sprint');
    expect(log).toEqual(['close']);
    expect(text()).toBe('no sprint');
  });

  it('closes on Escape, on a timer step, a question and the end', () => {
    const escape = () => {
      act(() => {
        vi.advanceTimersByTime(400);
      });
      act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    };

    start(calls());
    escape();
    expect(log).toEqual(['close']);

    for (const initial of [[meeting()], []]) {
      startAfresh(initial, ['m']);
      escape();
      expect(log).toEqual(['close']);
    }
  });

  it('has a line in each of its windows for what is said meanwhile, for example by an alert card', () => {
    let say!: ReturnType<typeof useSay>;
    const Card = () => {
      say = useSay();
      return null;
    };
    const card = createRoot(document.createElement('div'));
    act(() => card.render(<Card />));
    const saidInWindow = (words: string) => {
      act(() => say(words));
      return dialog()!.querySelector('.said')?.textContent;
    };

    start([meeting(), calls()[0]]);
    expect(saidInWindow('It comes back in 15 minutes')).toBe('It comes back in 15 minutes');
    press('Skip');
    expect(clock()).toBeTruthy();
    expect(saidInWindow('It comes back in 1 hour')).toBe('It comes back in 1 hour');
    press('Skip');
    expect(dialogName()).toBe('Quick sprint finished');
    expect(saidInWindow('Moved to tomorrow')).toBe('Moved to tomorrow');
    act(() => card.unmount());
  });

  it("is drawn in the app's own layer: outside the page that started it, and not on the document itself", () => {
    // Outside the page, so the bar at the bottom of a phone cannot cover its buttons. Inside the
    // app's layer, so an alert that comes due stays on top of it.
    start(calls());
    expect(dialog()?.parentElement).toBe(appLayer);
    expect(host.contains(dialog())).toBe(false);

    // Every kind of window of the sprint, and nothing is left behind when it closes.
    startAfresh([meeting()]);
    expect(dialog()?.parentElement).toBe(appLayer);
    press('Skip');
    expect(dialogName()).toBe('Quick sprint finished');
    expect(dialog()?.parentElement).toBe(appLayer);
    press('Close');
    expect(dialog()).toBeNull();
    expect(Array.from(appLayer.children)).toEqual([host]);
    expect(Array.from(document.body.children)).toEqual([appLayer]);

    // Leaving the page takes the window along.
    startAfresh(calls());
    expect(dialog()).not.toBeNull();
    act(() => root.unmount());
    expect(dialog()).toBeNull();
    expect(Array.from(appLayer.children)).toEqual([host]);
    root = createRoot(host);
  });

  it('is still shown where the app has no layer of its own', () => {
    appLayer.removeAttribute('id');
    start(calls());
    expect(dialog()?.parentElement).toBe(document.body);
    press('Stop sprint');
    expect(dialog()).toBeNull();
    expect(Array.from(document.body.children)).toEqual([appLayer]);
  });

  it('takes the keyboard when each task comes up, and at the end', () => {
    start([plants(), meeting()]);
    // The timer.
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Water the plants');
    expect(document.activeElement).toBe(dialog());
    press('Done');
    // The question about a late task with a time.
    expect(dialogName()).toBe('Quick sprint, task 2 of 2: Team meeting');
    expect(document.activeElement).toBe(dialog());
    press('Skip');
    // The end.
    expect(dialogName()).toBe('Quick sprint finished');
    expect(document.activeElement).toBe(dialog());
    expect(dialog()?.getAttribute('tabindex')).toBe('-1');
  });

  it('still answers when the device clock is set back while a task is up', () => {
    start(calls());
    // The device corrects its clock by an hour, backwards.
    vi.setSystemTime(new Date(2026, 11, 23, 9, 15));
    pressAtOnce('Done');
    expect(log).toEqual(['done a']);
    expect(dialogName()).toBe('Quick sprint, task 2 of 3: Call mom back');
  });

  it('ends the sprint when the user chooses to keep going on one task', () => {
    start([plants(), ...calls()]);
    press('Keep going (25m)');
    expect(log).toEqual(['keep going Water the plants', 'close']);
    expect(text()).toBe('no sprint');
  });

  it('keeps the kind of step it started with while the clock moves on', () => {
    // Due at 10:15, this very minute: not late yet, so it gets the timer.
    const soon = task('s', 'Stand-up', { schedule: { date: '2026-12-23', time: '10:15', repeat: 'none' } });
    start([soon]);
    expect(clock()).toBe('2:00');
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    // It is 10:16 now, so the task has turned late. Something else redraws the page behind.
    act(() => setList((list) => [...list]));
    // The timer stays.
    expect(clock()).toBe('0:30');
    expect(text()).not.toContain('Its time has passed');
  });
});
