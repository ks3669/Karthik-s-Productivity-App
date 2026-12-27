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
  const pass = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * 60_000);
  let visibility: DocumentVisibilityState = 'visible';
  const turn = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    waiting.postMessage.mockClear();
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
      serviceWorker: Object.assign(new EventTarget(), { getRegistration: async () => ({ waiting }) })
    }));
    keepUpToDate(({ onNeedRefresh }) => onNeedRefresh());
    turn('visible');
  });
  afterEach(() => { show(''); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('takes over a minute after the page went out of sight, not before', async () => {
    await pass(5);
    turn('hidden');
    await pass(0.8);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    await pass(1);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'TAKE_OVER_IF_ALONE' });
  });

  it('takes over a page in sight only when nobody has touched it for ten minutes', async () => {
    await pass(9);
    window.dispatchEvent(new Event('pointerdown'));
    await pass(9);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    await pass(2);
    expect(waiting.postMessage).toHaveBeenCalled();
  });

  it('waits for half a sentence, for as long as it stands there', async () => {
    show('<input>');
    type('Buy a present for');
    turn('hidden');
    await pass(600);
    expect(waiting.postMessage).not.toHaveBeenCalled();
    type('');
    await pass(1);
    expect(waiting.postMessage).toHaveBeenCalled();
  });
});
