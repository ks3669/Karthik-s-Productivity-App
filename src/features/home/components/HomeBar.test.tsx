// @vitest-environment jsdom
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { leaveLeaves, openLeaf } from '../../../core/ui/leaves';
import { theWord } from '../../../core/ui/useSay';
import { homeLine } from '../homeLine';
import type { FindRestProps } from './FindBar';
import { FindRest } from './FindRest';
import { HomeBar } from './HomeBar';

const add = vi.fn<(words: string) => Promise<boolean>>();
const near = vi.fn();
let root: Root;
let page: HTMLElement;
const typed = homeLine();

const input = () => page.querySelector<HTMLInputElement>('.universal-search-input')!;
const bar = () => page.querySelector<HTMLElement>('.home-bar')!;
const show = (Rest: ComponentType<FindRestProps> | null, takenBack: { words: string } | null = null) => act(async () => root.render(
  <section className="home">
    <button type="button">Start now</button>
    <HomeBar reminders={{ all: [], add, addMany: add as never, takenBack }} onNavigate={vi.fn()} found={{ Rest, near }} typed={typed} />
  </section>
));
const type = (words: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), words);
  input().dispatchEvent(new Event('input', { bubbles: true }));
});
const key = (name: string, on: Element = document.activeElement!, more: KeyboardEventInit = {}) =>
  act(async () => void on.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more })));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS, '[]');
  window.localStorage.setItem(STORAGE_KEYS.NOTES, '[]');
  window.localStorage.setItem(STORAGE_KEYS.NOTES_SEED_VERSION, 'done');
  add.mockReset().mockResolvedValue(true);
  near.mockReset();
  typed.write('');
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
});

afterEach(async () => {
  await act(async () => leaveLeaves());
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  theWord.clear();
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the line on Home', () => {
  it('can be typed in before the search is there, and an Enter that came too early still counts', async () => {
    await show(null);
    await act(async () => input().focus());
    expect(near).toHaveBeenCalled();
    await type('Buy milk');
    await key('Enter');
    expect([input().value, add.mock.calls.length]).toEqual(['Buy milk', 0]);
    await show(FindRest);
    expect(add.mock.calls).toEqual([['Buy milk']]);
    expect(input().value).toBe('');
  });

  it('forgets that Enter when something else was typed since', async () => {
    await show(null);
    await act(async () => input().focus());
    await type('Buy milk');
    await key('Enter');
    await type('Buy milk and bread');
    await show(FindRest);
    expect([add.mock.calls.length, input().value]).toEqual([0, 'Buy milk and bread']);
  });

  it('says so when the search takes long, and keeps the words', async () => {
    vi.useFakeTimers();
    await show(null);
    await act(async () => input().focus());
    await type('Buy milk');
    const asked = near.mock.calls.length;
    await act(async () => vi.advanceTimersByTime(4100));
    expect(theWord.now()?.words).toBe('Search is still loading. Your words stay here');
    await type('Buy milk an');
    expect(near.mock.calls.length, 'It is asked for again').toBeGreaterThan(asked);
    expect(input().value).toBe('Buy milk an');
  });

  it('takes the keyboard when somebody just begins to type, and leaves other keys alone', async () => {
    await show(FindRest);
    const start = page.querySelector('button')!;
    for (const [name, more] of [[' ', {}], ['Enter', {}], ['Tab', {}], ['c', { metaKey: true }], ['c', { ctrlKey: true }]] as const) {
      await key(name, document.body, more);
      expect(document.activeElement, name).not.toBe(input());
    }
    const elsewhere = document.body.appendChild(document.createElement('input'));
    elsewhere.focus();
    await key('b', elsewhere);
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
    const asks = document.body.appendChild(document.createElement('div'));
    asks.setAttribute('role', 'dialog');
    await key('b', document.body);
    expect(document.activeElement).not.toBe(input());
    asks.remove();

    start.focus();
    await key('b', start);
    expect(document.activeElement).toBe(input());
  });

  it('is quiet while the list of today lies on the page', async () => {
    await show(FindRest);
    await act(async () => openLeaf('today'));
    await key('b', document.body);
    expect(document.activeElement).not.toBe(input());
    expect(bar().querySelector('.universal-search-results')).toBeNull();
    await act(async () => leaveLeaves());
    expect(bar().querySelector('.universal-search-results')).not.toBeNull();
  });

  it('gives words back that were taken back, once', async () => {
    const takenBack = { words: 'Buy milk' };
    await show(FindRest, takenBack);
    expect(input().value).toBe('Buy milk');
    await type('');
    await show(FindRest);
    await show(FindRest, takenBack);
    expect(input().value, 'They were used already').toBe('');
  });

  describe('makes room for what is found', () => {
    /** The page is 800 high from 58 on, and the line stands at `top`. */
    const stand = (top: number, height = 62) => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.classList.contains('home-search')) return { top, bottom: top + height, height } as DOMRect;
        return { top: 58, bottom: 858, height: 800 } as DOMRect;
      });
    };
    const small = (isSmall: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({
      matches: isSmall && query.includes('max-width: 700px'), addEventListener() {}, removeEventListener() {}
    }));
    const seen = (height: number, offsetTop = 0) => {
      const view = Object.assign(new EventTarget(), { height, offsetTop });
      vi.stubGlobal('visualViewport', view);
      return view;
    };
    /** All that was found is so high. */
    const found = (height: number) => vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(height);
    const room = () => [bar().hasAttribute('data-up'), bar().style.getPropertyValue('--up'), bar().style.getPropertyValue('--room')];
    afterEach(() => vi.restoreAllMocks());

    it('stays in the middle of a big screen, with everything below it', async () => {
      small(false);
      seen(900);
      stand(419);
      found(300);
      await show(FindRest);
      await act(async () => input().focus());
      await type('milk');
      expect(room()).toEqual([false, '0px', '361px']);
    });

    it('goes up there only as far as it has to, and down again once nothing is typed', async () => {
      small(false);
      seen(900);
      stand(419);
      const height = found(300);
      await show(FindRest);
      await act(async () => input().focus());
      expect(bar().hasAttribute('data-up'), 'Nothing is typed yet').toBe(false);
      // A whole month to pick a day from.
      height.mockReturnValue(420);
      await type('dentist jan 38');
      expect(room()).toEqual([true, '-59px', '420px']);
      height.mockReturnValue(300);
      await type('dentist jan 3');
      expect(room(), 'It does not go down under somebody who types').toEqual([true, '-59px', '420px']);
      // And nothing takes the whole window.
      height.mockReturnValue(2000);
      await type('dentist jan 38');
      expect(room()).toEqual([true, '-199px', '560px']);
      await type('');
      expect(bar().hasAttribute('data-up')).toBe(false);
    });

    it('goes to the top on a phone, above the letters on its screen', async () => {
      small(true);
      const view = seen(900);
      stand(560, 56);
      await show(FindRest);
      await act(async () => input().focus());
      await type('milk');
      expect(room()).toEqual([true, '-494px', '720px']);
      // The letters come in, and the browser moves what is seen.
      Object.assign(view, { height: 480, offsetTop: 90 });
      await act(async () => void view.dispatchEvent(new Event('resize')));
      expect(room()).toEqual([true, '-462px', '400px']);
    });

    it('stays below the bar, though the page itself reaches up behind it', async () => {
      small(true);
      seen(900);
      stand(560, 56);
      await show(FindRest);
      const page = bar().closest('.home')!.parentElement!;
      page.style.paddingTop = '58px';
      await act(async () => input().focus());
      await type('milk');
      expect(room()).toEqual([true, '-436px', '662px']);
      page.style.paddingTop = '';
    });
  });
});
