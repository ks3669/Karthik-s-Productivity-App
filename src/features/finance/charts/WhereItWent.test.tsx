// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stretchOf } from '../../../domain/finance/find';
import type { Category, Transaction } from '../../../domain/finance/types';
import { ALL, pick, type Only } from '../shown';
import { WhereItWent } from './WhereItWent';

let root: Root;
let led: Array<Only | null>;
/** How much room the card has. */
let wide: { mockReturnValue: (pixels: number) => unknown; mockRestore: () => void };
/**
 * The tests press far faster than anybody could. On a quick machine the guard against a double tap took the first press
 * of a test for the second half of a press in the test before it, and swallowed it. So every test begins long after the
 * last one, and inside a test the time runs as it is.
 */
const clock = performance.now.bind(performance);
let later = 0;
let time: { mockRestore: () => void };

const paid = (id: string, company: string, category: Category | undefined, dollars: number, day = '05'): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date: `2026-12-${day}`, description: company.toUpperCase(), company, amount: -dollars * 100, ...(category ? { category } : {}) });
const rows = [
  paid('1', 'Oakridge Rent', 'Housing', 900),
  paid('2', 'Greenleaf Market', 'Groceries', 300), paid('3', 'Greenleaf Market', 'Groceries', 100), paid('4', 'Harbor Foods', 'Groceries', 200),
  paid('5', 'Old Mill Taqueria', 'Restaurants', 90), paid('6', 'Shell', 'Transport', 9), paid('7', 'Zqx', undefined, 1)
];
const stretch = stretchOf('2026-12', 'month');

const text = (part: Element | null | undefined) => (part?.textContent ?? '').replace(/\s+/g, ' ').trim();
const boxes = () => [...document.querySelectorAll<HTMLElement>('.finance-boxes button')];
const box = (name: string) => boxes().find((one) => one.getAttribute('aria-label')!.startsWith(name))!;
const chosen = () => boxes().filter((one) => one.getAttribute('aria-pressed') === 'true').map((one) => one.getAttribute('aria-label'));
const reading = () => text(document.querySelector('.finance-reading p'));
const buttons = () => [...document.querySelectorAll('.finance-reading button')].map(text);
const button = (name: string) => [...document.querySelectorAll<HTMLElement>('.finance-reading button')].find((one) => text(one) === name);
const press = (part: HTMLElement | undefined) => act(async () => part!.click());
const key = (name: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
const point = (part: HTMLElement, type: string, pointerType = 'mouse') =>
  act(async () => void part.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType })));
const slices = () => [...document.querySelectorAll<HTMLElement>('.finance-pie [role=button]')];
const slice = (name: string) => slices().find((one) => one.getAttribute('aria-label')!.startsWith(name))!;
const shape = (name: string) => [...document.querySelectorAll<HTMLElement>('.seg button')].find((one) => text(one) === name)!;
const rowsBeside = () => [...document.querySelectorAll<HTMLElement>('.finance-beside li button')];
/** A slice is no HTML, so it has no `click` of its own. */
const tap = (part: Element) => act(async () => void part.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const inkOn = (part: Element | null | undefined) => `${part?.getAttribute('data-hue')} ${part?.getAttribute('data-step')}`;
const draw = (lines: readonly Transaction[], time = stretch) =>
  act(async () => root.render(<WhereItWent rows={lines} stretch={time} today="2026-12-31" shown={ALL} onLead={(only) => led.push(only)} onDay={() => {}} />));

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  led = [];
  later += 5000;
  time = vi.spyOn(performance, 'now').mockImplementation(() => clock() + later);
  wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(702);
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  window.localStorage.clear();
  wide.mockRestore();
  time.mockRestore();
  vi.unstubAllGlobals();
});

it('has a box for every category, and begins with the biggest one', async () => {
  await draw(rows);
  expect(boxes().map((one) => one.getAttribute('aria-label'))).toEqual([
    'Housing $900.00, 56% of what went out, 1 payment',
    'Groceries $600.00, 38% of what went out, 3 payments',
    'Restaurants $90.00, 6% of what went out, 1 payment',
    'Transport $9.00, 1% of what went out, 1 payment',
    'No category $1.00, <1% of what went out, 1 payment'
  ]);
  expect(reading()).toBe('Housing $900.00 56% of what went out, 1 payment');
  // One company is all of it, so there is nothing to split.
  expect(buttons()).toEqual(['Show these lines']);
  // Only one of them is on the way of the Tab key.
  expect(boxes().map((one) => one.tabIndex)).toEqual([0, -1, -1, -1, -1]);
});

it('splits a category by company, leads to the lines of one company, and goes back', async () => {
  await draw(rows);
  await press(box('Groceries'));
  expect(buttons()).toEqual(['Split by company', 'Show these lines']);
  await press(button('Split by company'));
  expect(boxes().map((one) => one.getAttribute('aria-label'))).toEqual([
    'Greenleaf Market $400.00, 67% of Groceries, 2 payments', 'Harbor Foods $200.00, 33% of Groceries, 1 payment'
  ]);
  // The pressed button is gone, and the keyboard goes on with the first company.
  expect(document.activeElement).toBe(boxes()[0]);
  expect(buttons()).toEqual(['Back to categories', 'Show these lines']);
  await press(button('Show these lines'));
  const only = led[0]!;
  expect(pick(rows, stretch, { ...ALL, only }).map(({ id }) => id)).toEqual(['2', '3']);
  await press(button('Back to categories'));
  expect(chosen()).toEqual(['Groceries $600.00, 38% of what went out, 3 payments']);
});

it('has the button that is always there at the edge, so it never moves: last on a computer, first on a phone', async () => {
  const both = async () => {
    await press(box('Housing'));
    const one = buttons();
    await press(box('Groceries'));
    return [one, buttons()];
  };
  await draw(rows);
  expect(await both()).toEqual([['Show these lines'], ['Split by company', 'Show these lines']]);
  await act(async () => root.render(null));
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  await draw(rows);
  expect(await both()).toEqual([['Show these lines'], ['Show these lines', 'Split by company']]);
});

it('goes into the chosen box with a second press, and leaves a company alone', async () => {
  await draw(rows);
  await press(box('Groceries'));
  await press(box('Groceries'));
  expect(boxes()).toHaveLength(2);
  await press(box('Greenleaf'));
  expect(boxes()).toHaveLength(2);
});

it('answers the keys: arrows choose, Enter shows the lines, Escape goes back', async () => {
  await draw(rows);
  await act(async () => boxes()[0]!.focus());
  await key('ArrowRight');
  expect(reading()).toContain('Groceries');
  expect(document.activeElement).toBe(box('Groceries'));
  await key('Enter');
  expect(led).toEqual([{ by: 'bar', name: 'Groceries', categories: ['Groceries'] }]);
  await press(box('Groceries'));
  expect(boxes()).toHaveLength(2);
  await key('Escape');
  expect(boxes()).toHaveLength(5);
  expect(document.activeElement).toBe(box('Groceries'));
  // Nothing to go back from. The key is for somebody else, a window for example.
  const outside = vi.fn();
  document.addEventListener('keydown', outside);
  await key('Escape');
  document.removeEventListener('keydown', outside);
  expect(outside).toHaveBeenCalledOnce();
});

it('shows with the mouse what a box is, and keeps what was chosen', async () => {
  await draw(rows);
  await point(box('Restaurants'), 'pointermove');
  expect(reading()).toContain('Restaurants $90.00');
  expect(chosen()[0]).toContain('Housing');
  await point(box('Restaurants'), 'pointerout');
  expect(reading()).toContain('Housing $900.00');
  // A finger does not look first. It presses.
  await point(box('Restaurants'), 'pointermove', 'touch');
  expect(reading()).toContain('Housing $900.00');
});

it('reads what was done last: the keys while the mouse only rests, and the mouse once it moves again', async () => {
  await draw(rows);
  const inList = () => [...document.querySelectorAll<HTMLElement>('.finance-beside button')].find((one) => text(one).startsWith('Restaurants'))!;
  for (const resting of [() => box('Restaurants'), inList]) {
    await press(box('Housing'));
    await point(resting(), 'pointermove');
    expect(reading()).toContain('Restaurants $90.00');
    await key('ArrowRight');
    expect(chosen()[0]).toContain('Groceries $600.00');
    expect(reading()).toContain('Groceries $600.00');
    await point(resting(), 'pointermove');
    expect(reading()).toContain('Restaurants $90.00');
    // The Tab key went down somewhere else, and only comes up in here.
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true })));
    expect(reading()).toContain('Groceries $600.00');
  }
});

it('takes no notice of a box or a row that comes up under a resting mouse', async () => {
  await draw(rows);
  await point(box('Restaurants'), 'pointerover');
  await point(document.querySelector<HTMLElement>('.finance-beside li:last-child button')!, 'pointerover');
  expect(reading()).toContain('Housing $900.00');
});

it('follows the lines at once, and keeps the choice while it is still there', async () => {
  await draw(rows);
  await press(box('Restaurants'));
  await draw([...rows, paid('8', 'Old Mill Taqueria', 'Restaurants', 10)]);
  expect(reading()).toContain('Restaurants $100.00');
  await draw(rows.filter(({ category }) => category !== 'Restaurants'));
  expect(reading()).toContain('Housing $900.00');
});

it('says so in one line when nothing went out', async () => {
  await draw(rows, stretchOf('2026-11', '3m'));
  expect(text(document.body)).toBe('Nothing went out from Sep to Nov 2026.');
  expect(boxes()).toHaveLength(0);
});

it('puts what is too small for a finger together on a phone, names it below, and leads to its lines', async () => {
  wide.mockReturnValue(330);
  await draw(rows);
  expect(document.querySelector('.finance-beside')).toBeNull();
  expect(boxes().map((one) => one.getAttribute('aria-label')!.split(',')[0])).toEqual(['Housing $900.00', 'Groceries $600.00', 'Restaurants $90.00', 'Everything else $10.00']);
  expect(text(document.querySelector('.finance-unnamed'))).toMatch(/Everything else \$10\. In Everything else: Transport \$9, No category \$1\.$/);
  // A computer has a list beside the drawing, so there each keeps a box of its own, as the other tests see.
  await press(box('Everything else'));
  await press(button('Show these lines'));
  expect(pick(rows, stretch, { ...ALL, only: led[0]! }).map(({ id }) => id).sort()).toEqual(['6', '7']);
});

it('does the same with the companies inside a category', async () => {
  wide.mockReturnValue(330);
  const many = [['a', 'Alder', 500], ['b', 'Birch', 300], ['c', 'Cedar', 4], ['d', 'Dogwood', 3], ['e', 'Elm', 2]] as const;
  await draw(many.map(([id, company, dollars]) => paid(id, company, 'Groceries', dollars)));
  await press(box('Groceries'));
  expect(boxes().map((one) => one.getAttribute('aria-label'))).toEqual([
    'Alder $500.00, 62% of Groceries, 1 payment', 'Birch $300.00, 37% of Groceries, 1 payment', 'Everything else $9.00, 1% of Groceries, 3 payments'
  ]);
  await press(box('Everything else'));
  await press(button('Show these lines'));
  expect(pick(many.map(([id, company, dollars]) => paid(id, company, 'Groceries', dollars)), stretch, { ...ALL, only: led[0]! }).map(({ id }) => id).sort()).toEqual(['c', 'd', 'e']);
});

it('counts a shop that gave everything back in the last box, because its lines are behind that box too', async () => {
  wide.mockReturnValue(330);
  const back = { ...paid('g', 'Fir', 'Groceries', 50, '09'), amount: 5000 };
  const lines = [paid('a', 'Alder', 'Groceries', 500), paid('b', 'Birch', 'Groceries', 300), paid('c', 'Cedar', 'Groceries', 4), paid('d', 'Dogwood', 'Groceries', 3), paid('f', 'Fir', 'Groceries', 50), back];
  await draw(lines);
  await press(box('Groceries'));
  await press(box('Everything else'));
  expect(chosen()).toEqual(['Everything else $7.00, 1% of Groceries, 3 payments']);
  await press(button('Show these lines'));
  expect(pick(lines, stretch, { ...ALL, only: led[0]! }).map(({ id }) => id).sort()).toEqual(['c', 'd', 'f', 'g']);
});

it('says the same words at every width, and to somebody who listens', async () => {
  for (const pixels of [258, 312, 702, 1000]) {
    wide.mockReturnValue(pixels);
    await draw(rows);
    expect(reading()).toBe('Housing $900.00 56% of what went out, 1 payment');
    expect(chosen()).toEqual(['Housing $900.00, 56% of what went out, 1 payment']);
    await act(async () => root.render(null));
  }
});

it('leaves the payments out for all companies where the name of the category takes the room', async () => {
  wide.mockReturnValue(258);
  await draw([paid('1', 'Alder', 'Personal Care & Fitness', 500), paid('2', 'Birch', 'Personal Care & Fitness', 300)]);
  await press(box('Personal'));
  expect(reading()).toBe('Alder $500.00 63% of Personal Care & Fitness');
  // Somebody who listens hears them.
  expect(chosen()).toEqual(['Alder $500.00, 63% of Personal Care & Fitness, 1 payment']);
});

it('keeps a tiny payment beside a huge one inside the drawing, as a thin line', async () => {
  for (const pixels of [258, 328, 702]) {
    wide.mockReturnValue(pixels);
    await draw([paid('1', 'Marina Yachts', 'Shopping', 1_234_567), paid('2', 'Shell', 'Transport', 45)]);
    const [width, height] = ['width', 'height'].map((side) => parseFloat(document.querySelector<HTMLElement>('.finance-boxes')!.style.getPropertyValue(side))) as [number, number];
    const { left, top, width: wideness, height: tallness } = box('Transport').style;
    expect(Math.min(parseFloat(wideness), parseFloat(tallness))).toBe(2);
    expect(parseFloat(left) + parseFloat(wideness)).toBeLessThanOrEqual(width + 5);
    expect(parseFloat(top) + parseFloat(tallness)).toBeLessThanOrEqual(height + 5);
    await act(async () => root.render(null));
  }
});

it('has every box in the colour of its category, and all companies inside one in the colour of that one', async () => {
  await draw(rows);
  expect(boxes().map(inkOn)).toEqual(['green 0', 'orange 0', 'orange 2', 'teal 0', 'gray 0']);
  // The list beside them has the same colours in its dots.
  expect(rowsBeside().map((one) => inkOn(one.querySelector('.dot')))).toEqual(boxes().map(inkOn));
  await press(box('Groceries'));
  await press(button('Split by company'));
  expect(boxes().map(inkOn)).toEqual(['orange 0', 'orange 0']);
  const parts = boxes().map((one) => Number.parseFloat(one.style.getPropertyValue('--of-hue')));
  expect(parts[0]).toBeGreaterThan(parts[1]!);
});

it('is a ring after one press, with the same pieces and the sum in the middle, and is one again the next time', async () => {
  await draw(rows);
  const labels = boxes().map((one) => one.getAttribute('aria-label'));
  expect([shape('Boxes'), shape('Pie')].map((one) => one.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
  await press(shape('Pie'));
  expect(boxes()).toHaveLength(0);
  expect(slices().map((one) => one.getAttribute('aria-label'))).toEqual(labels);
  expect(slices().map(inkOn)).toEqual(['green 0', 'orange 0', 'orange 2', 'teal 0', 'gray 0']);
  expect(text(document.querySelector('.finance-pie > p'))).toBe('$1,600.00 went out');
  await act(async () => root.render(null));
  await draw(rows);
  expect(slices()).toHaveLength(5);
  await press(shape('Boxes'));
  expect(boxes()).toHaveLength(5);
});

it('uses the ring as the boxes: a press chooses, another one goes into it, and the button leads to the lines', async () => {
  await draw(rows);
  await press(shape('Pie'));
  await tap(slice('Restaurants'));
  expect(reading()).toBe('Restaurants $90.00 6% of what went out, 1 payment');
  await tap(slice('Groceries'));
  await tap(slice('Groceries'));
  expect(slices().map((one) => one.getAttribute('aria-label')!.split(' $')[0])).toEqual(['Greenleaf Market', 'Harbor Foods']);
  expect(text(document.querySelector('.finance-pie > p'))).toBe('$600.00 Groceries');
  await press(button('Show these lines'));
  expect(led.at(-1)).toMatchObject({ by: 'inside', name: 'Greenleaf Market, Groceries' });
  expect(pick(rows, stretch, { ...ALL, only: led.at(-1)! }).map(({ id }) => id)).toEqual(['2', '3']);
});

it('goes round the ring with the keys, says each slice, and the space bar presses it', async () => {
  await draw(rows);
  await press(shape('Pie'));
  expect(slices().map((one) => one.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1']);
  await act(async () => slice('Housing').focus());
  await key('ArrowLeft');
  expect(document.activeElement).toBe(slice('No category'));
  await key('ArrowRight');
  await key('ArrowRight');
  expect(document.activeElement).toBe(slice('Groceries'));
  expect(slices().filter((one) => one.getAttribute('aria-pressed') === 'true')).toEqual([slice('Groceries')]);
  await key('Enter');
  expect(pick(rows, stretch, { ...ALL, only: led.at(-1)! })).toHaveLength(3);
  await key(' ');
  expect(document.activeElement).toBe(slice('Greenleaf Market'));
  await key('Escape');
  expect(document.activeElement).toBe(slice('Groceries'));
});

it('chooses a slice with its row in the list, so a thin one needs no steady finger, also on a phone', async () => {
  wide.mockReturnValue(340);
  await draw(rows);
  await press(shape('Pie'));
  // On a phone the boxes say all of it, but a slice has no room for a name.
  expect(rowsBeside().map((one) => text(one))).toEqual(['Housing$900.0056%', 'Groceries$600.0038%', 'Restaurants$90.006%', 'Everything else$10.001%']);
  await press(rowsBeside()[3]);
  expect(slice('Everything else').getAttribute('aria-pressed')).toBe('true');
  await press(button('Show these lines'));
  expect(pick(rows, stretch, { ...ALL, only: led.at(-1)! }).map(({ id }) => id).sort()).toEqual(['6', '7']);
  expect(text(document.querySelector('.finance-unnamed'))).toContain('In Everything else: Transport $9, No category $1');
});
