// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stretchOf } from '../../../domain/finance/find';
import type { StretchSum } from '../../../domain/finance/types';
import type { Only } from '../shown';
import { ThisMonthSum, sentence } from './ThisMonthSum';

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

describe('with only credit cards', () => {
  const card: StretchSum = { in: 0, out: 151_700, left: -151_700, before: { in: 0, out: 100_692, left: -100_692 } };
  const led: Only[] = [];
  const drawCard = (more: Partial<Parameters<typeof ThisMonthSum>[0]> = {}) => act(async () => root.render(
    <ThisMonthSum sum={card} stretch={stretchOf('2026-12', 'month')} begin={undefined} today="2027-01-02" onLead={(only) => led.push(only)} look="card" paid={103_491} {...more} />
  ));
  const said = () => (document.querySelector('.finance-sum')?.textContent ?? '').replace(/\s+/g, ' ').trim();

  it('says what was spent and what was paid, and never that more went out than came in', async () => {
    await drawCard({ leftOut: '$59.00 came back from shops and is taken off.' });
    expect(said()).toBe('Spent $1,517.00Paid to the card $1,034.91$510.08 more went out than in November. $59.00 came back from shops and is taken off.');
    expect(document.querySelectorAll('.finance-sum button')).toHaveLength(1);
    await act(async () => document.querySelector<HTMLElement>('.finance-sum button')!.click());
    expect(led).toEqual([{ by: 'out' }]);
  });

  it('says how to see what was earned, but only when there is no bank account at all', async () => {
    await drawCard();
    expect(said()).not.toContain('Only your credit card');
    await drawCard({ isMissingBank: true });
    expect(said()).toContain('Only your credit card is here, so you see what you spent. To see what you earned, import a statement from your bank account.');
    await drawCard({ isMissingBank: true, cards: 2 });
    expect(said()).toContain('Paid to the cards');
    expect(said()).toContain('Only your credit cards are here');
  });

  it('says nothing about money that came in while the month still goes on', () => {
    expect(sentence(card, stretchOf('2026-12', 'month'), '2026-12-20', true)).toBe('');
    expect(sentence(card, stretchOf('2026-12', 'month'), '2026-12-20')).toBe('Nothing came in.');
  });
});

it('says what the numbers of a bank account leave out, behind its sentence', async () => {
  await act(async () => root.render(
    <ThisMonthSum sum={december} stretch={stretchOf('2026-12', 'month')} begin={undefined} today="2027-01-02" onLead={() => {}} leftOut="Not counted: $300.00 to your other account." />
  ));
  expect(document.querySelector('.finance-quiet')?.textContent).toBe('Of every $100 that came in, $75 went out. Not counted: $300.00 to your other account.');
});
