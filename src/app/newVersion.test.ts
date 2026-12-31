// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdNewVersion, keepUpToDate, wouldLoseSomething } from './newVersion';

const show = (html: string) => { document.body.innerHTML = html; };
const type = (words: string) => { document.querySelector<HTMLInputElement>('input, textarea')!.value = words; };

describe('what somebody would lose', () => {
  afterEach(() => { show(''); holdNewVersion('timer', false); });

  it('is nothing on a page without anything typed or open', () => {
    show('<input type="text"><textarea></textarea><input type="checkbox" checked><p>Words to read</p><dialog></dialog>');
    expect(wouldLoseSomething()).toBe(false);
  });

  it.each(['<input>', '<input type="search">', '<input type="email">', '<input type="password">', '<textarea></textarea>'])(
    'is what stands in %s', (field) => {
      show(field);
      expect(wouldLoseSomething()).toBe(false);
      type('Call the den');
      expect(wouldLoseSomething()).toBe(true);
    });

  it.each(['<div contenteditable="true"></div>', '<article class="note-reader-body"></article>', '<article class="note-sheet"></article>', '<div role="dialog"></div>', '<dialog open></dialog>'])(
    'is the open place of %s', (place) => {
      show(place);
      expect(wouldLoseSomething()).toBe(true);
    });

  it('is the running timer, until it stops', () => {
    holdNewVersion('timer', true);
    expect(wouldLoseSomething()).toBe(true);
    holdNewVersion('timer', false);
    expect(wouldLoseSomething()).toBe(false);
  });

  it('is work that some part of the app has not saved yet', () => {
    const ask = (event: Event) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    expect(wouldLoseSomething()).toBe(true);
    window.removeEventListener('beforeunload', ask);
    expect(wouldLoseSomething()).toBe(false);
  });
});

describe('a new version that waits', () => {
  const waiting = { postMessage: vi.fn() };
  const update = vi.fn(async () => {});
  /** What the browser knows. A release may still be on its way. */
  const registration: { waiting?: typeof waiting; update: typeof update } = { update };
  const pass = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * 60_000);
  let visibility: DocumentVisibilityState = 'visible';
  let arrive = () => {};
  let stop = new AbortController();
  const turn = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    waiting.postMessage.mockClear();
    update.mockClear();
    delete registration.waiting;
    visibility = 'visible';
    // Each test opens the app anew, so the page of the one before stops listening.
    stop = new AbortController();
    for (const place of [window, document]) {
      const listen = place.addEventListener.bind(place);
      vi.spyOn(place, 'addEventListener').mockImplementation((name: string, run: EventListenerOrEventListenerObject, how?: AddEventListenerOptions | boolean) =>
        listen(name, run, { ...(typeof how === 'object' ? how : { capture: how }), signal: stop.signal }));
    }
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
      serviceWorker: Object.assign(new EventTarget(), { getRegistration: async () => registration })
    }));
    keepUpToDate(({ onNeedRefresh }) => {
      arrive = () => {
        registration.waiting = waiting;
        onNeedRefresh();
      };
    });
  });
  afterEach(() => { stop.abort(); show(''); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('takes over a minute after the page went out of sight, not before', async () => {
    await pass(1);
    arrive();
    await pass(4);
    turn('hidden');
    await pass(0.8);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    await pass(1);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'TAKE_OVER_IF_ALONE' });
  });

  it('takes over a page in sight only when nobody has touched it for ten minutes', async () => {
    await pass(1);
    arrive();
    await pass(8);
    window.dispatchEvent(new Event('pointerdown'));
    await pass(9);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    await pass(2);
    expect(waiting.postMessage).toHaveBeenCalled();
  });

  it('comes while the app is opened, before somebody begins', async () => {
    await pass(0.1);
    arrive();
    await pass(0);
    expect(waiting.postMessage).toHaveBeenCalledTimes(1);
  });

  it('does not come any more once somebody has begun, or has looked at the page for a while', async () => {
    window.dispatchEvent(new Event('pointerdown'));
    arrive();
    await pass(5);
    expect(waiting.postMessage).not.toHaveBeenCalled();
  });

  it('comes the moment somebody is back, although the clocks of a phone stood still', async () => {
    window.dispatchEvent(new Event('keydown'));
    arrive();
    turn('hidden');
    // Hours go by, and nothing runs in the meantime.
    vi.setSystemTime(Date.now() + 5 * 3_600_000);
    turn('visible');
    await pass(0);
    expect(waiting.postMessage).toHaveBeenCalledTimes(1);
  });

  it('stays away when somebody was only gone for a moment', async () => {
    window.dispatchEvent(new Event('keydown'));
    arrive();
    turn('hidden');
    vi.setSystemTime(Date.now() + 20_000);
    turn('visible');
    await pass(5);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('is looked for when somebody comes back, and comes when it is there before they begin', async () => {
    await pass(3);
    turn('hidden');
    vi.setSystemTime(Date.now() + 3_600_000);
    turn('visible');
    await pass(0);
    expect(update).toHaveBeenCalledTimes(1);
    expect(waiting.postMessage, 'It is still on its way').not.toHaveBeenCalled();
    await pass(0.1);
    arrive();
    await pass(0);
    expect(waiting.postMessage).toHaveBeenCalledTimes(1);
  });

  it('is looked for without the internet too, and nothing breaks', async () => {
    update.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    turn('hidden');
    vi.setSystemTime(Date.now() + 3_600_000);
    turn('visible');
    await pass(1);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('waits for half a sentence, for as long as it stands there', async () => {
    show('<input>');
    type('Buy a present for');
    arrive();
    turn('hidden');
    vi.setSystemTime(Date.now() + 3_600_000);
    turn('visible');
    await pass(0.1);
    expect(waiting.postMessage, 'Also when somebody comes back').not.toHaveBeenCalled();
    turn('hidden');
    await pass(600);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    type('');
    await pass(1);
    expect(waiting.postMessage).toHaveBeenCalled();
  });
});
