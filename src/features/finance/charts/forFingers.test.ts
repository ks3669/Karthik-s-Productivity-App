import { expect, it } from 'vitest';
import { boxBeside, boxesOf, type Box } from './boxes';
import { GAP, areForFingers, boxesForFingers, isForFinger, manyForFingers } from './forFingers';

const sum = (all: readonly number[]) => all.reduce((one, two) => one + two, 0);
/** What a phone draws: the biggest on their own, and the others in one. */
function drawn(amounts: readonly number[], width: number, height: number) {
  const many = manyForFingers(amounts, width, height);
  const all = many === null ? [...amounts] : [...amounts.slice(0, many), sum(amounts.slice(many))];
  return { many, all, boxes: boxesForFingers(all, width, height) };
}
const overlap = (one: Box, two: Box) =>
  Math.min(one.x + one.w, two.x + two.w) - Math.max(one.x, two.x) > 0.01 && Math.min(one.y + one.h, two.y + two.h) - Math.max(one.y, two.y) > 0.01;
/** The same amounts every time, so that a red test can be found again. */
function* amountsToTry(rounds: number): Generator<[number[], number, number]> {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < rounds; round += 1) {
    const width = 230 + Math.floor(next() * 320);
    yield [Array.from({ length: 2 + Math.floor(next() * 7) }, () => Math.ceil(next() ** 4 * 500_000)).sort((a, b) => b - a), width + GAP, Math.min(260, width) + GAP];
  }
}

it('draws the same as a computer where a finger can hit every box and names have room', () => {
  expect(manyForFingers([40, 35, 25], 333, 263)).toBeNull();
  expect(boxesForFingers([40, 35, 25], 333, 263)).toEqual(boxesOf([40, 35, 25], 333, 263));
  expect(manyForFingers([], 333, 263)).toBeNull();
  expect(manyForFingers([1], 333, 263)).toBeNull();
});

it('finds another order of rows before it puts anything together', () => {
  // Side by side the last one would be 36 pixels high.
  const amounts = [900, 600, 100];
  expect(boxesOf(amounts, 333, 263).every(isForFinger)).toBe(false);
  expect(manyForFingers(amounts, 333, 263)).toBeNull();
  expect(boxesForFingers(amounts, 333, 263).every(isForFinger)).toBe(true);
});

it('makes boxes wide enough for their names where it can', () => {
  // Three months of a real kind: on a computer the last six are 50 to 70 pixels wide in this room.
  const amounts = [435000, 409545, 94900, 72219, 71733, 70508, 57044, 95784];
  const narrow = (boxes: Box[]) => boxes.filter(({ w }) => w < 74).length;
  expect(narrow(boxesOf(amounts, 315, 263))).toBeGreaterThan(4);
  expect(narrow(boxesForFingers(amounts, 315, 263))).toBe(0);
});

it('a tiny rest never takes a big one with it', () => {
  expect(drawn([900, 600, 90, 9, 1], 333, 263).all).toEqual([900, 600, 90, 10]);
  expect(drawn([1_234_567, 45], 333, 263).all).toEqual([1_234_567, 45]);
});

it('a finger can hit every box, whatever the amounts are, and each box is as big as its amount', () => {
  for (const [amounts, width, height] of amountsToTry(1500)) {
    const { all, boxes } = drawn(amounts, width, height);
    expect(sum(all)).toBe(sum(amounts));
    expect(areForFingers(boxes)).toBe(true);
    boxes.forEach(({ x, y, w, h }, at) => {
      expect(w * h).toBeCloseTo((all[at]! / sum(all)) * width * height, 2);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(-0.001);
      expect(x + w).toBeLessThanOrEqual(width + 0.001);
      expect(y + h).toBeLessThanOrEqual(height + 0.001);
    });
    expect(boxes.some((one, at) => boxes.slice(at + 1).some((two) => overlap(one, two)))).toBe(false);
  }
});

it('the arrow keys come to every box', () => {
  for (const [amounts, width, height] of amountsToTry(300)) {
    const { boxes } = drawn(amounts, width, height);
    const seen = new Set([0]);
    for (const at of seen) for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) seen.add(boxBeside(boxes, at, key));
    expect(seen.size).toBe(boxes.length);
  }
});
