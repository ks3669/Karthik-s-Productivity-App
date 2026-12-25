// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { STORAGE_KEYS } from './core/storage/keys';
import { announceWorkspace, setActiveUserScopeId } from './core/storage/scope';

const prefetchService = vi.hoisted(() => vi.fn());
vi.mock('./app/prefetch', () => ({ prefetchService, prefetchAllIdle: () => () => {} }));

/** Wednesday December 23, 2026, a quarter past nine in the morning. */
const NOW = new Date(2026, 11, 23, 9, 15);
/** Every number is a different one, so that none can stand in the place of another. */
const TIMER = {
  durations: { focus: 40, short: 7, long: 20 }, currentMode: 'focus', remainingSeconds: 1234, isRunning: false, endTime: null as number | null,
  completedFocusSessions: 0, soundEnabled: true, autoStart: false, taskLabel: ''
};
let root: Root | null = null;

const save = (timer: Partial<typeof TIMER>, days: Record<string, { minutes: number; sessions: number }> = {}) => {
  window.localStorage.setItem(STORAGE_KEYS.POMODORO_STATE, JSON.stringify({ ...TIMER, ...timer }));
  window.localStorage.setItem(STORAGE_KEYS.POMODORO_HISTORY, JSON.stringify(days));
};
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open() {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(<App />));
  await passTime(50);
}
async function close() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}
const door = () => document.querySelector<HTMLButtonElement>('.door[data-target="pomodoro"]')!;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // The test browser cannot scroll.
  Element.prototype.scrollTo ??= () => {};
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  setActiveUserScopeId(null);
  prefetchService.mockClear();
});
afterEach(async () => {
  await close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the focus timer on Home, in the real app', () => {
  it('says what is saved: how long a round is, the rounds, the task, and the minutes of today only', async () => {
    const says = async (...saved: Parameters<typeof save>) => {
      save(...saved);
      await open();
      const words = door().textContent;
      await close();
      return words;
    };
    const yesterday = { '2026-12-22': { minutes: 95, sessions: 4 } };
    expect(await says({})).toBe('Focus Timer 40 quiet minutes');
    expect(await says({ currentMode: 'short' })).toBe('Focus Timer 40 quiet minutes');
    expect(await says({ completedFocusSessions: 3 }, yesterday)).toBe('Focus Timer 3 rounds so far');
    expect(await says({ completedFocusSessions: 3, taskLabel: 'Write the report' }, yesterday)).toBe('Focus Timer Write the report');
    expect(await says({ completedFocusSessions: 3, taskLabel: 'Write the report' }, { ...yesterday, '2026-12-23': { minutes: 80, sessions: 2 } }))
      .toBe('Focus Timer 80 minutes today');
  });

  it('counts down while it runs, and says when it was started or changed elsewhere', async () => {
    save({ isRunning: true, endTime: NOW.getTime() + 754_000, taskLabel: 'Write the report' }, { '2026-12-23': { minutes: 80, sessions: 2 } });
    await open();
    expect(door().textContent).toBe('Focus Timer 12:34 left');
    await passTime(4000);
    expect(door().textContent).toBe('Focus Timer 12:30 left');
    await close();

    save({ taskLabel: 'Write the report' });
    await open();
    expect(door().textContent).toBe('Focus Timer Write the report');
    save({ taskLabel: 'Pay the rent' });
    await act(async () => announceWorkspace(null));
    await passTime(50);
    expect(door().textContent).toBe('Focus Timer Pay the rent');
  });

  it('fetches the page of the timer before the door is pressed, and then goes there', async () => {
    await open();
    act(() => door().focus());
    expect(prefetchService).toHaveBeenLastCalledWith('pomodoro');
    await act(async () => door().click());
    expect(window.location.hash).toBe('#pomodoro');
  });
});

it('opens "Find or add" from the tip at the bottom of Home', async () => {
  await open();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>('.home-tip-btn')!.click());
  await passTime(50);
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});

describe('an address with more than the name of a page behind the #', () => {
  // Usually `public/link-init.js` is faster. This is for the case that it did not arrive, or that the app was open before.
  const KEYS = '#access_token=made-up&refresh_token=made-up&type=signup';
  const address = () => window.location.pathname + window.location.search + window.location.hash;

  it('is cleaned when the app starts', async () => {
    const before = window.history.length;
    window.history.replaceState(null, '', `/?from=mail${KEYS}`);
    await open();
    expect([address(), window.history.length]).toEqual(['/?from=mail', before]);
    expect(door()).not.toBeNull();
  });

  it('is cleaned while the app is open, and going back does not bring it back', async () => {
    window.history.replaceState(null, '', '/#settings');
    await open();
    const seen: string[] = [];
    const replace = vi.spyOn(window.history, 'replaceState');
    await act(async () => {
      window.location.hash = KEYS;
      await vi.advanceTimersByTimeAsync(50);
    });
    expect([address(), replace.mock.calls.length]).toEqual(['/', 1]);
    replace.mockRestore();
    for (const step of [-1, 1]) {
      await act(async () => {
        window.history.go(step);
        await vi.advanceTimersByTimeAsync(50);
      });
      seen.push(address());
    }
    expect(seen).toEqual(['/#settings', '/']);
  });

  it('stays as it is when it is one of our pages, or the way back from Google', async () => {
    for (const ours of ['/#settings', '/#about', '/?view=1#notes']) {
      window.history.replaceState(null, '', ours);
      await open();
      expect(address()).toBe(ours);
      await close();
    }
    const replace = vi.spyOn(window.history, 'replaceState');
    window.history.replaceState(null, '', '/auth/callback#error=access_denied');
    replace.mockClear();
    await open();
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
  });
});
