// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { line, showChart } from '../chart.test.help';
import { MoneyFlow } from '../MoneyFlow';
import { textWidth } from './textWidth';

/** A browser that can measure. Its strong letters are a quarter wider than the usual ones. */
const pen = {
  font: '',
  measureText(words: string) {
    const [weight, size] = this.font.split(' ').map(parseFloat) as [number, number];
    return { width: words.length * size * (weight === 600 ? 0.6 : 0.48) };
  }
};

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('CanvasRenderingContext2D', class {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('measures letters in the weight that they are drawn in', () => {
  expect(textWidth('Groceries', 'ui')).toBeCloseTo(9 * 13.5 * 0.48);
  expect(textWidth('Groceries', 'ui', 600)).toBeCloseTo(9 * 13.5 * 0.6);
});

it('gives a name of the money flow room for the strong letters that it has once it is pressed', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get');
  const chart = showChart(MoneyFlow);
  const stacked = (width: number) => {
    room.mockReturnValue(width);
    chart.draw([line('2026-12-01', 200_000), line('2026-12-02', -120_000, { category: 'Personal Care & Fitness' }), line('2026-12-03', -60_000)]);
    const all = [...chart.host.querySelectorAll<HTMLElement>('[aria-label="Went to"] .finance-flow-end')].map((one) => one.dataset.stacked);
    chart.draw([]);
    return all;
  };
  // 'Personal Care & Fitness $1,200' needs 180 points in usual letters, and 215 with a strong name. Here it has 193, and then 223.
  expect(stacked(380)).toEqual(['true', 'true', 'true']);
  expect(stacked(430)).toEqual(['false', 'false', 'false']);
  chart.end();
});
