// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { hasRoom, roomsFor, wordsIn, type Named } from './boxNames';
import { GAP, type Box } from './boxes';

const box = (w: number, h: number): Box => ({ x: 0, y: 0, w: w + GAP, h: h + GAP });
const one = (label: string, amount: number): Named => ({ label, amount });

it('breaks a name of several words where one line has no room', () => {
  const rooms = roomsFor(one('Everything else', 60900));
  const narrowest = Math.min(...rooms.map(({ w }) => w));
  const widest = Math.max(...rooms.map(({ w }) => w));
  expect(hasRoom(rooms, box(widest, 40))).toBe(true);
  expect(hasRoom(rooms, box(widest - 1, 40))).toBe(false);
  // Two lines of the name and one of the amount.
  expect(hasRoom(rooms, box(narrowest, 52))).toBe(true);
  expect(hasRoom(rooms, box(narrowest - 1, 200))).toBe(false);
  // One word cannot be broken.
  expect(new Set(roomsFor(one('Restaurants', 100)).map(({ w }) => w)).size).toBe(1);
});

it('gives a box with less money never larger letters than one with more', () => {
  const all = [one('Groceries', 90000), one('Restaurants', 65400), one('Transport', 60500), one('Health', 36200), one('Everything else', 70000)];
  // Restaurants has little room. Transport has enough for large letters, and must not have them.
  expect(wordsIn(all, [box(200, 200), box(85, 60), box(200, 60), box(20, 60), box(200, 60)])).toEqual(['both', 'small', 'small', 'none', 'both']);
  // The last one has more money than Restaurants, so small letters there count for both.
  expect(wordsIn(all, [box(200, 200), box(200, 60), box(200, 60), box(200, 60), box(95, 60)])).toEqual(['both', 'small', 'small', 'small', 'small']);
});

it('leaves the amount out where only the name has room', () => {
  expect(wordsIn([one('Groceries', 100), one('Health', 50)], [box(200, 200), box(200, 25)])).toEqual(['both', 'name']);
  expect(wordsIn([one('Groceries', 100), one('Health', 50)], [box(200, 200), box(200, 15)])).toEqual(['both', 'none']);
});
