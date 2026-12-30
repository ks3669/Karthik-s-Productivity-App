// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeLeaf, followHistory, leaveLeaves, openLeaf, openLeaves } from './leaves';
import { ignoreSecond } from './pressed';

const button = () => document.querySelector('button')!;
const heard = vi.fn();
const tap = (x: number, y: number) =>
  button().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }));
const enter = (repeat = false) => {
  button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, repeat }));
  button().click();
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<button>Go</button>';
  button().addEventListener('click', heard);
});
afterEach(() => {
  vi.advanceTimersByTime(2000);
  leaveLeaves();
  heard.mockClear();
  vi.useRealTimers();
});

it('lets the second tap on the same spot do nothing, and only that one', () => {
  tap(100, 100);
  ignoreSecond();
  vi.advanceTimersByTime(180);
  tap(108, 95);
  expect(heard).toHaveBeenCalledTimes(1);
  // Elsewhere is something else, and a moment later it is meant.
  tap(100, 200);
  expect(heard).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(300);
  tap(100, 100);
  expect(heard).toHaveBeenCalledTimes(3);
});

it('does the same for Enter, for as long as it is held down', () => {
  enter();
  ignoreSecond();
  vi.advanceTimersByTime(100);
  enter();
  for (let i = 0; i < 20; i += 1) {
    vi.advanceTimersByTime(60);
    enter(true);
  }
  expect(heard).toHaveBeenCalledTimes(1);
  // A finger that comes meanwhile is no second Enter.
  tap(5, 5);
  expect(heard).toHaveBeenCalledTimes(2);
  // A new press is meant, and what is held after that one is not our business.
  enter();
  enter(true);
  expect(heard).toHaveBeenCalledTimes(4);
});

it('waits for nothing when the last press was long ago, or was none', () => {
  tap(100, 100);
  vi.advanceTimersByTime(900);
  ignoreSecond();
  tap(100, 100);
  button().click();
  ignoreSecond();
  button().click();
  expect(heard).toHaveBeenCalledTimes(4);
});

it('holds the page still under a double tap that opens or closes something, and not under one that goes back twice', () => {
  tap(50, 50);
  openLeaf('day', '2027-01-04');
  tap(50, 50);
  expect(heard).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(500);
  openLeaf('reminder', 'dentist');
  vi.advanceTimersByTime(500);
  // Back to the day, and with the next press on the same arrow back to the page.
  tap(20, 20);
  closeLeaf();
  tap(20, 20);
  expect(heard).toHaveBeenCalledTimes(3);
  closeLeaf();
  expect(openLeaves()).toEqual([]);
  tap(20, 20);
  expect(heard).toHaveBeenCalledTimes(3);
});

it('leaves every press alone when a page changes and nothing was open on it', () => {
  const stop = followHistory();
  tap(50, 50);
  // The browser says this for each step in its history, also when another page just takes the place of one.
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  tap(50, 50);
  expect(heard).toHaveBeenCalledTimes(2);
  // Whoever has pressed somewhere else in between means the next one.
  openLeaf('day', '2027-01-04');
  tap(300, 300);
  tap(50, 50);
  expect(heard).toHaveBeenCalledTimes(4);
  stop();
});

it('does not begin again what a double tap on “Done” has finished', () => {
  openLeaf('reminder', 'dentist');
  openLeaf('start');
  vi.advanceTimersByTime(500);
  tap(200, 300);
  closeLeaf();
  tap(200, 300);
  expect([heard.mock.calls.length, openLeaves().map(({ kind }) => kind)]).toEqual([1, ['reminder']]);
});
