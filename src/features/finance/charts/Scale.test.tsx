import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { levelsOf, roundTop, Scale } from './Scale';

beforeEach(() => void vi.stubGlobal('React', React));
afterEach(() => void vi.unstubAllGlobals());
const names = (top: number, low?: number) => [...renderToStaticMarkup(<Scale top={top} low={low} />).matchAll(/%">([^<]*)</g)].map(([, words]) => words);

it('ends at a round amount, and has two to five round levels below it', () => {
  expect([1, 9_999, 214_836, 1_000_001, 123_456_789].map(roundTop)).toEqual([1, 10_000, 250_000, 1_500_000, 150_000_000]);
  expect(roundTop(0)).toBe(10_000);
  for (let most = 100; most < 1e10; most = Math.round(most * 1.37)) {
    const levels = levelsOf(roundTop(most)).filter(Boolean);
    expect(levels.length, `${most}`).toBeGreaterThanOrEqual(2);
    expect(levels.length, `${most}`).toBeLessThanOrEqual(5);
  }
});

it('names the line at zero only where amounts go below it', () => {
  expect(names(200_000)).toEqual(['', '$1k', '$2k']);
  expect(names(100_000, -100_000)).toEqual(['-$1k', '$0', '$1k']);
  expect(names(0, -100_000)).toEqual(['-$1k', '-$500', '$0']);
});
