// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { Said } from '../../core/ui/Said';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { ReminderAlertsProvider } from './components/ReminderAlertsContext';
import { RemindersPage } from './RemindersPage';

/** Wednesday December 30, 2026, noon. */
const NOW = new Date(2026, 11, 30, 12, 0);

const daily = (id: string, title: string, time: string | null = null): ReminderItem => ({
  id,
  title,
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  schedule: { date: '2026-12-29', time, repeat: 'daily' },
  subReminders: []
});

let host: HTMLDivElement;
let root: Root;

const pass = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const saved = (id: string) =>
  (JSON.parse(localStorage.getItem(STORAGE_KEYS.REMINDERS) ?? '[]') as ReminderItem[]).find((one) => one.id === id)!;
/** The window that is open, or the page when there is none. */
const inFront = () => document.querySelector('[role="dialog"]') ?? document.body;
const press = async (name: string | RegExp) => {
  const button = [...inFront().querySelectorAll('button')].find((one) => {
    const words = one.getAttribute('aria-label') ?? one.textContent ?? '';
    return typeof name === 'string' ? words === name : name.test(words);
  });
  if (!button) throw new Error(`Nothing called ${name} in: ${inFront().textContent}`);
  act(() => button.click());
  // A press right after new buttons came up does not count, so the next one waits until it does.
  await pass(500);
};
const open = async (...reminders: ReminderItem[]) => {
  localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  await act(async () => {
    root.render(
      <ReminderAlertsProvider onOpenReminders={() => {}}>
        <RemindersPage onLaunchPomodoro={() => {}} />
        {/* The frame of the app has this line. What was said in a window goes on in it. */}
        <Said />
      </ReminderAlertsProvider>
    );
  });
  await pass(500);
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  host = document.body.appendChild(document.createElement('div'));
  host.id = 'root';
  root = createRoot(host.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  act(() => theWord.clear());
  host.remove();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('one that repeats, done in a window', () => {
  it('says in the quick sprint when it comes back, and brings it back there', async () => {
    await open(daily('pills', 'Take pills', '08:00'), daily('plants', 'Water the plants', '09:00'));
    await press('2 from earlier');
    await press('Do it now');
    expect(inFront().textContent).toContain('1 of 2');
    await press('Done');
    // The next one is up already, and the words are in its window, where they can be pressed.
    expect(inFront().textContent).toContain('2 of 2');
    expect(inFront().textContent).toContain('Done: Take pills');
    await press('Bring it back tomorrow');
    expect(saved('pills')).toMatchObject({ completed: false, schedule: { date: '2026-12-31', time: '08:00', repeat: 'daily' } });
    expect(saved('plants').completed).toBe(false);
  });

  it('says it after two minutes as well', async () => {
    await open(daily('pills', 'Take pills'));
    await press('Start 2-minute ignition for: Take pills');
    expect(inFront().getAttribute('role')).toBe('dialog');
    await press('Done');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('Done: Take pills');
    await press('Bring it back tomorrow');
    expect(saved('pills')).toMatchObject({ completed: false, schedule: { date: '2026-12-31', repeat: 'daily' } });
  });
});

it('does not count what was taken back in the sprint', async () => {
  await open(daily('pills', 'Take pills', '08:00'));
  await press('1 from earlier');
  await press('Do it now');
  await press('Done');
  expect(inFront().textContent).toContain('1 done');
  await press('Undo');
  expect(saved('pills')).toMatchObject({ completed: false, schedule: { date: '2026-12-29' } });
  expect(inFront().textContent).toContain('Nothing was changed');
});
