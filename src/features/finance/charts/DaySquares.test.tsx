// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Day, DaySquare, Period } from '../../../domain/finance/types';
import { ALL, type Only } from '../shown';
import type { ChartProps } from './card/types';
import { bandsOf, farOf, squarePlaces } from './squarePlaces';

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
const square = (day: Day) => host.querySelector<HTMLElement>(`[data-day="${day}"]`) as HTMLElement;
const all = () => host.querySelector<HTMLElement>('[role="slider"]') as HTMLElement;
const said = () => all().getAttribute('aria-valuetext');
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => words(one) === name);
const press = (key: string) => act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const marked = (mark: string) => [...host.querySelectorAll(`[data-mark="${mark}"]`)].map((one) => one.getAttribute('data-day'));

/** Every square is 10 wide and 10 high and stands where its row and column say, each band 100 below the one before. */
function placeOf(part: Element): DOMRect {
  const [row = 0, column = 0] = (part as HTMLElement).style.gridArea.split(' / ').map(Number);
  const band = [...host.querySelectorAll('.finance-squares-weeks')].indexOf(part.parentElement as HTMLElement);
  return new DOMRect(column * 10, Math.max(band, 0) * 100 + row * 10, 10, 10);
}
/** The mouse or a finger at so many pixels from the middle of a day. */
const point = (type: string, day: Day, { away = 0, buttons = 0, pointerType = 'mouse' } = {}) => act(async () => {
  const { left, top } = placeOf(square(day));
  all().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: left + 5 + away, clientY: top + 5, buttons }), { pointerType }));
});
const tap = (day: Day, away = 0) => point('pointerdown', day, { away, buttons: 1, pointerType: 'touch' });

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return placeOf(this); });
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
  vi.restoreAllMocks();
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

  it('a year has one row where it has room, two halves on a phone and three thirds on the smallest', () => {
    const { months, to } = stretchOf('2026-12', 'year');
    const shape = (width: number) => bandsOf(months, to, width).bands.map((band) => `${band[0]?.day} ${band.at(-1)?.day}`);
    expect(shape(800)).toEqual(['2026-01-01 2026-12-31']);
    expect(shape(330)).toEqual(['2026-01-01 2026-06-30', '2026-07-01 2026-12-31']);
    expect(shape(260)).toEqual(['2026-01-01 2026-04-30', '2026-05-01 2026-08-31', '2026-09-01 2026-12-31']);
    expect(bandsOf(months, to, 330).bands.flat()).toHaveLength(365);
  });

  it('three months never need a second row, and no square is smaller than ten pixels', () => {
    for (const width of [230, 260, 300, 330, 400, 700, 900]) for (const period of ['3m', '6m', 'year'] as const) {
      const { months, to } = stretchOf('2026-12', period);
      const { bands, weeks } = bandsOf(months, to, width);
      expect((width - 30) / weeks).toBeGreaterThanOrEqual(10);
      if (period === '3m') expect(bands).toHaveLength(1);
      expect(Math.max(...bands.flat().map(({ week }) => week))).toBe(weeks - 1);
    }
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
    expect(said()).toBe('Wed, Dec 30, $41.59 in 1 payment');
  });

  it('a press chooses a day, and its two buttons lead on', async () => {
    await draw('2026-12', '3m');
    await tap('2026-12-09');
    expect(reading()).toMatch(/^Wed, Dec 9 \$191\.37 in 2 payments/);
    expect(marked('chosen')).toEqual(['2026-12-09']);
    expect(said()).toBe('Wed, Dec 9, $191.37 in 2 payments');
    expect(leads).toEqual([]);
    await act(async () => button('Show this day')?.click());
    expect(leads).toEqual([{ by: 'day', day: '2026-12-09' }]);
    await act(async () => button('Open in calendar')?.click());
    expect(opened).toEqual(['2026-12-09']);
  });

  it('a day with nothing still opens in the calendar, but there are no lines to show', async () => {
    await draw('2026-12', '3m');
    await tap('2026-12-10');
    expect(reading()).toBe('Thu, Dec 10 Nothing went outOpen in calendar');
  });

  it('says it when a shop gave back more than was spent on that day, and leads to those lines too', async () => {
    spent['2026-11-17'] = [-5_261, 1, 0];
    spent['2026-11-18'] = [0, 1, 0];
    await draw('2026-12', '3m');
    await tap('2026-11-17');
    expect(reading()).toBe('Tue, Nov 17 $52.61 more came back than went outShow this dayOpen in calendar');
    await tap('2026-11-18');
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
    expect(host.querySelectorAll('.finance-square:not([data-day])')).toHaveLength(8);
    await tap('2026-11-10');
    all().focus();
    await press('Home');
    expect(reading()).toMatch(/^Mon, Nov 9 /);
  });

  it('the mouse only reads a day out. When it leaves, the chosen day is back', async () => {
    await draw('2026-12', '3m');
    await point('pointermove', '2026-10-27');
    expect(reading()).toMatch(/^Tue, Oct 27 \$225\.00 in 1 payment/);
    expect([marked('chosen'), marked('pointed')]).toEqual([['2026-12-30'], ['2026-10-27']]);
    await point('pointerout', '2026-10-27');
    expect(reading()).toMatch(/^Wed, Dec 30/);
  });

  it('a finger finds the nearest day, goes from day to day, and chooses nothing when it only moves the page', async () => {
    await draw('2026-12', '3m');
    // December 30 is in the last column. What is pressed beside it belongs to it, too.
    await tap('2026-12-09');
    await tap('2026-12-30', 40);
    expect(marked('chosen')).toEqual(['2026-12-30']);
    for (const day of ['2026-12-23', '2026-12-16', '2026-12-09']) await point('pointermove', day, { buttons: 1, pointerType: 'touch' });
    expect(reading()).toMatch(/^Wed, Dec 9/);
    await tap('2026-11-01');
    await point('pointercancel', '2026-11-01', { pointerType: 'touch' });
    expect(reading()).toMatch(/^Wed, Dec 9/);
  });

  it('the keyboard stops once, goes through the days, and Enter shows the lines of the day', async () => {
    await draw('2026-12', '3m');
    expect(host.querySelectorAll('.finance-squares-parts [tabindex="0"]')).toHaveLength(1);
    all().focus();
    await press('ArrowUp');
    expect(said()).toBe('Tue, Dec 29, Nothing went out');
    await press('ArrowLeft');
    expect(said()).toMatch(/^Tue, Dec 22/);
    await press('Enter');
    expect(leads).toEqual([]);
    await press('ArrowUp');
    await press('Enter');
    expect(leads).toEqual([{ by: 'day', day: '2026-12-21' }]);
    await press('Home');
    expect([said(), all().getAttribute('aria-valuenow')]).toEqual(['Thu, Oct 1, $1,544.51 in 3 payments', '1']);
    await press('ArrowLeft');
    expect(said()).toMatch(/^Thu, Oct 1/);
    await press('End');
    expect([said(), all().getAttribute('aria-valuenow')]).toEqual(['Thu, Dec 31, Nothing went out', '92']);
    expect(marked('chosen')).toEqual(['2026-12-31']);
  });

  it('a month is a sheet with all its days, and only those that have come can be pressed', async () => {
    spent['2027-01-01'] = [1_200, 1, 2];
    await draw('2027-01', 'month');
    expect([...host.querySelectorAll('.finance-square')].map(words)).toEqual(Array.from({ length: 31 }, (_, at) => String(at + 1)));
    expect(host.querySelectorAll('.finance-square[data-day]')).toHaveLength(2);
    expect([...host.querySelectorAll('.finance-squares-weekday')].map(words)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });

  it('a year has all its days and its twelve months', async () => {
    await draw('2026-12', 'year');
    expect(host.querySelectorAll('[data-day]')).toHaveLength(365);
    expect([...host.querySelectorAll('.finance-squares-month')].map(words)).toHaveLength(12);
  });

  it('on a phone half a year without any line has no row, and the other half is whole', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(330);
    await draw('2026-12', 'year');
    expect(host.querySelectorAll('.finance-squares-weeks')).toHaveLength(2);
    begins = '2026-10-01';
    await draw('2026-12', 'year', { rows: [] });
    expect([...host.querySelectorAll('.finance-squares-month')].map(words)).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect([host.querySelectorAll('.finance-square').length, host.querySelectorAll('[data-day]').length]).toEqual([184, 92]);
  });

  it('the biggest days stand beside it, and a press chooses one', async () => {
    await draw('2026-12', '3m');
    const list = host.querySelector('.finance-beside');
    expect(words(list?.querySelector('p'))).toBe('The five biggest days');
    expect([...(list?.querySelectorAll('li') ?? [])].map(words)).toEqual(['Thu, Oct 1$1,544.51', 'Sun, Nov 1$1,450.00', 'Tue, Dec 1$1,450.00', 'Tue, Oct 27$225.00', 'Mon, Dec 21$219.98']);
    await act(async () => list?.querySelector('button')?.click());
    expect(reading()).toMatch(/^Thu, Oct 1/);
    expect(document.activeElement).toBe(all());
  });

  it('another stretch without the chosen day reads out its own last one', async () => {
    await draw('2026-12', '3m');
    await tap('2026-12-09');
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
