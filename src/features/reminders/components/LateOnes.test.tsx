// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LateOnes } from './LateOnes';

let host: HTMLDivElement;
let root: Root;
const did = { onDoNow: vi.fn(), onMoveAll: vi.fn() };

const show = (count: number) => act(() => root.render(<LateOnes count={count} {...did} />));
/** What can be pressed right now, as it is read. */
const buttons = () => [...host.querySelectorAll('button')].map((button) => button.textContent);
const press = (name: string) =>
  act(() => {
    const button = [...host.querySelectorAll('button')].find(({ textContent }) => textContent === name)!;
    button.focus();
    button.click();
    vi.runAllTimers();
  });
const chip = () => host.querySelector<HTMLButtonElement>('.chip')!;
const isOpen = () => chip().getAttribute('aria-expanded') === 'true';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('is not there while nothing is late', () => {
  show(0);
  expect(host.textContent).toBe('');
  expect(buttons()).toEqual([]);
});

it('is one small chip at rest, and no word on it blames', () => {
  show(3);
  expect(buttons()).toEqual(['3 from earlier']);
  press('3 from earlier');
  expect(buttons()).toEqual(['3 from earlier', 'Do it now', 'Today', 'Tomorrow', 'This weekend']);
  expect(host.textContent).toContain('or move all to');
  expect(host.textContent).not.toMatch(/overdue|late|missed|fail/i);
  press('3 from earlier');
  expect(buttons()).toEqual(['3 from earlier']);
  expect(did.onDoNow).not.toHaveBeenCalled();
  expect(did.onMoveAll).not.toHaveBeenCalled();
});

it('speaks of one when there is only one', () => {
  show(1);
  press('1 from earlier');
  expect(host.textContent).toContain('or move it to');
});

it('goes through them now, or moves all of them, and closes after each answer', () => {
  show(2);
  press('2 from earlier');
  press('Do it now');
  expect(did.onDoNow).toHaveBeenCalledTimes(1);
  expect(did.onMoveAll).not.toHaveBeenCalled();
  expect(isOpen()).toBe(false);
  for (const [name, target] of [['Today', 'today'], ['Tomorrow', 'tomorrow'], ['This weekend', 'weekend']]) {
    press('2 from earlier');
    press(name);
    expect(did.onMoveAll).toHaveBeenLastCalledWith(target);
    expect(isOpen()).toBe(false);
  }
  expect(did.onMoveAll).toHaveBeenCalledTimes(3);
  expect(did.onDoNow).toHaveBeenCalledTimes(1);
});

it('closes with Escape or a press anywhere else, and changes nothing', () => {
  show(2);
  press('2 from earlier');
  [...host.querySelectorAll('button')].at(-1)!.focus();
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(isOpen()).toBe(false);
  expect(document.activeElement).toBe(chip());
  press('2 from earlier');
  expect(isOpen()).toBe(true);
  act(() => {
    document.body.click();
    vi.runAllTimers();
  });
  expect(isOpen()).toBe(false);
  expect(did.onMoveAll).not.toHaveBeenCalled();
});

it('goes when the last one is done, and is closed when it comes back', () => {
  show(1);
  press('1 from earlier');
  show(0);
  expect(buttons()).toEqual([]);
  show(2);
  expect(buttons()).toEqual(['2 from earlier']);
});
