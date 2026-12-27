// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { steadyClock, takeTurn } from './steady';

/** Stands in for the browser's worker: a clock of its own that nobody holds back. */
class Beside {
  static made: Beside[] = [];
  onmessage: (() => void) | null = null;
  waits: number[] = [];
  isGone = false;
  constructor() { Beside.made.push(this); }
  postMessage(ms: number) { this.waits.push(ms); }
  terminate() { this.isGone = true; }
}
let hidden = false;
const show = (isHidden: boolean) => { hidden = isHidden; document.dispatchEvent(new Event('visibilitychange')); };

beforeEach(() => {
  vi.useFakeTimers();
  Beside.made = [];
  hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.stubGlobal('Worker', Beside);
  URL.createObjectURL = vi.fn(() => 'blob:beside');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('steadyClock', () => {
  it('needs nothing beside the page while somebody looks', () => {
    const ring = vi.fn();
    const clock = steadyClock(ring);
    clock.wait(700);
    vi.advanceTimersByTime(700);
    expect([ring.mock.calls.length, Beside.made.length]).toEqual([1, 0]);
    clock.stop();
  });

  it('goes on in a hidden tab although the page is held back', () => {
    const ring = vi.fn(() => clock.wait(1000));
    const clock = steadyClock(ring);
    clock.wait(1000);
    show(true);
    expect([ring.mock.calls.length, Beside.made.length]).toEqual([1, 1]);
    // The page's own clock does not come at all here.
    for (let i = 0; i < 5; i += 1) Beside.made[0]!.onmessage!();
    expect(ring).toHaveBeenCalledTimes(6);
    expect(Beside.made).toHaveLength(1);
    expect(Beside.made[0]!.waits).toEqual([1000, 1000, 1000, 1000, 1000, 1000]);
    // In front again it looks at once.
    show(false);
    expect(ring).toHaveBeenCalledTimes(7);
    clock.stop();
    expect(Beside.made[0]!.isGone).toBe(true);
    show(true);
    vi.advanceTimersByTime(5000);
    expect(ring).toHaveBeenCalledTimes(7);
  });

  it('still rings where no worker may start', () => {
    vi.stubGlobal('Worker', class { constructor() { throw new Error('Not here'); } });
    const ring = vi.fn();
    const clock = steadyClock(ring);
    hidden = true;
    clock.wait(1000);
    vi.advanceTimersByTime(1000);
    expect(ring).toHaveBeenCalledOnce();
    clock.stop();
  });
});

describe('takeTurn', () => {
  /** Like the browser: one after the other, each until what it returned is done. */
  function locks() {
    let line = Promise.resolve();
    vi.stubGlobal('navigator', { locks: { request: (_what: string, run: () => Promise<void>) => (line = line.then(run)) } });
  }

  it('gives the next tab its turn after a minute, or at once if the first had nothing to do', async () => {
    locks();
    const [idle, first, second] = [vi.fn(() => false), vi.fn(() => true), vi.fn(() => false)];
    [idle, first, second].forEach((act) => takeTurn('round-1', act));
    await vi.advanceTimersByTimeAsync(59_000);
    expect([idle, first, second].map(({ mock }) => mock.calls.length)).toEqual([1, 1, 0]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(second).toHaveBeenCalledOnce();
  });

  it('acts all the same where the browser has no locks or refuses them', async () => {
    const act = vi.fn(() => true);
    takeTurn('round-1', act);
    expect(act).toHaveBeenCalledOnce();
    vi.stubGlobal('navigator', { locks: { request: () => Promise.reject(new Error('Not here')) } });
    takeTurn('round-1', act);
    await vi.advanceTimersByTimeAsync(0);
    expect(act).toHaveBeenCalledTimes(2);
  });
});
