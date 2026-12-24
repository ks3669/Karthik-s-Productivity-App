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

describe('the picture of a row that stands somewhere else now', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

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
