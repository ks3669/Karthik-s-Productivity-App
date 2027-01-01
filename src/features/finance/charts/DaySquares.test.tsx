// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Day, DaySquare, Period } from '../../../domain/finance/types';
import { ALL, type Only } from '../shown';
import type { ChartProps } from './card/types';
import { farOf, squarePlaces } from './squarePlaces';

const TODAY = '2027-01-02';
/** What went out on some days. All others are there with nothing. */
let spent: Record<Day, [out: number, count: number, level: DaySquare['level']]>;
/** The day of the first line. The numbers have no day before it. */
let begins: Day;
vi.mock('../../../domain/finance/find', async (original) => ({
  ...(await original<object>()),
  daysOf: (_rows: unknown, { from, to }: { from: Day; to: Day }, today: Day): DaySquare[] => squarePlaces(begins > from ? begins : from, to > today ? today : to).map(({ day }) => {
    const [out, count, level] = spent[day] ?? [0, 0, 0];
    return { day, out, count, level };
  })
}));
const { DaySquares } = await import('./DaySquares');
const { stretchOf } = await import('../../../domain/finance/find');

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLElement;
const leads: Array<Only | null> = [];
const opened: Day[] = [];
const draw = (month: string, period: Period, more: Partial<ChartProps> = {}) => act(async () => root.render(
  <DaySquares rows={[]} stretch={stretchOf(month, period)} today={TODAY} shown={ALL} onLead={(only) => leads.push(only)} onDay={(day) => opened.push(day)} {...more} />
));
const words = (part: Element | null | undefined) => (part?.textContent ?? '').replace(/\s+/g, ' ').trim();
const reading = () => words(host.querySelector('.finance-reading'));
const square = (day: Day) => host.querySelector<HTMLButtonElement>(`[data-day="${day}"]`) as HTMLButtonElement;
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => words(one) === name);
const press = (key: string) => act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const mouse = (on: Element, type: string) => act(async () => { on.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType: 'mouse' })); });
const pressedDays = () => [...host.querySelectorAll('[data-day][aria-pressed="true"]')].map((one) => one.getAttribute('data-day'));

beforeEach(() => {
  begins = '';
  spent = {
    '2026-10-01': [154_451, 3, 4], '2026-10-27': [22_500, 1, 3], '2026-11-01': [145_000, 1, 4], '2026-12-01': [145_000, 1, 4],
    '2026-12-09': [19_137, 2, 3], '2026-12-21': [21_998, 2, 3], '2026-12-30': [4_159, 1, 1]
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  leads.length = 0;
  opened.length = 0;
});

describe('the place of every day', () => {
  it('weeks begin on Monday, and every day is there once', () => {
    const places = squarePlaces('2026-10-01', '2026-12-31');
    expect(places).toHaveLength(92);
    // October 1, 2026 is a Thursday, and December 31 is one as well.
    expect(places[0]).toEqual({ day: '2026-10-01', weekday: 3, week: 0 });
    expect(places[4]).toEqual({ day: '2026-10-05', weekday: 0, week: 1 });
    expect(places.at(-1)).toEqual({ day: '2026-12-31', weekday: 3, week: 13 });
    expect(new Set(places.map(({ weekday, week }) => `${weekday} ${week}`)).size).toBe(92);
  });

  it('a leap day and the day on which the clocks change are days like all others', () => {
    expect(squarePlaces('2028-02-01', '2028-03-31')).toHaveLength(60);
    expect(squarePlaces('2026-03-01', '2026-03-31').map(({ day }) => day.slice(8)).at(-1)).toBe('31');
  });

  it('the arrow keys follow the eye: in a sheet down is a week, side by side it is a day', () => {
    expect([farOf('ArrowDown', true), farOf('ArrowRight', true)]).toEqual([7, 1]);
    expect([farOf('ArrowDown', false), farOf('ArrowRight', false)]).toEqual([1, 7]);
    expect(farOf('a', true)).toBeUndefined();
  });
});

describe('Day by day', () => {
  it('has a square for every day, and reads out the last day on which something went out', async () => {
    await draw('2026-12', '3m');
    expect(host.querySelectorAll('[data-day]')).toHaveLength(92);
    expect(reading()).toBe('Wed, Dec 30 $41.59 in 1 paymentShow this dayOpen in calendar');
    expect(square('2026-12-09').dataset.level).toBe('3');
    expect(square('2026-12-09').getAttribute('aria-label')).toBe('Wed, Dec 9, $191.37 in 2 payments');
    expect(square('2026-12-10').getAttribute('aria-label')).toBe('Thu, Dec 10, Nothing went out');
  });

  it('a press chooses a day, and its two buttons lead on', async () => {
    await draw('2026-12', '3m');
    await act(async () => square('2026-12-09').click());
    expect(reading()).toMatch(/^Wed, Dec 9 \$191\.37 in 2 payments/);
    expect(pressedDays()).toEqual(['2026-12-09']);
    expect(leads).toEqual([]);
    await act(async () => button('Show this day')?.click());
    expect(leads).toEqual([{ by: 'day', day: '2026-12-09' }]);
    await act(async () => button('Open in calendar')?.click());
    expect(opened).toEqual(['2026-12-09']);
  });

  it('a day with nothing still opens in the calendar, but there are no lines to show', async () => {
    await draw('2026-12', '3m');
    await act(async () => square('2026-12-10').click());
    expect(reading()).toBe('Thu, Dec 10 Nothing went outOpen in calendar');
  });

  it('says it when a shop gave back more than was spent on that day, and leads to those lines too', async () => {
    spent['2026-11-17'] = [-5_261, 1, 0];
    spent['2026-11-18'] = [0, 1, 0];
    await draw('2026-12', '3m');
    await act(async () => square('2026-11-17').click());
    expect(reading()).toBe('Tue, Nov 17 $52.61 more came back than went outShow this dayOpen in calendar');
    await act(async () => square('2026-11-18').click());
    expect(reading()).toBe('Wed, Nov 18 As much came back as went outShow this dayOpen in calendar');
    expect(words(host.querySelector('.finance-beside'))).not.toContain('Nov 17');
  });

  it('has no square before the first line, and the others stay in their places', async () => {
    await draw('2026-12', '3m');
    const place = (day: Day) => square(day).style.gridArea;
    const before = place('2026-11-10');
    begins = '2026-11-09';
    spent['2026-11-17'] = [9_009, 4, 2];
    await draw('2026-12', '3m', { rows: [] });
    expect(host.querySelectorAll('[data-day]')).toHaveLength(53);
    expect(square('2026-11-08')).toBeNull();
    expect(place('2026-11-10')).toBe(before);
    expect([...host.querySelectorAll('.finance-squares-month')].map(words)).toEqual(['Oct', 'Nov', 'Dec']);
    // In the sheet of a month the days have their numbers, and nobody can press them.
    await draw('2026-11', 'month');
    expect(host.querySelectorAll('.finance-squares-sheet > span.finance-square')).toHaveLength(8);
    await act(async () => square('2026-11-10').click());
    square('2026-11-10').focus();
    await press('Home');
    expect(reading()).toMatch(/^Mon, Nov 9 /);
  });

  it('the mouse only reads a day out. When it leaves, the chosen day is back', async () => {
    await draw('2026-12', '3m');
    await mouse(square('2026-10-27'), 'pointerover');
    expect(reading()).toMatch(/^Tue, Oct 27 \$225\.00 in 1 payment/);
    expect(pressedDays()).toEqual(['2026-12-30']);
    await mouse(square('2026-10-27'), 'pointerout');
    expect(reading()).toMatch(/^Wed, Dec 30/);
  });

  it('the keyboard stops once, goes through the days, and Enter shows the lines of the day', async () => {
    await draw('2026-12', '3m');
    const stops = () => [...host.querySelectorAll<HTMLElement>('[data-day]')].filter((one) => one.tabIndex === 0);
    expect(stops()).toHaveLength(1);
    await act(async () => stops()[0]?.focus());
    await press('ArrowUp');
    expect(document.activeElement).toBe(square('2026-12-29'));
    await press('ArrowLeft');
    expect(document.activeElement).toBe(square('2026-12-22'));
    await press('Enter');
    expect(leads).toEqual([]);
    await press('ArrowUp');
    await press('Enter');
    expect(leads).toEqual([{ by: 'day', day: '2026-12-21' }]);
    await press('Home');
    expect(document.activeElement).toBe(square('2026-10-01'));
    await press('ArrowLeft');
    expect(document.activeElement).toBe(square('2026-10-01'));
    await press('End');
    expect(document.activeElement).toBe(square('2026-12-31'));
    expect(stops()).toEqual([square('2026-12-31')]);
  });

  it('a month is a sheet with all its days, and only those that have come can be pressed', async () => {
    spent['2027-01-01'] = [1_200, 1, 2];
    await draw('2027-01', 'month');
    expect([...host.querySelectorAll('.finance-square')].map(words)).toEqual(Array.from({ length: 31 }, (_, at) => String(at + 1)));
    expect(host.querySelectorAll('button.finance-square')).toHaveLength(2);
    expect([...host.querySelectorAll('.finance-squares-weekday')].map(words)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });

  it('a year has all its days and its twelve months', async () => {
    await draw('2026-12', 'year');
    expect(host.querySelectorAll('[data-day]')).toHaveLength(365);
    expect([...host.querySelectorAll('.finance-squares-month')].map(words)).toHaveLength(12);
  });

  it('the biggest days stand beside it, and a press chooses one', async () => {
    await draw('2026-12', '3m');
    const list = host.querySelector('.finance-beside');
    expect(words(list?.querySelector('p'))).toBe('The five biggest days');
    expect([...(list?.querySelectorAll('li') ?? [])].map(words)).toEqual(['Thu, Oct 1$1,544.51', 'Sun, Nov 1$1,450.00', 'Tue, Dec 1$1,450.00', 'Tue, Oct 27$225.00', 'Mon, Dec 21$219.98']);
    await act(async () => list?.querySelector('button')?.click());
    expect(reading()).toMatch(/^Thu, Oct 1/);
  });

  it('another stretch without the chosen day reads out its own last one', async () => {
    await draw('2026-12', '3m');
    await act(async () => square('2026-12-09').click());
    await draw('2026-10', 'month');
    expect(reading()).toMatch(/^Tue, Oct 27/);
    expect(words(host.querySelector('.finance-beside p'))).toBe('The biggest days');
  });

  it('begins with the day that the list shows', async () => {
    await draw('2026-12', '3m', { shown: { ...ALL, only: { by: 'day', day: '2026-11-01' } } });
    expect(reading()).toMatch(/^Sun, Nov 1/);
  });

  it('a time in which nothing went out says so and draws nothing', async () => {
    spent = {};
    await draw('2026-12', '3m');
    expect(words(host)).toBe('Nothing went out from Oct to Dec 2026.');
    expect(host.querySelector('button')).toBeNull();
  });
});
