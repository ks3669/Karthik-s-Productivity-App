// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingSprint, setPendingSprint } from './playgroundBridge';

describe('a quick sprint asked for on another page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 23, 10, 15));
    consumePendingSprint();
  });

  afterEach(() => {
    consumePendingSprint();
    vi.useRealTimers();
  });

  it('hands over nothing when none was asked for', () => {
    expect(consumePendingSprint()).toBeNull();
  });

  it('is handed over once, with its tasks in order', () => {
    setPendingSprint(['c', 'a', 'b']);
    expect(consumePendingSprint()).toEqual(['c', 'a', 'b']);
    expect(consumePendingSprint()).toBeNull();
  });

  it('keeps only the newest request', () => {
    setPendingSprint(['a']);
    setPendingSprint(['b', 'c']);
    expect(consumePendingSprint()).toEqual(['b', 'c']);
    expect(consumePendingSprint()).toBeNull();
  });

  it('is not changed by what happens later to the list it was given', () => {
    const ids = ['a', 'b'];
    setPendingSprint(ids);
    ids.push('c');
    ids[0] = 'z';
    expect(consumePendingSprint()).toEqual(['a', 'b']);
  });

  it('takes an empty list as no request, which also drops an older one', () => {
    setPendingSprint([]);
    expect(consumePendingSprint()).toBeNull();

    setPendingSprint(['a']);
    setPendingSprint([]);
    expect(consumePendingSprint()).toBeNull();
  });

  it('still stands a few seconds later, while the Reminders page loads', () => {
    setPendingSprint(['a']);
    vi.advanceTimersByTime(15_000);
    expect(consumePendingSprint()).toEqual(['a']);
  });

  it('is dropped when it was never picked up, so it cannot start a sprint out of nowhere later', () => {
    setPendingSprint(['a']);
    vi.advanceTimersByTime(15_001);
    expect(consumePendingSprint()).toBeNull();

    // And it is gone for good, not waiting for the clock to change.
    vi.setSystemTime(new Date(2026, 11, 23, 10, 15));
    expect(consumePendingSprint()).toBeNull();
  });

  it('is not thrown away when the device clock is set back in between', () => {
    setPendingSprint(['a']);
    vi.setSystemTime(new Date(2026, 11, 23, 9, 0));
    expect(consumePendingSprint()).toEqual(['a']);
  });

  it('saves nothing on the device', () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    setPendingSprint(['a', 'b']);
    consumePendingSprint();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
