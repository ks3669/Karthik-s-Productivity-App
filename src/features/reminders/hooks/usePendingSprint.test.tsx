// @vitest-environment jsdom
import { StrictMode, act, useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingSprint, setPendingSprint } from '../../../core/bridge/playgroundBridge';
import { startSprint, type SprintState } from '../../../domain/reminders/sprint';
import type { ReminderItem } from '../../../domain/reminders/types';
import { QuickSprint } from '../components/QuickSprint';
import { usePendingSprint } from './usePendingSprint';

const task = (id: string, title: string, overrides: Partial<ReminderItem> = {}): ReminderItem => ({
  id,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  ...overrides
});

const calls = () => [task('a', 'Call the dentist'), task('b', 'Call mom back'), task('c', 'Call the plumber')];

let started: string[][];
let root: Root | null = null;
/** How often the page was drawn, to tell "before the first frame" from "a moment later". */
let draws = 0;

/**
 * The part of the Reminders page that matters here: its open tasks, and the sprint it shows.
 * `bare` leaves the sprint's window out, for the checks that count the clocks still running.
 */
function Page({ open, bare = false }: { open: ReminderItem[]; bare?: boolean }) {
  draws += 1;
  const [sprint, setSprint] = useState<SprintState | null>(null);
  usePendingSprint(
    open,
    useCallback((ids: string[]) => {
      started.push(ids);
      setSprint(startSprint(ids));
    }, [])
  );
  return sprint && !bare ? (
    <QuickSprint
      sprint={sprint}
      reminders={open}
      onChange={setSprint}
      onDone={() => {}}
      onMove={() => {}}
      onClose={() => setSprint(null)}
    />
  ) : null;
}

/** Opens the page with these open tasks. Called again, it hands the same page a new list. */
async function openPage(open: ReminderItem[], strict = false) {
  if (!root) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root!.render(strict ? <StrictMode><Page open={open} /></StrictMode> : <Page open={open} />);
  });
}

async function passTime(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const dialogName = () => document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? null;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 23, 10, 15));
  consumePendingSprint();
  started = [];
  draws = 0;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  consumePendingSprint();
  vi.useRealTimers();
});

describe('a quick sprint asked for on Home, when the Reminders page opens', () => {
  it('starts through the tasks that were asked for, in the order they were asked for', async () => {
    setPendingSprint(['c', 'a']);
    await openPage(calls());

    expect(started).toEqual([['c', 'a']]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Call the plumber');
  });

  it('is drawn in the same step as the page, before the browser can show the bare page', () => {
    setPendingSprint(['a']);
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    // Outside the test helper that also runs everything React has put off until later: only
    // what React does in the one step before it lets the browser paint.
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    try {
      flushSync(() => {
        root!.render(<Page open={calls()} />);
      });
      expect(dialogName()).toBe('Quick sprint, task 1 of 1: Call the dentist');
      expect(started).toEqual([['a']]);
    } finally {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    }
  });

  it('is up as soon as the page is, with no moment of the bare page before it', async () => {
    setPendingSprint(['a']);
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    // Drawn in one go, with no time passing and nothing awaited.
    act(() => {
      root!.render(<Page open={calls()} />);
    });
    expect(dialogName()).toBe('Quick sprint, task 1 of 1: Call the dentist');
  });

  it('stops waiting once the sprint has started', async () => {
    setPendingSprint(['a']);
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<Page open={calls()} bare />);
    });
    expect(started).toEqual([['a']]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('opens the page as usual when nothing was asked for', async () => {
    await openPage(calls());
    expect(started).toEqual([]);
    expect(dialogName()).toBeNull();
    expect(draws).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts once, and takes the request with it', async () => {
    setPendingSprint(['a', 'b']);
    await openPage(calls());
    await openPage([...calls(), task('d', 'Call the bank')]);
    await passTime(10_000);

    expect(started).toEqual([['a', 'b']]);
    expect(consumePendingSprint()).toBeNull();
  });

  it('starts once when React draws the page twice, as it does in development', async () => {
    setPendingSprint(['a', 'b']);
    await openPage(calls(), true);

    expect(started).toEqual([['a', 'b']]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Call the dentist');
  });

  it('leaves out a task that was finished or deleted in the meantime, so the count is right', async () => {
    setPendingSprint(['a', 'gone', 'b', 'c']);
    await openPage([task('a', 'Call the dentist'), task('c', 'Call the plumber')]);

    expect(started).toEqual([['a', 'c']]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Call the dentist');
  });

  it('waits for the tasks when the list arrives a moment after the page', async () => {
    setPendingSprint(['a', 'b']);
    await openPage([task('sample', 'A sample task')]);
    expect(started).toEqual([]);
    expect(dialogName()).toBeNull();

    await passTime(1_200);
    await openPage(calls());
    expect(started).toEqual([['a', 'b']]);
    expect(dialogName()).toBe('Quick sprint, task 1 of 2: Call the dentist');
  });

  it('gives up after five seconds, and starts nothing out of nowhere later', async () => {
    setPendingSprint(['a', 'b']);
    await openPage([]);
    await passTime(4_999);
    expect(vi.getTimerCount()).toBe(1);

    await passTime(1);
    expect(vi.getTimerCount()).toBe(0);
    await openPage(calls());
    expect(started).toEqual([]);
    expect(dialogName()).toBeNull();
  });

  it('starts nothing, and shows no "Sprint finished", when none of the tasks is open any more', async () => {
    setPendingSprint(['gone', 'done']);
    await openPage(calls());
    await passTime(5_000);

    expect(started).toEqual([]);
    expect(dialogName()).toBeNull();
  });

  it('does not start a request that waited too long for the page to open', async () => {
    setPendingSprint(['a']);
    vi.advanceTimersByTime(15_001);
    await openPage(calls());

    expect(started).toEqual([]);
    expect(dialogName()).toBeNull();
  });

  it('stops waiting when the page is left', async () => {
    setPendingSprint(['a']);
    await openPage([]);
    expect(vi.getTimerCount()).toBe(1);

    await act(async () => root?.unmount());
    root = null;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('asks a late task with a time of day whether it is done, and starts no timer for it', async () => {
    setPendingSprint(['m']);
    await openPage([task('m', 'Team meeting', { schedule: { date: '2026-12-23', time: '08:00', repeat: 'none' } })]);

    expect(dialogName()).toBe('Quick sprint, task 1 of 1: Team meeting');
    expect(document.body.textContent).toContain('Its time has passed. Is it done, or should it move?');
    expect(document.querySelector('.ignition-clock')).toBeNull();
  });
});
