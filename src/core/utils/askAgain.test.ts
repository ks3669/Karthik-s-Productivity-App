// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAgain } from './askAgain';

describe('a part of the app that gets lost on the way', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.head.replaceChildren();
  });
  const lostTimes = (times: number) => {
    let asked = 0;
    return vi.fn(async () => {
      asked += 1;
      if (asked <= times) throw new Error('lost');
      return 'here';
    });
  };

  it('is asked for once when it comes', async () => {
    const load = lostTimes(0);
    await expect(askAgain(load)).resolves.toBe('here');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('is asked for again, up to three times', async () => {
    const load = lostTimes(3);
    const part = askAgain(load);
    await vi.advanceTimersByTimeAsync(499);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1 + 2000 + 5000);
    await expect(part).resolves.toBe('here');
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('says so when it never comes', async () => {
    const load = lostTimes(99);
    const part = expect(askAgain(load)).rejects.toThrow('lost');
    await vi.advanceTimersByTimeAsync(60_000);
    await part;
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('says so at once without any network', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const load = lostTimes(1);
    await expect(askAgain(load)).rejects.toThrow('lost');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('waits for lost styles, but not for ever', async () => {
    const link = document.head.appendChild(document.createElement('link'));
    link.setAttribute('data-lost', '1');
    const shown = vi.fn();
    void askAgain(lostTimes(0)).then(shown);
    await vi.advanceTimersByTimeAsync(1000);
    expect(shown).not.toHaveBeenCalled();
    link.removeAttribute('data-lost');
    await vi.advanceTimersByTimeAsync(200);
    expect(shown).toHaveBeenCalled();

    link.setAttribute('data-lost', '1');
    const shownAnyway = vi.fn();
    void askAgain(lostTimes(0)).then(shownAnyway);
    await vi.advanceTimersByTimeAsync(5000);
    expect(shownAnyway).toHaveBeenCalled();

    // Nobody asks for this one any more, so every page opened from now on would wait for nothing.
    link.setAttribute('data-gone', '');
    const shownAtOnce = vi.fn();
    void askAgain(lostTimes(0)).then(shownAtOnce);
    await vi.advanceTimersByTimeAsync(0);
    expect(shownAtOnce).toHaveBeenCalled();
  });
});
