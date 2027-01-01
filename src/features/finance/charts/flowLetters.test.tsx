// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { line, showChart } from './chart.test.help';
import { MoneyFlow } from './MoneyFlow';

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
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('a thin band leaves a name free also where only its usual letters fit into one line', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(350);
  const chart = showChart(MoneyFlow);
  chart.draw([line('2026-12-01', 200_000), line('2026-12-02', -200_500, { category: 'Housing' })]);
  // The name has room for 110 pixels. 'More than came in' is 102 wide in one line, and it would be 128 in strong letters, which
  // this name never has. The picture is 135 wide, and the band keeps 8 pixels before the words and 5 behind them free.
  const hole = chart.host.querySelector('.finance-flow-bands[data-side="from"] clipPath path')!.getAttribute('d')!;
  expect(Number(/ZM0 [\d.]+H([\d.]+)/.exec(hole)![1])).toBeGreaterThanOrEqual(((8 + 102 + 5) / 135) * 100);
  chart.end();
});
