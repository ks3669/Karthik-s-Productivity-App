import { expect, it } from 'vitest';
import { boxBeside, boxesOf } from './boxes';

const amounts = [195592, 178500, 120000, 87900, 61000, 30500, 9900, 400];

it('makes every box as big as its amount, and fills the whole drawing without a gap', () => {
  const boxes = boxesOf(amounts, 400, 250);
  const total = amounts.reduce((sum, one) => sum + one, 0);
  boxes.forEach(({ w, h }, at) => expect(w * h).toBeCloseTo((amounts[at]! / total) * 400 * 250, 3));
  for (const { x, y, w, h } of boxes) {
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(x + w).toBeLessThanOrEqual(400.001);
    expect(y + h).toBeLessThanOrEqual(250.001);
  }
  const overlap = boxes.some((one, at) => boxes.slice(at + 1).some((two) =>
    Math.min(one.x + one.w, two.x + two.w) - Math.max(one.x, two.x) > 0.01 && Math.min(one.y + one.h, two.y + two.h) - Math.max(one.y, two.y) > 0.01));
  expect(overlap).toBe(false);
});

it('draws one amount as the whole drawing, and nothing when there is nothing', () => {
  expect(boxesOf([5], 300, 200)).toEqual([{ x: 0, y: 0, w: 300, h: 200 }]);
  expect(boxesOf([], 300, 200)).toEqual([]);
  expect(boxesOf([0, 0], 300, 200)).toEqual([]);
});

it('goes with an arrow key to the box on that side, comes to every box, and stays at the edge', () => {
  const boxes = boxesOf(amounts, 400, 250);
  expect(boxBeside(boxes, 0, 'ArrowLeft')).toBe(0);
  expect(boxBeside(boxes, 0, 'ArrowUp')).toBe(0);
  expect(boxBeside(boxes, 0, 'a')).toBe(0);
  const seen = new Set([0]);
  const open = [0];
  while (open.length) {
    const at = open.pop()!;
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const next = boxBeside(boxes, at, key);
      if (!seen.has(next)) { seen.add(next); open.push(next); }
    }
  }
  expect(seen.size).toBe(amounts.length);
});
