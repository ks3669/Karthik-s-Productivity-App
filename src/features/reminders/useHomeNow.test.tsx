// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useHomeNow } from './useHomeNow';

let root: Root;
let shown = '';
let draws = 0;

function Clock() {
  const now = useHomeNow();
  useEffect(() => void (draws += 1));
  shown = `${now.getDate()}. ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
  return null;
}

let isAway = false;
const pass = (seconds: number) => act(() => { vi.advanceTimersByTime(seconds * 1000); });
/** The computer sleeps: the clock moves on, and no timer of the page runs. */
const sleepUntil = (hour: number, minute: number) => vi.setSystemTime(new Date(2026, 11, 24, hour, minute, 5));
const comeBack = (target: EventTarget, news: string) => act(() => void target.dispatchEvent(new Event(news)));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 23, 57, 40) });
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isAway);
  isAway = false;
  draws = 0;
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Clock />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('goes on with every full minute, over midnight too, and draws nothing in between', () => {
  expect([shown, draws]).toEqual(['23. 23:57', 1]);
  pass(19);
  expect([shown, draws]).toEqual(['23. 23:57', 1]);
  pass(1);
  expect([shown, draws]).toEqual(['23. 23:58', 2]);
  pass(60);
  pass(60);
  expect([shown, draws]).toEqual(['24. 0:00', 4]);
});

it('catches up when somebody comes back to the window or to the tab', () => {
  sleepUntil(7, 0);
  comeBack(window, 'focus');
  expect(shown).toBe('24. 7:00');
  sleepUntil(9, 30);
  comeBack(document, 'visibilitychange');
  expect(shown).toBe('24. 9:30');
  // Coming back again within the same minute changes nothing.
  comeBack(window, 'focus');
  expect(draws).toBe(3);
});

it('catches up within ten seconds of waking even when nothing else happens', () => {
  sleepUntil(7, 0);
  pass(10);
  expect(shown).toBe('24. 7:00');
});

it('rests while nobody can see it, and leaves nothing behind when it is closed', async () => {
  isAway = true;
  comeBack(document, 'visibilitychange');
  expect(vi.getTimerCount()).toBe(0);
  comeBack(window, 'focus');
  expect(vi.getTimerCount()).toBe(0);
  isAway = false;
  comeBack(document, 'visibilitychange');
  expect(vi.getTimerCount()).toBe(1);

  await act(async () => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
  comeBack(window, 'focus');
  comeBack(document, 'visibilitychange');
  expect(vi.getTimerCount()).toBe(0);
});
