// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keptOrder, placesIn, settle } from './settling';

const kept = (before: string, after: string) => [...keptOrder([...before], [...after])].sort().join('');

describe('what slides when a list changes', () => {
  it('slides everything when only something new comes in or something goes', () => {
    expect(kept('abc', 'abxc')).toBe('abc');
    expect(kept('abcd', 'acd')).toBe('acd');
  });

  it('lets the one that was moved leave and appear, and slides the others', () => {
    expect(kept('abcde', 'bcdea')).toBe('bcde');
    expect(kept('abcde', 'eabcd')).toBe('abcd');
    expect(kept('abcde', 'acdbe')).toBe('acde');
  });

  it('knows nothing to slide in an empty or a completely new list', () => {
    expect(kept('', 'abc')).toBe('');
    expect(kept('abc', '')).toBe('');
    expect(kept('abc', 'xyz')).toBe('');
  });

  it('never slides two lines across each other, whatever the order was', () => {
    const letters = [...'abcdefghij'];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 200; round++) {
      const before = letters.filter(() => random() > 0.2).sort(() => random() - 0.5);
      const after = letters.filter(() => random() > 0.2).sort(() => random() - 0.5);
      const slide = keptOrder(before, after);
      expect(before.filter((one) => slide.has(one))).toEqual(after.filter((one) => slide.has(one)));
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('rows on one page and on two', () => {
  /**
   * Draws rows named by letters in so many columns, line by line, changes them, and says what each one
   * did. There is no layout and no movement in these tests, so both are made up.
   */
  const change = (columns: number, before: string, after: string) => {
    const box = document.body.appendChild(document.createElement('div'));
    const rows = new Map([...before + after].map((name) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.textContent = name;
      return [name, row];
    }));
    const draw = (names: string) => {
      box.querySelectorAll('.row').forEach((row) => row.remove());
      box.append(...[...names].map((name) => rows.get(name)!));
    };
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const all = [...box.children].filter((row) => !row.matches('.ghost'));
      if (this === box) return { left: 0, top: 0, width: columns * 400, height: Math.ceil(all.length / columns) * 40 } as DOMRect;
      const at = all.indexOf(this);
      return { left: (at % columns) * 400, top: Math.floor(at / columns) * 40, width: 300, height: 40 } as DOMRect;
    });
    const did: string[] = [];
    Element.prototype.animate = function (this: HTMLElement, frames) {
      const { transform, opacity } = frames as Record<string, string[]>;
      const { left, top } = this.style;
      if (transform) did.push(`${this.textContent} slides ${transform[0].match(/-?\d+/)}`);
      else if (opacity) did.push(this.matches('.ghost') ? `${this.textContent} fades at ${left} ${top}` : `${this.textContent} appears`);
      return {} as Animation;
    };
    draw(before);
    const places = placesIn(box);
    draw(after);
    settle(box, places);
    return did.sort();
  };

  it('closes up on one page', () => {
    expect(change(1, 'abcd', 'acd')).toEqual(['b fades at 0px 40px', 'c slides 40', 'd slides 40']);
  });

  it('never slides a row to the other page: it leaves where it was and appears where it lands', () => {
    // a b     a c
    // c d  →  d e
    // e
    expect(change(2, 'abcde', 'acde')).toEqual([
      'b fades at 400px 0px',
      'c appears', 'c fades at 0px 40px',
      'd appears', 'd fades at 400px 40px',
      'e appears', 'e fades at 0px 80px'
    ]);
  });

  it('still slides what stays on its page', () => {
    // a b     c d
    // c d  →  e
    // e
    expect(change(2, 'abcde', 'cde')).toEqual([
      'a fades at 0px 0px', 'b fades at 400px 0px', 'c slides 40', 'd slides 40', 'e slides 40'
    ]);
  });

  it('makes no picture of what is outside of the window, so a long list stays quick', () => {
    const many = Array.from({ length: 70 }, (_, index) => String.fromCodePoint(0x4e00 + index)).join('');
    const seen = 2 * Math.ceil(window.innerHeight / 40);
    const did = change(2, many, many.slice(1));
    expect(did.filter((one) => one.includes('fades'))).toHaveLength(seen);
    expect(did.filter((one) => one.includes('appears'))).toHaveLength(seen);
  });
});

describe('the picture of a row that stands somewhere else now', () => {

  it('cannot be found by an id or a name, so a jump always finds the real row', () => {
    // There is no layout and no movement in this test, so both are made up.
    const size = { left: 0, top: 0, width: 300, height: 40 } as DOMRect;
    Element.prototype.animate = () => ({}) as Animation;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(size);
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockReturnValue(document.body);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const box = document.createElement('div');
    box.innerHTML = `
      <div class="row" data-reminder-id="a" data-note-id="a"><button aria-label="Pin a"></button></div>
      <div class="row"></div>
      <div class="row"></div>`;
    document.body.append(box);

    const before = placesIn(box);
    box.append(box.children[0]);
    settle(box, before);

    expect(box.querySelectorAll('.ghost')).toHaveLength(1);
    for (const mark of ['[data-reminder-id]', '[data-note-id]', '[aria-label]']) {
      expect(box.querySelectorAll(mark), mark).toHaveLength(1);
      expect(box.querySelector(`.ghost${mark}, .ghost ${mark}`), mark).toBeNull();
    }
  });
});
