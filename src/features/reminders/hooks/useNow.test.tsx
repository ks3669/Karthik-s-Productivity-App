// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNow } from './useNow';

let root: Root;
let shown = '';
let draws = 0;

function Clock() {
  const now = useNow();
  draws += 1;
  shown = `${now.getDate()}. ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
  return null;
}

let hidden = false;
const look = (away: boolean) => act(() => { hidden = away; document.dispatchEvent(new Event('visibilitychange')); });
const pass = (seconds: number) => act(() => { vi.advanceTimersByTime(seconds * 1000); });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 23, 57, 40) });
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  hidden = false;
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

it('goes on with every full minute, over midnight too', () => {
  expect(shown).toBe('23. 23:57');
  pass(19);
  expect(shown).toBe('23. 23:57');
  pass(1);
  expect(shown).toBe('23. 23:58');
  pass(60);
  expect(shown).toBe('23. 23:59');
  pass(60);
  expect(shown).toBe('24. 0:00');
  expect(draws).toBe(4);
});

it('rests while nobody looks, and is right at once when somebody comes back', () => {
  look(true);
  pass(3600);
  expect(shown).toBe('23. 23:57');
  look(false);
  expect(shown).toBe('24. 0:57');
  pass(20);
  expect(shown).toBe('24. 0:58');
  look(true);
  expect(vi.getTimerCount()).toBe(0);
});
