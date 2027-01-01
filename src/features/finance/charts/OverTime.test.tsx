// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runningOf, stretchOf } from '../../../domain/finance/find';
import type { Follow } from '../../../domain/finance/types';
import { line, showChart } from './chart.test.help';
import { OverTime } from './OverTime';

const TWO_MONTHS = [
  line('2026-11-01', -145_000, { category: 'Housing' }), line('2026-11-13', 214_836), line('2026-11-20', -30_000),
  line('2026-12-01', -145_000, { category: 'Housing' }), line('2026-12-11', 214_836), line('2026-12-11', -4_500), line('2026-12-21', -21_998),
  // the lines go on after December, so nothing of it is missing and it can be compared
  line('2027-01-01', -145_000, { category: 'Housing' })
];

let chart: ReturnType<typeof showChart>;
beforeEach(() => { chart = showChart(OverTime); });
afterEach(() => chart.end());

/** The place of a day of December, from 0 to 1. */
const day = (date: number) => (date - 1) / 30;
const follow = (what: Follow) => {
  act(() => chart.host.querySelector<HTMLElement>('[aria-haspopup=listbox]')!.click());
  act(() => chart.host.querySelectorAll<HTMLElement>('[role=option]')[['out', 'in', 'left'].indexOf(what)]!.click());
};
/** The points of a line: how far to the right, and how far below the top, in percent. */
const points = (which: string) => (chart.host.querySelector(`polyline[data-follow=${which}]`)?.getAttribute('points') ?? '').split(' ').filter(Boolean).map((point) => point.split(',').map(Number));
const names = () => [...chart.host.querySelectorAll('.finance-drawing-names > span')].map(({ textContent }) => textContent);
const amounts = () => [...chart.host.querySelectorAll('.finance-scale > span')].map(({ textContent }) => textContent);

describe('Over time', () => {
  it('draws this month and the one before it, and begins at its last day', () => {
    chart.draw(TWO_MONTHS);
    expect(points('out')).toHaveLength(31);
    expect(points('before')).toHaveLength(30);
    // it never goes down: what was spent stays spent
    expect(points('out').every(([, y], index, all) => index === 0 || y! <= all[index - 1]![1]!)).toBe(true);
    expect(chart.reading()).toBe('Up to Thu, Dec 31 | December $1,714.98 | November $1,750.00 | No change on this day');
    expect(names()).toEqual(['1', '8', '15', '22', '29']);
  });

  it('reads out the day a finger is on, beside the same day of the month before', () => {
    chart.draw(TWO_MONTHS);
    chart.press(day(21));
    expect(chart.reading()).toBe('Up to Mon, Dec 21 | December $1,714.98 | November by then $1,750.00 | Show this day, $219.98');
    expect(chart.plot()!.getAttribute('aria-valuetext')).toBe('Up to Mon, Dec 21, December $1,714.98, November by then $1,750.00');
    chart.drag(day(11));
    expect(chart.reading()).toBe('Up to Fri, Dec 11 | December $1,495.00 | November by then $1,450.00 | Show this day, $45.00');
  });

  it('follows what comes in and what is left, also below zero', () => {
    chart.draw(TWO_MONTHS);
    chart.press(day(11));
    follow('in');
    expect(chart.reading()).toBe('Up to Fri, Dec 11 | December $2,148.36 | November by then $0.00 | Show this day, $2,148.36');
    follow('left');
    expect(chart.reading()).toBe('Up to Fri, Dec 11 | December $653.36 | November by then -$1,450.00 | Show this day, +$2,103.36');
    expect(amounts().some((words) => words?.startsWith('-$'))).toBe(true);
    chart.press(day(21));
    expect(chart.reading()).toMatch(/Show this day, -\$219\.98$/);
    // the line at zero stands between the highest and the lowest point
    const zero = 100 - parseFloat(chart.host.querySelector<HTMLElement>('.finance-scale > [data-base]')!.style.bottom);
    const heights = points('left').map(([, y]) => y!);
    expect(Math.min(...heights)).toBeLessThan(zero);
    expect(Math.max(...heights)).toBeGreaterThan(zero);
    expect([...heights, ...points('before').map(([, y]) => y!)].every((y) => y >= 0 && y <= 100)).toBe(true);
  });

  it('leads to lines that add up to what it showed, for every day and everything it follows', () => {
    const stretch = stretchOf('2026-12', 'month');
    chart.draw(TWO_MONTHS);
    for (const what of ['out', 'in', 'left'] as const) {
      follow(what);
      runningOf(TWO_MONTHS, stretch, what, '2027-01-01').forEach(({ added }, index) => {
        chart.press(index / 30);
        const before = chart.led.length;
        chart.key('Enter');
        if (!added) return expect(chart.led).toHaveLength(before);
        const { in: into, out } = chart.ledTo();
        expect({ out, in: into, left: into - out }[what]).toBe(added);
      });
    }
    follow('left');
    chart.press(day(11));
    chart.click(/^Show this day/);
    expect(chart.ledTo()).toEqual({ in: 214_836, out: 4_500, lines: 2 });
  });

  it('does not draw a line for months before the first statement', () => {
    chart.draw([line('2026-11-10', -5_000), line('2026-12-02', -1_000)], 'year');
    expect(names()).toHaveLength(12);
    expect(chart.reading()).toBe('Up to Thu, Dec 31 | 2026 $60.00 | No change on this day');
    // November 1 is day 305 of the year
    expect(points('out')).toHaveLength(365 - 304);
    expect(points('out')[0]).toEqual([Number(((304 / 364) * 100).toFixed(2)), 100]);
    expect(points('before')).toEqual([]);
    expect(chart.host.querySelectorAll('polyline')).toHaveLength(1);
  });

  it('draws only its own line once the month is over and its lines end too early', () => {
    const early = TWO_MONTHS.slice(0, -1);
    chart.draw(early);
    expect(chart.host.querySelectorAll('polyline')).toHaveLength(1);
    expect(points('out')).toHaveLength(31);
    expect(chart.reading()).toBe('Up to Thu, Dec 31 | December $1,714.98 | No change on this day');
    chart.press(day(21));
    expect(chart.reading()).toBe('Up to Mon, Dec 21 | December $1,714.98 | Show this day, $219.98');
    expect(chart.plot()!.getAttribute('aria-valuetext')).toBe('Up to Mon, Dec 21, December $1,714.98');
    // on its last day the month still goes on
    chart.draw(early, 'month', '2026-12', '2026-12-31');
    expect(points('before')).toHaveLength(30);
  });

  it('calls the times what they are', () => {
    const rows = Array.from({ length: 37 }, (_, index) => line(`${2024 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`, -10_000));
    const said = (period: '3m' | '6m' | 'year', month: string) => {
      chart.draw(rows, period, month);
      return chart.reading().split(' | ').slice(1, 3).map((words) => words.replace(/ -?\$.*/, ''));
    };
    expect(said('3m', '2026-12')).toEqual(['Oct to Dec', 'Jul to Sep by then']);
    // the first half of a year has three days less than the second, so on the last day all of it counts
    expect(said('6m', '2026-12')).toEqual(['Jul to Dec', 'Jan to Jun']);
    expect(said('year', '2026-12')).toEqual(['2026', '2025 by then']);
    expect(said('year', '2026-05')).toEqual(['Jun 2025 to May 2026', 'The year before by then']);
  });

  it('ends with today and says that later days are not there yet', () => {
    chart.draw(TWO_MONTHS.filter(({ date }) => date <= '2026-12-11'), 'month', '2026-12', '2026-12-15');
    expect(points('out')).toHaveLength(15);
    expect(chart.reading()).toMatch(/^Up to Tue, Dec 15 /);
    chart.press(day(20));
    expect(chart.reading()).toBe('Up to Sun, Dec 20 | November by then $1,750.00 | Not there yet');
    expect(chart.host.querySelector('.finance-line-point')).toBeNull();
    chart.key('Enter');
    expect(chart.led).toEqual([]);
  });

  it('goes along with the keys: a day, a week, both ends', () => {
    chart.draw(TWO_MONTHS);
    const now = () => Number(chart.plot()!.getAttribute('aria-valuenow'));
    chart.key('Home');
    chart.key('ArrowRight');
    expect(now()).toBe(2);
    chart.key('PageUp');
    expect(now()).toBe(9);
    chart.key('PageDown');
    chart.key('PageDown');
    expect(now()).toBe(1);
    chart.key('End');
    expect(now()).toBe(31);
  });

  it('keeps what was chosen when the finger only moves the page', () => {
    chart.draw(TWO_MONTHS);
    chart.press(day(11));
    chart.press(day(21));
    chart.scrolls();
    expect(chart.reading()).toMatch(/^Up to Fri, Dec 11 /);
  });

  it('says so when there is nothing to follow, and lets somebody follow something else', () => {
    chart.draw([line('2026-12-05', -2_000)]);
    follow('in');
    expect(chart.host.querySelector('.finance-quiet')?.textContent).toBe('Nothing came in during December 2026.');
    expect(chart.plot()).toBeNull();
    follow('out');
    expect(chart.plot()).not.toBeNull();
    chart.draw([line('2026-12-05', -2_000)], 'month', '2026-10');
    expect(chart.host.querySelector('.finance-quiet')?.textContent).toBe('Nothing went out during October 2026.');
  });
});

describe('Over time with only credit cards', () => {
  it('follows what was spent, and has nothing to choose', () => {
    chart.draw(TWO_MONTHS);
    follow('in');
    expect(chart.reading()).toContain('December $2,148.36');
    chart.draw(TWO_MONTHS, 'month', '2026-12', '2027-01-01', 'Credit card ··9931');
    expect(chart.host.querySelector('[aria-haspopup=listbox]')).toBeNull();
    expect(chart.reading()).toContain('December $1,714.98');
    // With a bank account again, the choice is still what it was.
    chart.draw(TWO_MONTHS);
    expect(chart.reading()).toContain('December $2,148.36');
  });
});
