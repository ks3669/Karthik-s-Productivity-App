// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { LEAVES, PAGES } from './app/prefetch';
import { STORAGE_KEYS } from './core/storage/keys';
import { announceWorkspace, setActiveUserScopeId } from './core/storage/scope';

const prefetchService = vi.hoisted(() => vi.fn());
vi.mock('./app/prefetch', async (original) => ({
  ...(await original<typeof import('./app/prefetch')>()), prefetchService, prefetchFrom: () => () => {}
}));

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
const focus = () => document.querySelector<HTMLButtonElement>('.home-ideas [data-target="pomodoro"]')!;
/** Today, with all that can be done with it, lies behind the number on Home. */
const openToday = async () => {
  await act(async () => document.querySelector<HTMLButtonElement>('.home-count')!.click());
  await passTime(50);
};

// They are files of their own. Read once, each is there with the press.
beforeAll(async () => {
  await Promise.all([LEAVES.today(), LEAVES.reminder(), PAGES.settings()]);
});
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
  it('is offered with the length somebody has set, fetched before the press, and opened by it', async () => {
    save({});
    await open();
    await openToday();
    expect(focus().textContent).toBe('Just focus, 40 minutes');
    act(() => focus().focus());
    expect(prefetchService).toHaveBeenLastCalledWith('pomodoro');
    await act(async () => focus().click());
    expect(window.location.hash).toBe('#pomodoro');
  });

  it('counts down in the menu while it runs, and says so when it was started or changed elsewhere', async () => {
    const menu = () => document.querySelector('.ws-nav-end.tabular-nums')?.textContent ?? null;
    save({ isRunning: true, endTime: NOW.getTime() + 754_000, taskLabel: 'Write the report' });
    await open();
    expect(menu()).toBe('12:34');
    await passTime(4000);
    expect(menu()).toBe('12:30');
    await close();

    save({});
    await open();
    expect(menu()).toBeNull();
    save({ isRunning: true, endTime: Date.now() + 60_000 });
    await act(async () => announceWorkspace(null));
    await passTime(50);
    expect(menu()).toMatch(/^(01:00|00:59)$/);
  });
});

describe('what lies behind Home, in the real app', () => {
  const press = (words: string) =>
    act(async () => [...document.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent!.startsWith(words))!.click());
  const goTo = async (page: string) => {
    await act(async () => document.querySelector<HTMLButtonElement>(`.ws-sidebar [aria-label="${page}"]`)!.click());
    await passTime(50);
  };
  const look = () => [document.body.dataset.backdrop, document.body.dataset.themePalette, document.querySelector('.sky') !== null];

  it('is a picture, until somebody chooses only the colors, or white and black, in the settings', async () => {
    await open();
    expect(look()).toEqual(['picture', 'velvet', true]);
    for (const [words, ...expected] of [['Only colors', 'colors', 'velvet', false], ['Plain', 'plain', 'monochrome', false]] as const) {
      await goTo('Settings');
      await press(words);
      await goTo('Home');
      expect(look()).toEqual(expected);
    }
    await close();
    // It is still so after the page was closed, and the look from before comes back with the picture.
    window.history.replaceState(null, '', '/');
    await open();
    expect(look()).toEqual(['plain', 'monochrome', false]);
    await goTo('Settings');
    await press('Picture');
    await goTo('Home');
    expect(look()).toEqual(['picture', 'velvet', true]);
  });
});

describe('what lies open on a page, in the real app', () => {
  const reminders = [
    { id: 'lunch', title: 'Lunch', tag: 'General', completed: false, subReminders: [], schedule: { date: '2026-12-23', time: '12:30', repeat: 'none' } }
  ];
  const opened = () => [...document.querySelectorAll('.leaf')].map((leaf) => leaf.getAttribute('aria-label'));
  const press = async (selector: string) => {
    await act(async () => document.querySelector<HTMLElement>(selector)!.click());
    await passTime(50);
  };
  const lit = () => document.querySelector('.ws-nav [aria-current="page"]')?.getAttribute('aria-label');
  const stepBack = async () => {
    await act(async () => window.history.back());
    await passTime(50);
  };

  it('goes one on the other and back again, with the button of the page and with that of the browser', async () => {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
    await open();
    await openToday();
    expect([opened(), lit()]).toEqual([['1 task today'], 'Reminders']);
    await press('.days .row-title');
    expect(opened()).toEqual(['1 task today', 'Lunch']);
    expect(document.querySelector('.leaf-place.is-top .leaf-back')!.getAttribute('aria-label')).toBe('Back to 1 task today');
    await press('.leaf-place.is-top .leaf-back');
    expect(opened()).toEqual(['1 task today']);
    await press('.days .row-title');
    await stepBack();
    await stepBack();
    expect([opened(), lit(), window.location.hash]).toEqual([[], 'Home', '']);
  });

  it('is still there when somebody comes back from the page it led to', async () => {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
    await open();
    await openToday();
    await press('.days .row-title');
    await press('[aria-label="Open in Reminders"]');
    expect([opened(), window.location.hash]).toEqual([[], '#reminder']);
    await stepBack();
    expect([opened(), window.location.hash]).toEqual([['1 task today', 'Lunch'], '']);
  });
});

it('has the page it opens with there at once. Only a page that takes the place of another comes in softly', async () => {
  const isAtOnce = () => document.querySelector<HTMLElement>('.ws-stage-body')!.dataset.first === 'true';
  const go = async (name: string) => {
    await act(async () => document.querySelector<HTMLButtonElement>(`.ws-sidebar [aria-label="${name}"]`)!.click());
    await passTime(50);
  };
  await open();
  expect(isAtOnce()).toBe(true);
  await go('Settings');
  expect(isAtOnce()).toBe(false);
  // Home is the first one again, and still it now comes after another.
  await go('Home');
  expect(isAtOnce()).toBe(false);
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
    expect(document.querySelector('.home-count')).not.toBeNull();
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
