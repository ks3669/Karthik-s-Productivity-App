// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PomodoroMode } from '../PomodoroContext';
import { SailingScene } from './SailingScene';

let host: HTMLElement;
let root: Root;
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

const show = (mode: PomodoroMode, remainingSeconds: number, totalSeconds = 1500) =>
  act(() => root.render(
    <SailingScene mode={mode} totalSeconds={totalSeconds} remainingSeconds={remainingSeconds} formattedTime="12:30" statusText="Focusing" isRunning />
  ));
const sailed = () => Number(host.querySelector<HTMLElement>('.scene-boat')!.style.getPropertyValue('--sailed'));
const dots = () => host.querySelectorAll('.scene-trail > .is-on').length;

it('sails with the round and leaves its trail behind', () => {
  show('focus', 1500);
  expect([sailed(), dots()]).toEqual([0, 0]);
  show('focus', 750);
  expect([sailed(), dots()]).toEqual([0.5, 14]);
  show('focus', 0);
  expect([sailed(), dots()]).toEqual([1, 27]);
});

it('stays at the first island when more is left than the round is long', () => {
  show('focus', 1800);
  expect(sailed()).toBe(0);
  show('focus', 0, 0);
  expect(sailed()).toBe(0);
});

it('rests at the other island in a break', () => {
  show('short', 200, 300);
  expect(sailed()).toBe(1);
  show('long', 900, 900);
  expect(sailed()).toBe(1);
});

it('says the time in words, and nothing of the picture', () => {
  show('focus', 750);
  expect(host.querySelector('[role=timer]')!.textContent).toBe('12:30');
  expect(host.querySelector('.scene-view')!.getAttribute('aria-hidden')).toBe('true');
  expect(host.querySelector('.scene-view')!.textContent).toBe('');
});
