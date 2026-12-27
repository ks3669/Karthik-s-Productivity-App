// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useQuiet } from './useQuiet';

let host: HTMLElement;
let root: Root;
const Page = ({ isRunning }: { isRunning: boolean }) => <p>{useQuiet(isRunning)}</p>;
const show = (isRunning: boolean) => act(() => root.render(<Page isRunning={isRunning} />));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const now = () => host.textContent;
const does = (kind: string, more = {}) => act(() => {
  document.dispatchEvent(Object.assign(new Event(kind, { bubbles: true }), more));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('stays while the clock stands still', () => {
  show(false);
  wait(60_000);
  expect(now()).toBe('here');
});

it('goes after a moment, and comes back in two steps, so that the first press lands on nothing', () => {
  show(true);
  wait(3900);
  expect(now()).toBe('here');
  wait(200);
  expect(now()).toBe('away');
  does('pointerdown');
  expect(now()).toBe('back');
  wait(400);
  expect(now()).toBe('here');
  wait(4000);
  expect(now()).toBe('away');
});

it('comes back with a key, and at once when the clock stops', () => {
  show(true);
  wait(4100);
  does('keydown');
  expect(now()).toBe('back');
  wait(5000);
  expect(now()).toBe('away');
  show(false);
  expect(now()).toBe('here');
});

it('takes no press of the keyboard on a button that nobody sees', () => {
  const skip = document.body.appendChild(document.createElement('button'));
  const press = (kind: string, key: string) => {
    const event = new KeyboardEvent(kind, { key, bubbles: true, cancelable: true });
    act(() => { document.activeElement!.dispatchEvent(event); });
    return event.defaultPrevented;
  };
  show(true);
  act(() => skip.focus());
  expect(press('keydown', 'Enter')).toBe(false);
  for (const key of ['Enter', ' ']) {
    wait(4100);
    expect(now()).toBe('away');
    expect([press('keydown', key), press('keyup', key)], 'The first press only shows it').toEqual([true, true]);
    expect(now()).toBe('back');
    wait(400);
    expect([press('keydown', key), press('keyup', key)], 'The second one counts').toEqual([false, false]);
  }
  // No button has the keyboard: the space bar stops the clock, as always.
  act(() => skip.blur());
  wait(4100);
  expect(press('keydown', ' ')).toBe(false);
});

it('knows a mouse that lies still from one that moves', () => {
  show(true);
  does('pointermove', { clientX: 5, clientY: 5 });
  wait(4100);
  does('pointermove', { clientX: 5, clientY: 5 });
  expect(now()).toBe('away');
  does('pointermove', { clientX: 9, clientY: 5 });
  expect(now()).toBe('back');
});

it('waits for somebody who writes or has a menu open', () => {
  const field = document.body.appendChild(document.createElement('input'));
  show(true);
  act(() => field.focus());
  wait(30_000);
  expect(now()).toBe('here');
  act(() => field.blur());
  const menu = document.body.appendChild(document.createElement('div'));
  menu.className = 'menu';
  wait(30_000);
  expect(now()).toBe('here');
  menu.remove();
  wait(4100);
  expect(now()).toBe('away');
});
