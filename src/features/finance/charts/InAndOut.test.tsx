// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stepsOf, stretchOf } from '../../../domain/finance/find';
import { InAndOut } from './InAndOut';
import { line, showChart } from './chart.test.help';

/** December 2026 begins on a Tuesday, so its weeks begin on the 1st, 7th, 14th, 21st and 28th. */
const DECEMBER = [line('2026-12-01', -145_000, { category: 'Housing' }), line('2026-12-11', 219_036), line('2026-12-09', -41_161), line('2026-12-28', -12_000)];
const YEAR = Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, '0')}`)
  .flatMap((month, index) => [line(`${month}-05`, 300_000 + index * 1000), line(`${month}-20`, -200_000 - index * 1000)]);

let chart: ReturnType<typeof showChart>;
beforeEach(() => { chart = showChart(InAndOut); });
afterEach(() => chart.end());

/** How much of each column can be seen, in percent: [in, out] for every step. */
const columns = () => [...chart.host.querySelectorAll('.finance-step')].map((step) =>
  [...step.querySelectorAll<HTMLElement>('i')].map(({ style }) => 100 - Number(/translateY\((.*)%\)/.exec(style.transform)?.[1])));
const names = () => [...chart.host.querySelectorAll('.finance-drawing-names > span')].map(({ textContent }) => textContent);

describe('In and out', () => {
  it('draws two columns for every week, as tall as their amounts', () => {
    chart.draw(DECEMBER);
    const drawn = columns();
    expect(drawn).toHaveLength(5);
    expect(drawn[0]![0]).toBe(0);
    // $2,190.36 beside $411.61, on the same scale
    expect(drawn[1]![0]! / drawn[1]![1]!).toBeCloseTo(219_036 / 41_161, 3);
    expect(drawn[0]![1]! / drawn[1]![0]!).toBeCloseTo(145_000 / 219_036, 3);
    expect(Math.max(...drawn.flat())).toBeLessThanOrEqual(100);
    expect(drawn[2]).toEqual([0, 0]);
    expect(names()).toEqual(['Dec 1', 'Dec 7', 'Dec 14', 'Dec 21', 'Dec 28']);
  });

  it('begins at the newest week with money in it and reads out in, out and left', () => {
    chart.draw(DECEMBER);
    expect(chart.reading()).toBe('Dec 28 to 31 | In $0.00 | Out $120.00 | Left -$120.00 | Show this week');
    chart.press(0.3);
    expect(chart.reading()).toBe('Week of Dec 7 | In $2,190.36 | Out $411.61 | Left $1,778.75 | Show this week');
    expect(chart.plot()!.getAttribute('aria-valuetext')).toBe('Week of Dec 7: in $2,190.36, out $411.61, left $1,778.75');
  });

  it('leads to lines that add up to what it showed, in every step of every time', () => {
    const rows = [...YEAR, ...DECEMBER, line('2026-12-30', 5_000, { category: 'Groceries', description: 'REFUND MAPLE MARKET' })];
    for (const period of ['month', '3m', '6m', 'year'] as const) {
      chart.draw(rows, period);
      stepsOf(rows, stretchOf('2026-12', period)).forEach((step, index, all) => {
        chart.press((index + 0.5) / all.length);
        const before = chart.led.length;
        chart.key('Enter');
        if (!step.in && !step.out) return expect(chart.led).toHaveLength(before);
        expect(chart.led).toHaveLength(before + 1);
        const { in: into, out } = chart.ledTo();
        expect([into, out]).toEqual([step.in, step.out]);
      });
    }
  });

  it('has months for a half and a whole year, each with its name', () => {
    chart.draw(YEAR, 'year');
    expect(columns()).toHaveLength(12);
    expect(names()).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(chart.reading()).toBe('December | In $3,110.00 | Out $2,110.00 | Left $1,000.00 | Show this month');
    chart.draw(YEAR, '6m');
    expect(names()).toEqual(['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  });

  it('names a month below the week in which it begins', () => {
    chart.draw(YEAR, '3m');
    expect(names()).toEqual(['Oct', 'Nov', 'Dec']);
    // October begins on a Thursday, November on a Sunday, December on a Tuesday
    const places = [...chart.host.querySelectorAll<HTMLElement>('.finance-drawing-names > span')].map(({ style }) => Math.round((parseFloat(style.left) / 100) * columns().length));
    expect(places).toEqual([0, 4, 9]);
  });

  it('switches each side off, and never both', () => {
    chart.draw(DECEMBER);
    const pressed = () => ['Money in', 'Money out'].map((words) => chart.button(words)!.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['true', 'true']);
    const before = columns()[0]![1]!;
    chart.click('Money in');
    expect(pressed()).toEqual(['false', 'true']);
    expect(columns().every(([into]) => into === 0)).toBe(true);
    // what is left gets the whole height
    expect(columns()[0]![1]).toBeGreaterThan(before);
    chart.click('Money out');
    expect(pressed()).toEqual(['true', 'false']);
    expect(columns().every(([, out]) => out === 0)).toBe(true);
    chart.click('Money out');
    expect(pressed()).toEqual(['true', 'true']);
  });

  it('goes back to what was pressed when the mouse leaves', () => {
    chart.draw(DECEMBER);
    // nobody has pressed yet: it stays where the mouse was last
    chart.look(0.1);
    expect(chart.reading()).toMatch(/^Dec 1 to 6/);
    chart.leave();
    expect(chart.reading()).toMatch(/^Dec 1 to 6/);
    chart.press(0.3);
    chart.look(0.9);
    expect(chart.reading()).toMatch(/^Dec 28 to 31/);
    chart.leave();
    expect(chart.reading()).toMatch(/^Week of Dec 7/);
    expect(chart.host.querySelectorAll('[data-here=true]')).toHaveLength(1);
  });

  it('goes along with the keys and stops at both ends', () => {
    chart.draw(DECEMBER);
    chart.key('Home');
    expect(chart.reading()).toMatch(/^Dec 1 to 6/);
    chart.key('ArrowLeft');
    expect(chart.plot()!.getAttribute('aria-valuenow')).toBe('1');
    chart.key('ArrowRight');
    expect(chart.reading()).toMatch(/^Week of Dec 7/);
    chart.key('End');
    chart.key('ArrowUp');
    expect(chart.plot()!.getAttribute('aria-valuenow')).toBe('5');
    // the browser keeps its own keys
    expect(chart.key('ArrowLeft', { altKey: true }).defaultPrevented).toBe(false);
    expect(chart.key('Tab').defaultPrevented).toBe(false);
    expect(chart.plot()!.getAttribute('aria-valuenow')).toBe('5');
  });

  it('says so when a week is empty or has not come yet, and leads nowhere', () => {
    chart.draw(DECEMBER, 'month', '2026-12', '2026-12-16');
    chart.press(0.5);
    expect(chart.reading()).toBe('Week of Dec 14 | Nothing came in or went out');
    chart.press(0.7);
    expect(chart.reading()).toBe('Week of Dec 21 | Not there yet');
    chart.key('Enter');
    expect(chart.led).toEqual([]);
  });

  it('draws nothing for a time without lines', () => {
    chart.draw(DECEMBER, 'month', '2026-10');
    expect(chart.host.textContent).toBe('Nothing came in or went out in October 2026.');
  });

  it('is right at once when a line changes, and keeps what was chosen', () => {
    chart.draw(DECEMBER);
    chart.press(0.3);
    chart.draw(DECEMBER.map((row) => (row.amount === -41_161 ? { ...row, amount: -50_000 } : row)));
    expect(chart.reading()).toMatch(/^Week of Dec 7 \| In \$2,190\.36 \| Out \$500\.00/);
    // that week is not in October, so it begins again at the newest one
    chart.draw([...DECEMBER, line('2026-10-15', -700)], 'month', '2026-10');
    expect(chart.reading()).toMatch(/^Week of Oct 12 \| In \$0\.00 \| Out \$7\.00/);
  });

  it('shows even the smallest amount beside a big one', () => {
    chart.draw([line('2026-12-02', 900_000), line('2026-12-03', -100)]);
    expect(columns()[0]![1]).toBe(1.5);
  });
});

describe('In and out with only credit cards', () => {
  const spent = [line('2026-12-09', -41_161), line('2026-12-28', -12_000)];
  const draw = (rows = spent) => chart.draw(rows, 'month', '2026-12', '2027-01-01', 'Credit card ··9931');

  it('has one column for what was spent, and nothing about money in', () => {
    draw();
    expect(columns().map((step) => step.length)).toEqual([1, 1, 1, 1, 1]);
    // The biggest week is as tall as it would be beside nothing else.
    expect(columns()[1]![0]! / columns()[4]![0]!).toBeCloseTo(41_161 / 12_000, 3);
    expect(chart.host.querySelector('.finance-sides')).toBeNull();
    expect(chart.reading()).toBe('Dec 28 to 31 | Spent $120.00 | Show this week');
    expect(chart.plot()!.getAttribute('aria-label')).toBe('What was spent, week by week');
    expect(chart.plot()!.getAttribute('aria-valuetext')).toBe('Dec 28 to 31: spent $120.00');
    chart.press(0.5);
    expect(chart.reading()).toContain('Nothing was spent');
    chart.press(0.3);
    chart.click('Show this week');
    expect(chart.ledTo()).toMatchObject({ out: 41_161, lines: 1 });
  });

  it('says so when nothing was spent at all', () => {
    draw([]);
    expect(chart.host.textContent).toBe('Nothing was spent in December 2026.');
  });
});
