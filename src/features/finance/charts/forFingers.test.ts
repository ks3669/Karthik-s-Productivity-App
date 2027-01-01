// @vitest-environment jsdom
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { hasRoom, roomsFor, type Named } from './boxNames';
import { boxBeside, boxesOf, type Box } from './boxes';
import { areForFingers, boxesForFingers, isForFinger, manyForFingers } from './forFingers';

// The size of the letters is asked for 90,000 times here. The browser of the tests needs half a minute for that on a busy
// machine, and only says that nobody has set one. So that answer stands here.
beforeAll(() => vi.stubGlobal('getComputedStyle', () => ({ fontSize: '', getPropertyValue: () => '' })));
afterAll(() => vi.unstubAllGlobals());

const NAMES = ['Housing', 'Groceries', 'Restaurants', 'Transport', 'Bills & Utilities', 'Shopping', 'Personal Care & Fitness', 'Health'];
const named = (amounts: readonly number[]): Named[] => amounts.map((amount, at) => ({ label: NAMES[at] ?? 'Travel', amount }));
const amountsOf = (all: readonly Named[]) => all.map(({ amount }) => amount);
const sum = (all: readonly number[]) => all.reduce((one, two) => one + two, 0);
const blank = (all: readonly Named[], boxes: readonly Box[]) => all.filter((one, at) => !hasRoom(roomsFor(one), boxes[at]!)).length;

/** What a phone draws: the biggest on their own, and the others in one. */
function drawn(amounts: readonly number[], width: number, height: number) {
  const whole = named(amounts);
  const many = manyForFingers(whole, width, height);
  const all = many === null ? whole : [...whole.slice(0, many), { label: 'Everything else', amount: sum(amounts.slice(many)) }];
  return { many, all, amounts: amountsOf(all), boxes: boxesForFingers(all, width, height) };
}
const overlap = (one: Box, two: Box) =>
  Math.min(one.x + one.w, two.x + two.w) - Math.max(one.x, two.x) > 0.01 && Math.min(one.y + one.h, two.y + two.h) - Math.max(one.y, two.y) > 0.01;
/** The same amounts every time, so that a red test can be found again. */
function* amountsToTry(rounds: number): Generator<[number[], number, number]> {
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < rounds; round += 1) {
    const width = 233 + Math.floor(next() * 320);
    yield [Array.from({ length: 2 + Math.floor(next() * 7) }, () => Math.ceil(next() ** 4 * 500_000)).sort((a, b) => b - a), width, Math.min(263, width)];
  }
}

it('draws the same as a computer where a finger can hit every box and every name has room', () => {
  const all = named([40, 35, 25]);
  expect(manyForFingers(all, 333, 263)).toBeNull();
  expect(boxesForFingers(all, 333, 263)).toEqual(boxesOf([40, 35, 25], 333, 263));
  expect(manyForFingers([], 333, 263)).toBeNull();
  expect(manyForFingers(named([1]), 333, 263)).toBeNull();
});

it('finds another order of rows before it puts anything together', () => {
  // Side by side the last one would be 36 pixels high.
  const amounts = [90000, 60000, 10000];
  expect(boxesOf(amounts, 333, 263).every(isForFinger)).toBe(false);
  expect(manyForFingers(named(amounts), 333, 263)).toBeNull();
  expect(boxesForFingers(named(amounts), 333, 263).every(isForFinger)).toBe(true);
});

it('finds an order in which the names have room', () => {
  // Three months of a real kind. On a computer the last ones are 50 to 70 pixels wide in this room.
  const all = named([435000, 409545, 94900, 72219, 71733, 70508, 57044, 95784]);
  expect(blank(all, boxesOf(amountsOf(all), 315, 263))).toBeGreaterThan(3);
  expect(blank(all, boxesForFingers(all, 315, 263))).toBeLessThan(2);
});

it('a tiny rest never takes a big one with it', () => {
  expect(drawn([90000, 60000, 9000, 900, 100], 333, 263).amounts).toEqual([90000, 60000, 9000, 1000]);
  expect(drawn([123456700, 4500], 333, 263).amounts).toEqual([123456700, 4500]);
});

it('whatever the amounts are: a finger can hit every box, at most two have no name, and each is as big as its amount', () => {
  for (const [given, width, height] of amountsToTry(700)) {
    const { all, amounts, boxes } = drawn(given, width, height);
    expect(sum(amounts)).toBe(sum(given));
    expect(areForFingers(boxes)).toBe(true);
    expect(blank(all, boxes)).toBeLessThanOrEqual(2);
    boxes.forEach(({ x, y, w, h }, at) => {
      expect(w * h).toBeCloseTo((amounts[at]! / sum(amounts)) * width * height, 2);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(-0.001);
      expect(x + w).toBeLessThanOrEqual(width + 0.001);
      expect(y + h).toBeLessThanOrEqual(height + 0.001);
    });
    expect(boxes.some((one, at) => boxes.slice(at + 1).some((two) => overlap(one, two)))).toBe(false);
  }
});

it('the arrow keys come to every box', () => {
  for (const [given, width, height] of amountsToTry(200)) {
    const { boxes } = drawn(given, width, height);
    const seen = new Set([0]);
    for (const at of seen) for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) seen.add(boxBeside(boxes, at, key));
    expect(seen.size).toBe(boxes.length);
  }
});
