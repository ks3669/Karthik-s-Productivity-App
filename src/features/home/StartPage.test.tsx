// @vitest-environment jsdom
import { act, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingFocusTask } from '../../core/bridge/playgroundBridge';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { leaveLeaves, openLeaf, openLeaves, useDrawnLeaves, useLeaves } from '../../core/ui/leaves';
import { Said } from '../../core/ui/Said';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { rememberNotToday } from './components/notToday';
import { StartPage } from './StartPage';
import { useStartCard, type StartCard } from './useStartCard';

const TODAY = '2026-12-23';
/** Wednesday December 23, 2026. */
const at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 23, hour, minute, second);

const task = (id: string, title: string, date: string | null = null, time: string | null = null, more: Partial<ReminderItem> = {}) =>
  ({
    id, title, tag: 'General', completed: false, subReminders: [],
    schedule: date === null && time === null ? null : { date, time, repeat: 'none' }, ...more
  }) as ReminderItem;

const PLANTS = task('plants', 'Water the plants', '2026-12-22');
const MEETING = task('meeting', 'Team meeting', TODAY, '08:00');
const REPORT = task('report', 'Write the yearly report', TODAY, '15:00');
const CALLS = [task('c1', 'Call the dentist'), task('c2', 'Call mom back'), task('c3', 'Call the plumber')];

const onNavigate = vi.fn();
const prefetchService = vi.fn();
const move = vi.fn();
let root: Root | null = null;
let card: StartCard;
let change: (next: ReminderItem[]) => void;

/** The page as Home opens it, with a list that can be ticked. */
function Around({ first }: { first: ReminderItem[] }) {
  const [all, setAll] = useState(first);
  const leaves = useLeaves();
  const drawn = useDrawnLeaves();
  change = setAll;
  const now = new Date();
  card = useStartCard({ all, now, finish: (words, does) => { does?.(); if (words) said.push(words); } });
  const leaf = drawn.find(({ kind }) => kind === 'start');
  const tick = (one: ReminderItem) => setAll((list) => list.map((each) => (each.id === one.id ? { ...each, completed: true } : each)));
  return (
    <>
      {leaf && (
        <StartPage
          leaf={leaf} isLeaving={!leaves.includes(leaf)} card={card} reminders={{ now, move, tick }}
          focusMinutes={25} prefetchService={prefetchService} onNavigate={onNavigate}
        />
      )}
      <Said />
    </>
  );
}
let said: string[] = [];
const draw = async (first: ReminderItem[], isStrict = false) => {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(isStrict ? <StrictMode><Around first={first} /></StrictMode> : <Around first={first} />));
};
/** What "Start now" on Home does. */
const start = async (ids?: string[]) => {
  await act(async () => {
    card.start(ids ?? card.offer!.ids);
    openLeaf('start');
  });
  await settle();
};
/** Another page takes the place of this one. */
async function leave() {
  await act(async () => leaveLeaves());
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}
/** Time passes with the page awake: the clock and the page's timers move together. */
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Long enough after a change for a press to count as meant for what is on screen now. */
const settle = () => passTime(350);

const isUp = () => document.querySelector('.start-page') !== null;
const title = () => document.querySelector('.start-title')?.textContent ?? null;
const detail = () => document.querySelector('.start-detail')?.textContent ?? null;
const clock = () => document.querySelector('[role="timer"]')?.textContent ?? null;
const status = () => document.querySelector('.start-state')?.textContent ?? null;
/** The light behind the words: where it began, and whether it moves. */
const light = () => {
  const style = document.querySelector<HTMLElement>('.two-minute-light')?.style;
  return style ? [style.animationDelay, style.animationPlayState] : null;
};
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.start-page button')];
const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent!;
const button = (name: string) => buttons().find((one) => nameOf(one).startsWith(name));
const names = () => [...document.querySelectorAll('.start-acts button')].map(nameOf);
const press = (name: string) => act(async () => button(name)!.click());
const more = async (name: string) => {
  await press('More ways');
  await press(name);
};
const menu = async () => {
  await press('More ways');
  const list = [...document.querySelectorAll('.start-page .menu-item')].map((one) => one.textContent);
  await press('More ways');
  return list;
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(at(10, 15));
  window.history.replaceState(null, '', '/');
  said = [];
  [onNavigate, prefetchService, move].forEach((spy) => spy.mockClear());
  rememberNotToday(null);
  theWord.clear();
  setActiveUserScopeId(null);
});
afterEach(async () => {
  await passTime(500);
  await leave();
  // Another account takes over for a moment, so that no run of this test goes on in the next.
  setActiveUserScopeId('nobody');
  setActiveUserScopeId(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the page to start with', () => {
  it('shows its words only once its colour is below them, and not on Home', async () => {
    const hidden: string[] = [];
    Element.prototype.animate = vi.fn(function (this: Element, frames: unknown, how: unknown) {
      const [first] = [frames].flat() as Keyframe[];
      const { delay = 0, fill } = how as { delay?: number; fill?: string };
      if (first.opacity === 0 && delay > 0 && fill === 'backwards') hidden.push(this.className);
      return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
    } as Element['animate']);
    const from = document.body.appendChild(document.createElement('button'));
    from.getBoundingClientRect = () => new DOMRect(100, 300, 160, 60);
    await draw([PLANTS]);
    await act(async () => {
      card.start(card.offer!.ids);
      openLeaf('start', '', from);
    });
    expect(hidden).toEqual(['start-bar', 'start-main']);
    Reflect.deleteProperty(Element.prototype, 'animate');
  });

  it('has one thing, the clock and "Done", and saves nothing', async () => {
    await draw([PLANTS]);
    await start();
    expect([title(), status(), clock(), names()]).toEqual(['Water the plants', 'Just two minutes', '2:00', ['Done', 'Add time']]);
    const page = document.querySelector('.start-page')!;
    expect([page.getAttribute('role'), page.getAttribute('aria-modal'), page.getAttribute('aria-label')]).toEqual(['dialog', 'true', 'A good place to start']);
    expect(await menu()).toEqual([
      'Pause', 'Keep going, 25 minutes', 'Today', 'Tomorrow', 'Saturday', 'Hide until tomorrowHome then has no button to start with'
    ]);
    expect([move.mock.calls, said, theWord.now()]).toEqual([[], [], null]);
  });

  it('counts down, and says kindly when the time is over', async () => {
    await draw([PLANTS]);
    await start();
    await passTime(1000);
    expect(clock()).toBe('1:59');
    await passTime(118_000);
    expect(status()).toBe('Just two minutes');
    await passTime(1000);
    expect([clock(), status(), light(), names()]).toEqual(['0:00', 'Two minutes are over. Well started.', null, ['Done', 'Keep going, 25 minutes', 'Add time']]);
  });

  it('waits while it is paused', async () => {
    await draw([PLANTS]);
    await start();
    await passTime(29_650);
    await more('Pause');
    expect([clock(), status()]).toEqual(['1:30', 'Paused']);
    await passTime(600_000);
    expect(clock()).toBe('1:30');
    await more('Resume');
    await passTime(10_000);
    expect([clock(), status()]).toEqual(['1:20', 'Just two minutes']);
  });

  it('has a light that is as far as the clock from its first moment, and rests with it', async () => {
    await draw(CALLS);
    await start();
    expect([clock(), light()]).toEqual(['2:00', ['0s', 'running']]);
    await passTime(39_650);
    // Moving on by itself is up to the light. Told again where to begin, it would jump.
    expect([clock(), light()]).toEqual(['1:20', ['0s', 'running']]);
    await press('Done');
    expect([title(), clock(), light()]).toEqual(['Call mom back', '2:00', ['0s', 'running']]);
    await passTime(30_000);
    await more('Pause');
    expect([clock(), light()]).toEqual(['1:30', ['0s', 'paused']]);
    // Home was open meanwhile. The page is drawn anew, and the light has to catch up.
    await act(async () => window.history.back());
    await act(async () => leaveLeaves());
    await passTime(5000);
    await act(async () => openLeaf('start'));
    expect([clock(), light()]).toEqual(['1:30', ['-30s', 'paused']]);
  });

  it('names one tiny step to begin with: the first open one, or one that fits the words', async () => {
    const begin = async (more: Partial<ReminderItem>) => {
      await draw([task('a', 'Do it', TODAY, null, more)]);
      await start();
      const words = detail();
      await leave();
      setActiveUserScopeId('nobody');
      setActiveUserScopeId(null);
      return words;
    };
    const steps = [{ id: '1', title: 'Collect the numbers', completed: true }, { id: '2', title: 'Draft the first slide', completed: false }];
    expect(await begin({ subReminders: steps as ReminderItem['subReminders'] })).toBe('Draft the first slide');
    expect(await begin({ category: 'finance' })).toMatch(/^\S/);
    expect(await begin({})).toBe('Only start. You can stop whenever you like.');
    expect(await begin({ tag: 'Urgent' })).toContain('Urgent');
  });

  it('closes with "Stop" and stays as it was with Escape, while the clock goes on', async () => {
    await draw([PLANTS]);
    await start();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect([isUp(), card.run?.id]).toEqual([false, 'plants']);
    await passTime(20_000);
    await act(async () => openLeaf('start'));
    expect(clock()).toBe('1:40');
    await settle();
    await press('Stop');
    expect([isUp(), card.run, card.offer?.ids]).toEqual([false, null, ['plants']]);
  });

  it('goes on in the Focus Timer, which is fetched as soon as somebody points at it', async () => {
    await draw([PLANTS]);
    await start();
    await press('More ways');
    expect(prefetchService).not.toHaveBeenCalled();
    act(() => button('Keep going')!.focus());
    expect(prefetchService).toHaveBeenLastCalledWith('pomodoro');
    await press('Keep going');
    expect(onNavigate.mock.calls).toEqual([['pomodoro']]);
    expect([consumePendingFocusTask(), isUp(), card.run]).toEqual(['Water the plants', false, null]);
  });

  it('moves it to another day from the menu', async () => {
    await draw([PLANTS]);
    await start();
    await more('Tomorrow');
    expect(move.mock.calls).toEqual([[PLANTS, '2026-12-24']]);
    expect(isUp()).toBe(false);
  });
});

describe('one whose time has passed', () => {
  it('is never started: it is done, or it moves to the day that was pressed', async () => {
    await draw([MEETING]);
    await start();
    expect([status(), detail(), clock(), light()]).toEqual(['Is it done, or should it move?', 'Since 8:00 AM', null, null]);
    expect(names()).toEqual(['Done', 'Today', 'Tomorrow', 'Saturday']);
    // Whatever stands on the page already is not in the menu as well.
    expect(await menu()).toEqual(['Hide until tomorrowHome then has no button to start with']);
    await press('Saturday');
    expect(move.mock.calls).toEqual([[MEETING, '2026-12-26']]);
    expect(isUp()).toBe(false);
  });

  it('says which task each button is for', async () => {
    await draw([MEETING]);
    await start();
    for (const name of ['Done', 'Tomorrow']) {
      expect(document.getElementById(button(name)!.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Team meeting');
    }
  });
});

describe('several small things, one after the other', () => {
  it('come in their order, and at the end it says what happened', async () => {
    await draw(CALLS);
    await start();
    expect([title(), status(), names()]).toEqual(['Call the dentist', 'Just two minutes, 1 of 3', ['Done', 'Add time', 'Skip']]);
    await press('Done');
    await settle();
    expect([title(), status()]).toEqual(['Call mom back', 'Just two minutes, 2 of 3']);
    await press('Skip');
    await settle();
    await press('Done');
    expect([said, isUp()]).toEqual([['2 done, 1 skipped'], false]);
  });

  it('pass over one that was finished or deleted somewhere else, also while it is up', async () => {
    await draw([...CALLS, REPORT]);
    await start(CALLS.map(({ id }) => id));
    await act(async () => change([{ ...CALLS[1], completed: true }, CALLS[2], REPORT]));
    expect([title(), status()]).toEqual(['Call the plumber', 'Just two minutes, 3 of 3']);
    await act(async () => change([REPORT]));
    expect([isUp(), card.offer?.ids]).toEqual([false, ['report']]);
  });
});

describe('"Something easier"', () => {
  it('offers each other thing once, the smallest first, and not one whose time has passed', async () => {
    const swim = task('swim', 'Swim', TODAY, '18:00');
    const moved = task('tax', 'Tax', TODAY, null, { postponeCount: 3 });
    await draw([PLANTS, MEETING, REPORT, swim, moved, task('milk', 'Buy milk')]);
    await start(['report']);
    const seen: Array<string | null> = [];
    for (let i = 0; i < 5; i += 1) {
      await press('Something easier');
      await settle();
      seen.push(title());
    }
    expect(seen).toEqual(['Swim', 'Buy milk', 'Water the plants', 'Tax', 'Swim']);
    expect(clock()).toBe('2:00');
  });

  it('has several short ones in a row at the very end', async () => {
    await draw([...CALLS, PLANTS, REPORT]);
    await start(['plants']);
    const seen: Array<string | null> = [];
    for (let i = 0; i < 5; i += 1) {
      await press('Something easier');
      await settle();
      seen.push(status()?.endsWith('of 3') ? `${title()}, ${status()}` : title());
    }
    expect(seen).toEqual(['Call the dentist', 'Call mom back', 'Call the plumber', 'Write the yearly report', 'Call the dentist, Just two minutes, 1 of 3']);
  });

  it('is what Home begins with from then on', async () => {
    await draw([PLANTS, task('milk', 'Buy milk')]);
    await start();
    await press('Something easier');
    await settle();
    await press('Stop');
    expect(card.offer?.ids).toEqual(['milk']);
    // Until the next day, or until it is done.
    vi.setSystemTime(new Date(2026, 11, 24, 9, 0));
    await act(async () => change([PLANTS, task('milk', 'Buy milk')]));
    expect(card.offer?.ids).toEqual(['plants']);
  });

  it('is not there when there is nothing else', async () => {
    await draw([PLANTS, MEETING]);
    await start(['plants']);
    expect(names()).toEqual(['Done', 'Add time']);
  });
});

describe('"Hide until tomorrow"', () => {
  it('leaves Home without a button to begin, can be taken back, and is over the next day', async () => {
    await draw([PLANTS, REPORT]);
    await start();
    await more('Hide until tomorrow');
    expect([isUp(), card.offer, card.isHidden, theWord.now()?.words]).toEqual([false, null, true, 'Hidden until tomorrow']);
    await act(async () => change([REPORT]));
    expect(card.offer).toBeNull();
    await act(async () => theWord.now()!.undo!());
    expect(card.offer?.ids).toEqual(['report']);

    await start();
    await more('Hide until tomorrow');
    await leave();
    await draw([PLANTS]);
    expect(card.isHidden).toBe(true);
    vi.setSystemTime(new Date(2026, 11, 24, 0, 1));
    await act(async () => change([PLANTS, REPORT]));
    expect([card.isHidden, card.offer?.ids]).toEqual([false, ['plants']]);
  });

  it('holds for the account it was pressed in, not for another one', async () => {
    await draw([PLANTS]);
    await start();
    await more('Hide until tomorrow');
    await leave();
    setActiveUserScopeId('account-b');
    await draw([PLANTS]);
    expect([card.isHidden, card.offer?.ids]).toEqual([false, ['plants']]);
  });
});

describe('a double tap', () => {
  it('starts once, and does not finish what it has just started', async () => {
    await draw([PLANTS]);
    await act(async () => {
      card.start(['plants']);
      openLeaf('start');
    });
    await passTime(120);
    await press('Done');
    expect([isUp(), title()]).toEqual([true, 'Water the plants']);
    await settle();
    await press('Done');
    expect(isUp()).toBe(false);
  });

  it('finishes one of several, not two', async () => {
    await draw(CALLS);
    await start();
    await press('Done');
    await passTime(150);
    await press('Done');
    expect(title()).toBe('Call mom back');
  });

  it('does not leave the buttons dead when the device clock is set back', async () => {
    await draw([PLANTS]);
    await start();
    vi.setSystemTime(at(8, 0));
    await press('Done');
    expect(isUp()).toBe(false);
  });
});

describe('the keyboard', () => {
  it('goes to the page when it opens, and stays on "Done" from one to the next', async () => {
    await draw(CALLS);
    await start();
    expect(document.activeElement?.className).toContain('start-page');
    act(() => button('Done')!.focus());
    await press('Done');
    expect(nameOf(document.activeElement!)).toBe('Done');
  });

  it('does not press the next one while Enter is held down', async () => {
    await draw(CALLS);
    await start();
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    act(() => void button('Done')!.dispatchEvent(held));
    expect(held.defaultPrevented).toBe(true);
  });
});

it('stops its clocks when it closes, in development mode too, where every effect runs twice', async () => {
  await draw([PLANTS], true);
  await start();
  await passTime(1000);
  expect(clock()).toBe('1:59');
  await press('Stop');
  await passTime(1000);
  await leave();
  expect([openLeaves(), vi.getTimerCount()]).toEqual([[], 0]);
});
