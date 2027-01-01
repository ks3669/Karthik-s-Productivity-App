import { expect, it } from 'vitest';
import { CATEGORIES } from '../../domain/finance/types';
import { FAMILIES, inkOf } from './colours';

it('gives every category exactly one colour, and no two of them the same', () => {
  const all = FAMILIES.flatMap(([, categories]) => categories);
  expect([...all].sort()).toEqual([...CATEGORIES].sort());
  const inks = CATEGORIES.map((category) => JSON.stringify(inkOf(category)));
  // Only what nobody knows has the grey of 'Everything else'.
  expect(new Set(inks).size).toBe(CATEGORIES.length);
});

it('has four steps at most in a family, as the styles have, and leaves red to what is urgent', () => {
  expect(Math.max(...FAMILIES.map(([, categories]) => categories.length))).toBeLessThanOrEqual(4);
  expect(FAMILIES.map(([hue]) => hue)).not.toContain('red');
});

it('is grey for what has no category', () => {
  expect(inkOf(undefined)).toEqual({ 'data-hue': 'gray', 'data-step': 0 });
});
