import { expect, it } from 'vitest';
import { RING, shapeOf, sliceBeside, slicesOf } from './ringPlaces';

const sizes = (amounts: readonly number[]) => slicesOf(amounts).map(({ from, to }) => to - from);

it('makes every slice as big as its amount, one after the other, all around', () => {
  const slices = slicesOf([50, 30, 20]);
  expect(slices.map(({ from }) => from)).toEqual([0, 0.5, 0.8]);
  expect(slices.at(-1)!.to).toBeCloseTo(1, 10);
  slices.slice(1).forEach(({ from }, at) => expect(from).toBe(slices[at]!.to));
});

it('keeps a tiny amount beside a huge one to be seen, and the ring still closes', () => {
  const [huge, middle, tiny, other] = sizes([1_000_000, 500_000, 1, 2]);
  expect(tiny).toBeCloseTo(0.006, 10);
  expect(other).toBeCloseTo(0.006, 10);
  expect(huge! + middle! + tiny! + other!).toBeCloseTo(1, 10);
  // Those that are big enough keep their size beside each other.
  expect(huge! / middle!).toBeCloseTo(2, 10);
});

it('draws nothing when there is nothing', () => {
  expect(slicesOf([])).toEqual([]);
  expect(slicesOf([0, 0])).toEqual([]);
});

it('draws one amount as the whole ring, with its hole', () => {
  const [only] = slicesOf([5]);
  expect(only).toEqual({ from: 0, to: 1 });
  expect(shapeOf(only!)).toBe(
    'M125 3A122 122 0 0 1 125 247A122 122 0 0 1 125 3Z' +
    'M125 47A78 78 0 0 1 125 203A78 78 0 0 1 125 47Z'
  );
});

it('begins at the top, goes with the clock, and takes the long way for more than half', () => {
  expect(shapeOf({ from: 0, to: 0.25 })).toBe('M125 3A122 122 0 0 1 247 125L203 125A78 78 0 0 0 125 47Z');
  expect(shapeOf({ from: 0, to: 0.75 })).toBe('M125 3A122 122 0 1 1 3 125L47 125A78 78 0 1 0 125 47Z');
  expect(RING.outer * 2).toBeLessThan(RING.size);
});

it('goes round with the keys, and after the last slice comes the first one', () => {
  const from = (at: number) => ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End', 'a'].map((key) => sliceBeside(4, at, key));
  expect(from(0)).toEqual([1, 1, 3, 3, 0, 3, 0]);
  expect(from(3)).toEqual([0, 0, 2, 2, 0, 3, 3]);
  expect(sliceBeside(1, 0, 'ArrowRight')).toBe(0);
});
