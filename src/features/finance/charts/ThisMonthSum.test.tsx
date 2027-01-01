// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stretchOf } from '../../../domain/finance/find';
import type { StretchSum } from '../../../domain/finance/types';
import { ThisMonthSum } from './ThisMonthSum';

let root: Root;
/** How wide the page is here, and how wide the three numbers are with their cents, in the letters of this device. */
let size: { room: number; needed: number };
/** What the browser calls when something has got another size. */
let resized: Array<() => void>;

const december: StretchSum = { in: 433_872, out: 323_537, left: 110_335 };
const draw = (sum = december) =>
  act(async () => root.render(<ThisMonthSum sum={sum} stretch={stretchOf('2026-12', 'month')} begin={undefined} today="2027-01-02" onLead={() => {}} />));
const become = (next: Partial<typeof size>) => act(async () => {
  Object.assign(size, next);
  resized.forEach((tell) => tell());
});
const numbers = () => [...document.querySelectorAll('.finance-sum .finance-number')].map((one) => one.textContent);
const WITH = ['$4,338.72', '$3,235.37', '$1,103.35'];
const WITHOUT = ['$4,339', '$3,235', '$1,103'];

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  size = { room: 342, needed: 301 };
  resized = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly tell: () => void) { resized.push(tell); }
    observe() {}
    disconnect() { resized = resized.filter((one) => one !== this.tell); }
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.room);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, this.parentElement?.matches('.finance-sum-room') ? size.needed : size.room, 20);
  });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the cents as long as they have room in the letters of this device, to the last pixel', async () => {
  size = { room: 302, needed: 302 };
  await draw();
  expect(numbers()).toEqual(WITH);
});

it('leaves the cents out of all three as soon as one pixel is missing', async () => {
  size = { room: 342, needed: 343 };
  await draw();
  expect(numbers()).toEqual(WITHOUT);
});

it('asks again when other letters arrive or the phone is turned, and does not go back and forth', async () => {
  await draw();
  expect(numbers()).toEqual(WITH);
  await become({ needed: 349 });
  expect(numbers()).toEqual(WITHOUT);
  // what is shown now is shorter, and that changes nothing
  await become({});
  expect(numbers()).toEqual(WITHOUT);
  await become({ room: 760 });
  expect(numbers()).toEqual(WITH);
});

it('asks again for other numbers', async () => {
  await draw();
  size.needed = 420;
  await draw({ in: 110_433_872, out: 10_145_011, left: 100_288_861 });
  expect(numbers()).toEqual(['$1,104,339', '$101,450', '$1,002,889']);
  size.needed = 301;
  await draw();
  expect(numbers()).toEqual(WITH);
});

it('measures the three numbers with their cents, and nobody finds or hears them twice', async () => {
  size.needed = 420;
  await draw();
  const unseen = document.querySelector('.finance-sum [aria-hidden="true"]')!;
  expect([...unseen.querySelectorAll('[data-words]')].map((one) => one.getAttribute('data-words'))).toEqual(WITH);
  expect(unseen.textContent).toBe('');
});
