// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { afterUnfold } from './afterUnfold';

let part: HTMLElement;
let end: (how: 'opened' | 'gone') => void;
const then = vi.fn();
/** A browser that still opens the part, for as long as nobody calls `end`. */
const moves = () => {
  const finished = new Promise<void>((resolve, reject) => { end = (how) => (how === 'opened' ? resolve() : reject(new Error(how))); });
  Object.assign(part.closest('.unfold')!, { getAnimations: () => [{ finished }] });
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div class="unfold"><p>Sure?</p></div>';
  part = document.querySelector('p')!;
});
afterEach(() => {
  vi.useRealTimers();
  then.mockReset();
});

it('goes on right after the usual time when nothing moves any more', () => {
  afterUnfold(() => part, then);
  vi.advanceTimersByTime(339);
  expect(then).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(then).toHaveBeenCalledOnce();
});

it.each(['opened', 'gone'] as const)('waits on a phone that opens it late, until it has %s', async (how) => {
  moves();
  afterUnfold(() => part, then);
  await vi.advanceTimersByTimeAsync(2000);
  expect(then).not.toHaveBeenCalled();
  end(how);
  await vi.advanceTimersByTimeAsync(0);
  expect(then).toHaveBeenCalledOnce();
});

it('does nothing after it was called off, before the time and while the part still moves', async () => {
  afterUnfold(() => part, then)();
  await vi.advanceTimersByTimeAsync(2000);
  moves();
  const callOff = afterUnfold(() => part, then);
  await vi.advanceTimersByTimeAsync(400);
  callOff();
  end('opened');
  await vi.advanceTimersByTimeAsync(2000);
  expect(then).not.toHaveBeenCalled();
});
