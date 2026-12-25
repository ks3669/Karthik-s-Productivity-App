import { afterEach, expect, it, vi } from 'vitest';
import { justNow, screenClock, secondsOnScreen, secondsSince, setHidden } from './where';

afterEach(() => { vi.useRealTimers(); });

it('does not count the time that the app was out of sight', () => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 5) });
  const opened = screenClock();
  const at = Date.now();
  vi.advanceTimersByTime(10_000);
  expect(setHidden(false)).toBe(0); // It was not hidden.
  setHidden(true);
  vi.advanceTimersByTime(60_000);
  expect(secondsOnScreen(opened)).toBe(10);
  setHidden(true); // Said twice, counted once.
  vi.advanceTimersByTime(30_000);
  expect(setHidden(false)).toBe(90);
  vi.advanceTimersByTime(5000);
  expect(secondsOnScreen(opened)).toBe(15);
  expect(secondsSince(at)).toBe(105);
  expect(justNow(at)).toBe(false);
  expect(justNow(Date.now() - 999)).toBe(true);
});
