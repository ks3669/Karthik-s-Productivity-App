import { describe, expect, it } from 'vitest';
import type { Category, Transaction } from '../types';
import { dayByDay, monthByMonth, monthsOf, thisMonth, whatComesBack, whereItWent } from './charts';
import { daysIn, monthPlus } from './days';
import { dice, line, madeUpAccount } from './madeUp.test.help';
import { everySeries, findSeries } from './series';
import { stretchOf } from './period';
import { countedAs, monthSums, sidesOf } from './sums';

/** What the lines behind 'In', 'Out' and each category add up to. */
function listed(rows: Transaction[], month: string) {
  const sideOf = sidesOf(rows, stretchOf(month, 'month'));
  const sum = { month, in: 0, out: 0, byCategory: {} as Partial<Record<Category, number>> };
  for (const row of rows.filter(({ date }) => date.startsWith(month))) {
    const side = sideOf(row);
    if (side.as === 'in') sum.in += row.amount;
    if (side.as !== 'out') continue;
    sum.out -= row.amount;
    sum.byCategory[side.category] = (sum.byCategory[side.category] ?? 0) - row.amount;
  }
  // a category where everything came back is no bar
  for (const [category, cents] of Object.entries(sum.byCategory)) if (!cents) delete sum.byCategory[category as Category];
  return sum;
}

const how = (text: string, amount: number, category?: Category, more: Partial<Transaction> = {}) => countedAs(line('2026-12-05', text, amount, category, more)).as;

describe('what counts as in, as out, and as neither', () => {
  it('counts neither what moves between own accounts nor the payment of the own card', () => {
    expect(how('Online Transfer to SAV ...1234', -50000, 'Transfer')).toBe('neither');
    expect(how('Online Transfer from CHK ...1234', 50000)).toBe('neither');
    expect(how('PAYMENT THANK YOU', 84210)).toBe('neither');
    expect(how('CHASE CREDIT CRD AUTOPAY 260515 12345678 JANE DOE', -84210, 'Transfer')).toBe('neither');
    expect(how('ACH PAYMENT', 84210)).toBe('neither');
    // nobody knows who got this, so it must not get lost
    expect(how('ACH PAYMENT', -20000)).toBe('out');
    expect(how('BLUE HILL BROKERAGE DES:INVESTMENT ID:1 INDN:J CO ID:2 PPD', -30000, 'Transfer')).toBe('neither');
    expect(how('Deposit from VENMO CASHOUT', 12000, 'Transfer')).toBe('neither');
  });
  it('counts money to and from people, unless the person says that it is a transfer', () => {
    expect(how('Zelle payment to Katherine Walker 1TE0XYZ', -90000, 'Transfer')).toBe('out');
    expect(how('Zelle payment from Katherine Walker 1TE0XYZ', 4000, 'Transfer')).toBe('in');
    expect(how('WIRE TRANSFER OUT', -900000, 'Transfer')).toBe('out');
    expect(how('Zelle payment to Katherine Walker 1TE0XYZ', -90000, 'Transfer', { categoryBy: 'you' })).toBe('neither');
  });
  it('takes money back from a shop off the spending, and does not call it an income', () => {
    const [sum] = monthSums([line('2026-12-02', 'TARGET 1234', -8000, 'Shopping'), line('2026-12-09', 'TARGET 1234', 3000, 'Shopping')]);
    expect(sum).toEqual({ month: '2026-12', in: 0, out: 5000, byCategory: { Shopping: 5000 } });
    expect(how('STARLITE LANES REFUND', 2000)).toBe('out');
    for (const kind of ['Point Of Sale Deposit', 'POS CREDIT', 'DEBIT CARD REFUND', 'DEPOSIT DEBIT CARD', 'MERCHANDISE RETURN']) {
      expect(how(`${kind} STARLITE LANES`, 2000), kind).toBe('out');
      expect(how('STARLITE LANES', 2000, undefined, { memo: kind }), kind).toBe('out');
    }
    expect(how('MOBILE DEPOSIT', 2000)).toBe('in');
  });
  it('never goes below zero, and what is left is always what really changed', () => {
    const rows = [line('2026-12-02', 'TARGET 1234', 9000, 'Shopping'), line('2026-12-03', 'H-E-B #1', -4000, 'Groceries'), line('2026-12-04', 'ACME PAYROLL', -1500, 'Income')];
    const [sum] = monthSums(rows);
    expect(sum).toEqual({ month: '2026-12', in: 9000, out: 5500, byCategory: { Groceries: 4000, Unclear: 1500 } });
    expect(sum!.in - sum!.out).toBe(3500);
  });
  it('has the same lines behind In and Out as in their sums, also when more came back than was spent', () => {
    const rows = [line('2026-12-02', 'TARGET 1234', -2000, 'Shopping'), line('2026-12-09', 'TARGET 1234', 10000, 'Shopping'), line('2026-12-03', 'H-E-B #1', -4000, 'Groceries')];
    expect(monthSums(rows)).toEqual([{ month: '2026-12', in: 8000, out: 4000, byCategory: { Groceries: 4000 } }]);
    expect(listed(rows, '2026-12')).toEqual(monthSums(rows)[0]);
    const sideOf = sidesOf(rows, stretchOf('2026-12', 'month'));
    expect(rows.map(row => sideOf(row).as)).toEqual(['in', 'in', 'out']);
    const takenBack = [line('2026-12-04', 'ACME PAYROLL', -1500, 'Income'), line('2026-12-05', 'UNKNOWN THING', -700)];
    expect(listed(takenBack, '2026-12')).toEqual({ month: '2026-12', in: 0, out: 2200, byCategory: { Unclear: 2200 } });
    expect(monthSums(takenBack)[0]).toEqual(listed(takenBack, '2026-12'));
    // another month has its own sums
    expect(sidesOf([...rows, line('2026-11-02', 'TARGET 1234', -90000, 'Shopping')], stretchOf('2026-12', 'month'))(rows[0]!).as).toBe('in');
  });
  it('has the same lines and sums in 40 made-up accounts where a third of the money goes the other way', () => {
    let turned = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const roll = dice(seed);
      const rows = madeUpAccount(seed, '2026-07-01', '2026-12-31', { known: 0.8 }).rows.map(row => (roll.chance(0.33) ? { ...row, amount: -row.amount } : row));
      for (const sum of monthSums(rows)) {
        expect(listed(rows, sum.month)).toEqual(sum);
        const sideOf = sidesOf(rows, stretchOf(sum.month, 'month'));
        if (rows.some(row => row.date.startsWith(sum.month) && sideOf(row).as !== countedAs(row).as)) turned++;
      }
    }
    expect(turned).toBeGreaterThan(100);
  });
  it('adds up in a whole account, month by month', () => {
    const { rows } = madeUpAccount(11, '2025-01-01', '2026-12-31', { known: 0.8 });
    const sums = monthSums(rows);
    expect(sums).toHaveLength(24);
    for (const { month, in: into, out, byCategory } of sums) {
      const real = rows.filter(row => row.date.startsWith(month) && countedAs(row).as !== 'neither').reduce((sum, row) => sum + row.amount, 0);
      expect(into - out).toBe(real);
      expect(Object.values(byCategory).reduce((sum, cents) => sum + cents, 0)).toBe(out);
      expect(Object.values(byCategory).every(cents => Number.isInteger(cents) && cents > 0)).toBe(true);
    }
  });
});

describe('the five charts', () => {
  const { rows } = madeUpAccount(2, '2025-03-01', '2026-12-20');
  const today = '2026-12-20';

  it('1: this month', () => {
    const total = thisMonth(rows, '2026-11');
    expect(total.left).toBe(total.in - total.out);
    expect(total.in).toBeGreaterThan(400000);
    expect(thisMonth([], '2026-11')).toEqual({ month: '2026-11', in: 0, out: 0, left: 0 });
  });
  it('2: where it went, at most seven and then everything else', () => {
    const slices = whereItWent(rows, '2026-11');
    expect(slices).toHaveLength(8);
    expect(slices[7]!.label).toBe('Everything else');
    expect(slices[7]).not.toHaveProperty('category');
    expect(whereItWent(rows, '2026-11', 3).map(slice => slice.label)).toEqual([...slices.slice(0, 3).map(slice => slice.label), 'Everything else']);
    expect(slices.slice(0, 7).map(slice => slice.amount)).toEqual(slices.slice(0, 7).map(slice => slice.amount).sort((a, b) => b - a));
    expect(slices.reduce((sum, slice) => sum + slice.amount, 0)).toBe(thisMonth(rows, '2026-11').out);
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeCloseTo(1);
    expect(whereItWent([], '2026-11')).toEqual([]);
    expect(whereItWent([line('2026-11-03', 'STARLITE LANES', -100)], '2026-11')).toEqual([{ label: 'No category', amount: 100, share: 1 }]);
    expect(whereItWent([line('2026-11-03', 'ACME PAYROLL', 100, 'Income')], '2026-11')).toEqual([]);
  });
  it('3: month by month, with empty months in between', () => {
    const bars = monthByMonth(rows, '2026-12');
    expect(bars.map(bar => bar.month)).toEqual(Array.from({ length: 12 }, (_, index) => monthPlus('2026-01', index)));
    expect(bars[11]!.out).toBe(thisMonth(rows, '2026-12').out);
    const few = [line('2026-08-03', 'STARLITE LANES', -100), line('2026-11-03', 'STARLITE LANES', -200)];
    expect(monthByMonth(few, '2026-11', 4).map(bar => bar.out)).toEqual([100, 0, 0, 200]);
    expect(monthByMonth(few, '2026-10', 2)).toEqual([{ month: '2026-09', in: 0, out: 0, byCategory: {} }, { month: '2026-10', in: 0, out: 0, byCategory: {} }]);
    expect(monthByMonth([], '2026-11')).toHaveLength(12);
    expect(monthsOf(few)).toEqual(['2026-11', '2026-08']);
    expect(monthsOf([])).toEqual([]);
  });
  it('4: what comes back, with what is still to come', () => {
    const { costs, total } = whatComesBack(findSeries(rows, today), rows, '2026-12');
    expect(costs.length).toBeGreaterThan(5);
    expect(costs[0]).toMatchObject({ name: 'Brookside Apts', amount: 152500, day: '2026-12-01', taken: true, varies: false });
    expect(total).toBe(costs.reduce((sum, cost) => sum + cost.amount, 0));
    expect(costs.map(cost => cost.day)).toEqual(costs.map(cost => cost.day).sort());
    for (const cost of costs) expect(cost.taken ? cost.day <= today : cost.day >= today).toBe(true);
    // the music subscription ended long ago, but in its time it was there
    const names = (month: string) => whatComesBack(everySeries(rows, today), rows, month).costs.map(cost => cost.name);
    expect(names('2025-06')).toContain('Spotify');
    expect(names('2026-12')).not.toContain('Spotify');
    expect(whatComesBack([], [], '2026-12')).toEqual({ costs: [], total: 0 });
  });
  it('5: day by day, next to the month before', () => {
    const days = dayByDay(rows, '2026-12', today);
    expect(days.map(day => day.day)).toEqual(Array.from({ length: 31 }, (_, index) => index + 1));
    expect(days[19]!.total).toBe(thisMonth(rows, '2026-12').out);
    expect(days[20]).not.toHaveProperty('total');
    expect(days[29]!.before).toBe(thisMonth(rows, '2026-11').out);
    expect(days[30]).toEqual({ day: 31 });
    const grows = days.slice(0, 20).map(day => day.total!);
    expect(grows).toEqual([...grows].sort((a, b) => a - b));
    const single = dayByDay([line('2026-02-03', 'STARLITE LANES', -100)], '2026-02', today);
    expect(single).toHaveLength(daysIn('2026-02'));
    expect(single.map(day => day.total)).toEqual([0, 0, ...Array(26).fill(100)]);
    expect(single.every(day => !('before' in day))).toBe(true);
    expect(dayByDay([], '2027-03', today).every(day => !('total' in day))).toBe(true);
  });
  it('gives no number that is none, whatever is missing', () => {
    const odd = [line('2026-12-01', '', 0), line('2026-12-01', '', -1), line('2026-12-31', 'DEPOSIT', 5), line('2024-02-29', 'X', -3, 'Unclear')];
    for (const some of [[], odd, odd.slice(0, 1)]) for (const month of ['2026-12', '2024-02', '2030-01']) {
      const all = JSON.stringify([thisMonth(some, month), whereItWent(some, month), monthsOf(some), monthByMonth(some, month), whatComesBack(findSeries(some, today), some, month), dayByDay(some, month, today)],
        (_, value) => (typeof value === 'number' && !Number.isFinite(value) ? 'NOT A NUMBER' : value));
      expect(all).not.toContain('NOT A NUMBER');
    }
  });
});
