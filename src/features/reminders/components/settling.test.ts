import { describe, expect, it } from 'vitest';
import { keptOrder } from './settling';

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
