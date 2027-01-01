import { describe, expect, it } from 'vitest';
import type { Flow, FlowEnd } from '../../../domain/finance/types';
import { aroundWords, flowPlaces, type EndPlace } from './flowPlaces';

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

it('a few ends fill the drawing as well as many do', () => {
  const { height, uses } = flowPlaces(flows['before the model has read anything'], 40);
  expect(uses[0]!.from).toBeLessThan(10);
  expect(uses.at(-1)!.to).toBeGreaterThan(height - 10);
});

it('the gap has room for three lines on a phone, however small it is', () => {
  const sources: FlowEnd[] = [{ label: 'Pay', amount: 499_000, kind: 'source' }, { label: 'More than came in', amount: 1_000, kind: 'from before' }];
  const roomOfGap = (low: number) => flowPlaces({ total: 500_000, sources, uses: flowWith([500_000], 500_000).uses }, low).sources[1]!.room;
  expect(roomOfGap(40)).toBe(48);
  expect(roomOfGap(24)).toBe(24);
});

it('an end whose words need more lines has room for all of them, and the drawing stays equally high', () => {
  const { height, uses } = flowPlaces(flows['with every category'], 40, ({ label }) => (label === 'Kind 6' ? 3 : 2));
  expect(height).toBe(flowPlaces(flows['with every category'], 40).height);
  expect(uses[5]!.room).toBe(48);
  expect(uses[6]!.room).toBe(40);
  expect(uses.at(-1)!.top + uses.at(-1)!.room).toBeLessThanOrEqual(height + 0.01);
});

it('nine ends with three lines each still fit, and it ends also where nothing could fit', () => {
  const { height, uses } = flowPlaces(flows['with every category'], 40, () => 3);
  expect(uses.at(-1)!.top + uses.at(-1)!.room).toBeLessThanOrEqual(height + 0.01);
  expect(flowPlaces(flows['with every category'], 40, () => 30).uses[0]!.room).toBe(480);
});

it('asks once for each name how many lines it needs, for that measures letters', () => {
  const asked: string[] = [];
  flowPlaces(flows['with every category'], 40, ({ label }) => asked.push(label) && 2);
  expect(asked.sort()).toEqual(['Kind 1', 'Kind 2', 'Kind 3', 'Kind 4', 'Kind 5', 'Kind 6', 'Kind 7', 'Kind 8', 'Left', 'Pay']);
});

describe('a band and its words', () => {
  const place = (thick: number): EndPlace => ({ end: { label: 'Gas', amount: 5, kind: 'use' }, top: 80, room: 40, from: 100 - thick / 2, to: 100 + thick / 2, midFrom: 0, midTo: thick });
  const words = { wide: 87, lines: 1 };

  it('a thin one is left out behind its words, and only there', () => {
    // 200 pixels are 100 parts: 87 for the words, 8 up to them and 5 behind them are half of it.
    expect(aroundWords(place(4), 'to', words, 200, 450)).toBe('M0 0H100V450H0ZM100 91.0H50V109.0H100Z');
    expect(aroundWords(place(4), 'from', words, 200, 450)).toBe('M0 0H100V450H0ZM0 91.0H50.0V109.0H0Z');
  });
  it('with the amount below the name the hole is two lines high', () => {
    expect(aroundWords(place(4), 'to', { ...words, lines: 2 }, 200, 450)).toContain('M100 83.0H50V117.0H100Z');
  });
  it('words wider than the band leave nothing of it there', () => {
    expect(aroundWords(place(4), 'to', words, 60, 450)).toContain('M100 91.0H0V109.0H100Z');
  });
  it('one that is as high as the letters carries them', () => {
    expect(aroundWords(place(12), 'to', words, 200, 450)).toBeUndefined();
  });
});
