// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { PomodoroMode } from '../PomodoroContext';
import { SailingScene } from './SailingScene';

let host: HTMLElement;
let root: Root;
// The drawing comes a moment after the sky. Here it is there already.
beforeAll(() => import('../../../core/ui/Sea'));
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const show = async (mode: PomodoroMode, remainingSeconds: number, totalSeconds = 1500, isRunning = true) => {
  act(() => root.render(<SailingScene mode={mode} totalSeconds={totalSeconds} remainingSeconds={remainingSeconds} isRunning={isRunning} />));
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(host.querySelector('.sea-boat')).not.toBeNull();
  });
};
const sailed = () => Number(host.querySelector<HTMLElement>('.sea-boat')!.style.getPropertyValue('--sailed'));
const dots = () => host.querySelectorAll('.sea-trail > .is-on').length;

it('sails with the round and leaves its trail behind', async () => {
  await show('focus', 1500);
  expect([sailed(), dots()]).toEqual([0, 0]);
  await show('focus', 750);
  expect(sailed()).toBe(0.5);
  const half = dots();
  await show('focus', 0);
  expect(sailed()).toBe(1);
  expect(half).toBeGreaterThan(5);
  expect(dots()).toBeGreaterThan(half + 5);
});

it('stays at the first island when more is left than the round is long', async () => {
  await show('focus', 1800);
  expect(sailed()).toBe(0);
  await show('focus', 0, 0);
  expect(sailed()).toBe(0);
});

it('rests at the other island in a break', async () => {
  await show('short', 200, 300);
  expect(sailed()).toBe(1);
  await show('long', 900, 900);
  expect(sailed()).toBe(1);
});

it('moves only while the clock runs, and says nothing', async () => {
  await show('focus', 750);
  expect(host.querySelector<HTMLElement>('.sea')!.dataset.moving).toBe('true');
  await show('focus', 750, 1500, false);
  expect(host.querySelector<HTMLElement>('.sea')!.dataset.moving).not.toBe('true');
  expect(host.querySelector('.sky')!.getAttribute('aria-hidden')).toBe('true');
  expect(host.textContent).toBe('');
});
