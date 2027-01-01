import { describe, expect, it } from 'vitest';
import type { Flow, FlowEnd } from '../../../domain/finance/types';
import { flowPlaces, type EndPlace } from './flowPlaces';

/** A month with one source and so many kinds of spending. What is over is left. */
function flowWith(amounts: readonly number[], total: number): Flow {
  const uses = amounts.map((amount, index): FlowEnd => ({ label: `Kind ${index + 1}`, amount, kind: 'use' }));
  const left = total - amounts.reduce((sum, amount) => sum + amount, 0);
  return { total, sources: [{ label: 'Pay', amount: total, kind: 'source' }], uses: left > 0 ? [...uses, { label: 'Left', amount: left, kind: 'left' }] : uses };
}
const flows = {
  'before the model has read anything': flowWith([300_000], 500_000),
  'with every category': flowWith([150_000, 40_000, 30_000, 20_000, 9_000, 4_000, 900, 100], 500_000),
  'with one that is nearly everything': flowWith([490_000, 2_000, 2_000, 1_000, 1_000, 1_000, 1_000, 1_000], 500_000),
  'with nine ends of the same size': flowWith([50_000, 50_000, 50_000, 50_000, 50_000, 50_000, 50_000, 50_000], 450_000)
};

describe.each([24, 40])('with %i points for each name', (low) => {
  it('is always equally high, so nothing below it moves when the model answers', () => {
    expect(new Set(Object.values(flows).map((flow) => flowPlaces(flow, low).height)).size).toBe(1);
  });

  it.each(Object.entries(flows))('has room for everything %s', (_, flow) => {
    const { height, middle, sources, uses } = flowPlaces(flow, low);
    const fits = (side: EndPlace[]) => side.forEach(({ top, room, from, to }, index) => {
      expect(room).toBeGreaterThanOrEqual(low);
      expect(top).toBeGreaterThanOrEqual(index ? side[index - 1]!.top + side[index - 1]!.room - 0.01 : 0);
      expect(from).toBeGreaterThanOrEqual(top);
      expect(to).toBeLessThanOrEqual(top + room);
      expect(top + room).toBeLessThanOrEqual(height + 0.01);
    });
    fits(sources);
    fits(uses);
    // Both sides fill the bar in the middle from its top to its end.
    for (const side of [sources, uses]) {
      expect(side[0]!.midFrom).toBeCloseTo(middle.from);
      expect(side.at(-1)!.midTo).toBeCloseTo(middle.to);
    }
  });
});
