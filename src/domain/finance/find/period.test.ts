import { describe, expect, it } from 'vitest';
import type { Period, Transaction } from '../types';
import { thisMonth, whereItWent } from './charts';
import { dayOf, monthOf, numberOf } from './days';
import { dice, line, madeUpAccount } from './madeUp.test.help';
import { daysOf, flowOf, linesBegin, partsOf, runningOf, stepsOf, stretchOf, stretchSum } from './period';
import { REST, countedAs, sidesOf } from './sums';

const PERIODS: Period[] = ['month', '3m', '6m', 'year'];
const FOLLOW = ['out', 'in', 'left'] as const;
const sum = (amounts: readonly number[]): number => amounts.reduce((all, cents) => all + cents, 0);
const LATER = '2027-06-30';

/** A life with everything in it that makes counting hard: money back, lines without a category, amounts on the wrong side. */
function hard(seed: number, turned = 0.15): Transaction[] {
  const roll = dice(seed);
  return madeUpAccount(seed, '2025-07-01', '2026-12-31', { known: 0.8 }).rows.map(row => (roll.chance(turned) ? { ...row, amount: -row.amount } : row));
}
const LIVES = [1, 2, 3, 4, 5, 6].map(seed => hard(seed)).concat([7, 8, 9].map(seed => hard(seed, 0.5)), [10, 11].map(seed => hard(seed, 0)));

describe('the stretch', () => {
  it('ends with the chosen month and has the same length of time before it', () => {
    expect(stretchOf('2026-12', 'month')).toEqual({
      period: 'month', months: ['2026-12'], from: '2026-12-01', to: '2026-12-31', before: { months: ['2026-11'], from: '2026-11-01', to: '2026-11-30' }
    });
    expect(stretchOf('2027-02', '3m')).toEqual({
      period: '3m', months: ['2026-12', '2027-01', '2027-02'], from: '2026-12-01', to: '2027-02-28',
      before: { months: ['2026-09', '2026-10', '2026-11'], from: '2026-09-01', to: '2026-11-30' }
    });
    const year = stretchOf('2024-02', 'year');
    expect([year.months.length, year.from, year.to, year.before.from, year.before.to]).toEqual([12, '2023-03-01', '2024-02-29', '2022-03-01', '2023-02-28']);
  });
});

describe('one month gives the numbers that the page had before', () => {
  it('for in, out, left and every category, in 11 made-up lives', () => {
    for (const rows of LIVES) {
      for (const month of stretchOf('2026-12', 'year').months) {
        const stretch = stretchOf(month, 'month');
        const { before: _before, ...now } = stretchSum(rows, stretch);
        expect({ month, ...now }).toEqual(thisMonth(rows, month));
        expect(partsOf(rows, stretch).map(({ inside: _inside, count: _count, ...slice }) => slice)).toEqual(whereItWent(rows, month));
      }
    }
  });
});

describe('everything adds up, in every stretch', () => {
  const each = (check: (rows: Transaction[], stretch: ReturnType<typeof stretchOf>) => void) => {
    for (const rows of LIVES) for (const period of PERIODS) for (const month of ['2026-12', '2026-09']) check(rows, stretchOf(month, period));
  };

  it('the parts to all that went out, and the companies to their part', () => {
    each((rows, stretch) => {
      const parts = partsOf(rows, stretch);
      expect(sum(parts.map(({ amount }) => amount))).toBe(stretchSum(rows, stretch).out);
      if (parts.length) expect(sum(parts.map(({ share }) => share))).toBeCloseTo(1, 9);
      for (const { amount, inside, count } of parts) {
        expect(sum(inside.map(one => one.amount))).toBe(amount);
        expect(sum(inside.map(({ share }) => share))).toBeCloseTo(1, 9);
        expect(inside.every(one => one.amount > 0 && one.share > 0)).toBe(true);
        expect(inside.length).toBeLessThanOrEqual(8);
        expect(sum(inside.map(one => one.count))).toBeLessThanOrEqual(count);
      }
    });
  });

  it('both sides of the flow to the same total', () => {
    let gaps = 0;
    each((rows, stretch) => {
      const { total, sources, uses } = flowOf(rows, stretch);
      const top = stretchSum(rows, stretch);
      expect(total).toBe(Math.max(top.in, top.out));
      expect(sum(sources.map(({ amount }) => amount))).toBe(total);
      expect(sum(uses.map(({ amount }) => amount))).toBe(total);
      expect([...sources, ...uses].every(({ amount }) => amount > 0)).toBe(true);
      expect(sum(uses.filter(({ kind }) => kind === 'use').map(({ amount }) => amount))).toBe(top.out);
      const gap = sources.find(({ kind }) => kind === 'from before');
      if (gap) expect(gap).toEqual({ label: 'More than came in', amount: top.out - top.in, kind: 'from before' });
      if (gap) gaps++;
    });
    expect(gaps).toBeGreaterThan(0);
  });

  it('the steps to the stretch', () => {
    let [even, more] = [0, 0];
    each((rows, stretch) => {
      const steps = stepsOf(rows, stretch);
      const top = stretchSum(rows, stretch);
      expect(sum(steps.map(({ left }) => left))).toBe(top.left);
      expect(steps.every(step => step.in >= 0 && step.out >= 0 && step.left === step.in - step.out)).toBe(true);
      // the one exception: when more came back in one week than was spent in it, the rest is money in there
      const extra = sum(steps.map(({ out }) => out)) - top.out;
      expect(sum(steps.map(step => step.in)) - top.in).toBe(extra);
      expect(extra).toBeGreaterThanOrEqual(0);
      if (extra) more++;
      else even++;
    });
    // both happen in these lives, in which far more money comes back than in a real one
    expect(even).toBeGreaterThan(0);
    expect(more).toBeGreaterThan(0);
    for (const rows of LIVES.slice(-2)) for (const period of PERIODS) {
      const stretch = stretchOf('2026-12', period);
      expect(sum(stepsOf(rows, stretch).map(({ out }) => out))).toBe(stretchSum(rows, stretch).out);
    }
  });

  it('the line over time to the number on top, and each day to what it changed', () => {
    each((rows, stretch) => {
      const top = stretchSum(rows, stretch);
      for (const follow of FOLLOW) {
        const days = runningOf(rows, stretch, follow, LATER);
        expect(days.at(-1)?.total).toBe(top[follow]);
        expect(sum(days.map(({ added }) => added))).toBe(top[follow]);
        expect(days[0]?.day).toBe(stretch.from);
        expect(days.at(-1)?.day).toBe(stretch.to);
      }
    });
  });

  it('the days to all that went out, and each day to the same as the line over time', () => {
    let [same, turned] = [0, 0];
    each((rows, stretch) => {
      const days = daysOf(rows, stretch, LATER);
      const sideOf = sidesOf(rows, stretch);
      // the one exception: a category in which more came back than was spent is money in, but its purchases stay on their days
      if (rows.some(row => row.date >= stretch.from && row.date <= stretch.to && sideOf(row).as !== countedAs(row).as)) {
        turned++;
        return;
      }
      same++;
      expect(sum(days.map(({ out }) => out))).toBe(stretchSum(rows, stretch).out);
      expect(days.map(({ out }) => out)).toEqual(runningOf(rows, stretch, 'out', LATER).map(({ added }) => added));
    });
    expect(same).toBeGreaterThan(20);
    expect(turned).toBeGreaterThan(20);
  });
});

describe('where it went', () => {
  const stretch = stretchOf('2026-12', '3m');
  const shop = (date: string, name: string, cents: number) => line(date, name, cents, 'Shopping');

  it('puts one company under one name, however the bank writes it', () => {
    const [part] = partsOf([shop('2026-10-02', 'TARGET 00012345 AUSTIN TX', -2000), shop('2026-11-02', 'TARGET T-1802 DALLAS TX', -3000), shop('2026-12-02', 'PETCO 2233', -1000)], stretch);
    expect(part).toMatchObject({ label: 'Shopping', amount: 6000, count: 3 });
    expect(part?.inside.map(({ label, amount, count }) => [label, amount, count])).toEqual([['Target', 5000, 2], ['Petco', 1000, 1]]);
  });
  it('takes the name that the person or the model gave', () => {
    const rows = [line('2026-12-02', 'XQZ 889 PMT', -2000, 'Shopping', { company: 'Harbor Outfitters' })];
    expect(partsOf(rows, stretch)[0]?.inside[0]?.label).toBe('Harbor Outfitters');
  });
  it('takes money back off the amount, but does not count it as a payment', () => {
    const rows = [shop('2026-10-02', 'TARGET 1', -5000), shop('2026-12-02', 'TARGET 1', 2000)];
    expect(partsOf(rows, stretch)[0]).toMatchObject({ amount: 3000, count: 1, inside: [{ label: 'Target', amount: 3000, count: 1, share: 1 }] });
  });
  it('has no spending for what was bought and given back in the same stretch', () => {
    const rows = [line('2026-11-27', 'DELTA AIR 1', -41280, 'Travel'), line('2026-12-08', 'DELTA AIR 1 REFUND', 41280, 'Travel'), shop('2026-12-02', 'TARGET 1', -700)];
    expect(partsOf(rows, stretch).map(({ label }) => label)).toEqual(['Shopping']);
    // the month of the refund alone has it as money in, as before
    expect(stretchSum(rows, stretchOf('2026-12', 'month'))).toMatchObject({ in: 41280, out: 700 });
  });
  it('puts the lines of a category that adds up to nothing into no other category', () => {
    const shops = [line('2026-12-20', 'MACYS', -5000, 'Shopping', { company: 'Macys' }), line('2026-12-22', 'NORDSTROM REFUND', 5000, 'Shopping', { company: 'Nordstrom' })];
    const health = [line('2026-12-03', 'OAK PHARMACY', -3000, 'Health', { company: 'Oak Pharmacy' }), line('2026-12-04', 'BRIGHT DENTAL', -4000, 'Health', { company: 'Bright Dental' })];
    const rows = [line('2026-12-02', 'H-E-B #1', -20000, 'Groceries'), ...health, ...shops];
    const last = partsOf(rows, stretch).at(-1)!;
    expect([last.label, last.count, last.inside.map(({ label, amount }) => [label, amount])]).toEqual(['Health', 2, [['Bright Dental', 4000], ['Oak Pharmacy', 3000]]]);
    // with 'Everything else' beside it they are there, where the list has them too
    const few = partsOf(rows, stretch, 1);
    expect(few.map(({ label, amount, count }) => [label, amount, count])).toEqual([['Groceries', 20000, 1], ['Everything else', 7000, 3]]);
    expect(partsOf(shops, stretch)).toEqual([]);
  });
  it('never draws a company below zero: it goes to the others', () => {
    const rows = [shop('2026-10-02', 'TARGET 1', -50000), shop('2026-10-03', 'WALMART 1', -10000), shop('2026-10-04', 'PETCO 1', 2000)];
    expect(partsOf(rows, stretch)[0]?.inside.map(({ label, amount }) => [label, amount])).toEqual([['Target', 50000], [REST, 8000]]);
    rows.push(shop('2026-10-05', 'PETCO 1', 20000));
    expect(partsOf(rows, stretch)[0]?.inside.map(({ label, amount }) => [label, amount])).toEqual([[REST, 38000]]);
  });
  it('names a company that would be the only one of the others', () => {
    const names = ['TARGET', 'WALMART', 'PETCO', 'COSTCO', 'IKEA', 'KOHLS', 'MACYS', 'ROSS', 'GAP'];
    const inside = (many: number) => partsOf(names.slice(0, many).map((name, index) => shop('2026-12-02', name, -9000 + index)), stretch)[0]?.inside ?? [];
    expect(inside(8).map(({ label }) => label)).not.toContain(REST);
    expect(inside(9).map(({ label }) => label).filter(label => label === REST)).toHaveLength(1);
    expect([inside(8).length, inside(9).length]).toEqual([8, 8]);
  });
  it('puts more companies together when a phone asks for fewer, with all their payments', () => {
    const rows = [shop('2026-12-02', 'TARGET', -9000), shop('2026-12-02', 'WALMART', -500), shop('2026-12-03', 'COSTCO', -400), shop('2026-12-04', 'PETCO', -300), shop('2026-12-05', 'PETCO', 300)];
    const few = partsOf(rows, stretch, 7, 1)[0]!;
    expect(few.inside.map(({ label, amount, count }) => [label, amount, count])).toEqual([['Target', 9000, 1], [REST, 900, 3]]);
    expect(partsOf(rows, stretch)[0]).toEqual({ ...few, inside: expect.arrayContaining([expect.objectContaining({ label: 'Costco', amount: 400 })]) });
  });
});

describe('money flow', () => {
  const stretch = stretchOf('2026-12', 'month');
  const ends = (rows: Transaction[]) => flowOf(rows, stretch).sources.map(({ label, amount }) => [label, amount]);
  const pay = (category: 'Income' | 'Bills & Utilities') => line('2026-12-11', 'BRIGHTWATER LOGISTICS PAYROLL PPD ID: 1', 214836, category);
  const power = line('2026-12-15', 'CEDAR VALLEY ELECTRIC BILL PMT', -9745, 'Bills & Utilities');

  it('names a whole category when more came back in it than was spent', () => {
    // a salary that was read as a bill, next to a real bill
    const rows = [pay('Bills & Utilities'), power, line('2026-12-20', 'Zelle payment from JORDAN SAMPLE 1', 4200, 'Transfer')];
    expect(flowOf(rows, stretch)).toEqual({
      total: 209291,
      sources: [
        { label: 'Bills & Utilities', amount: 205091, kind: 'source', key: 'CATEGORY Bills & Utilities', category: 'Bills & Utilities' },
        { label: 'Jordan Sample', amount: 4200, kind: 'source', key: 'PERSON JORDAN SAMPLE' }
      ],
      uses: [{ label: 'Left', amount: 209291, kind: 'left' }]
    });
    // once the person puts it right, the one who pays has its name
    expect(ends([pay('Income'), power])).toEqual([['Brightwater Logistics', 214836]]);
  });
  it('names the company when it is the only one in that category', () => {
    expect(ends([pay('Bills & Utilities')])).toEqual([['Brightwater Logistics', 214836]]);
    expect(ends([line('2026-12-02', 'TARGET 1', -2000, 'Shopping'), line('2026-12-09', 'TARGET 1', 10000, 'Shopping')])).toEqual([['Target', 8000]]);
  });
  it('has at most 5 sources with a name and one for all the others', () => {
    const names = ['ANNA', 'BEN', 'CARA', 'DAN', 'EVA', 'FINN', 'GINA', 'HUGO'];
    const from = (many: number) => ends(names.slice(0, many).map((name, index) => line('2026-12-02', `Zelle payment from ${name} SAMPLE 1`, 9000 - index, 'Transfer')));
    expect(from(8).map(([label]) => label)).toEqual(['Anna Sample', 'Ben Sample', 'Cara Sample', 'Dan Sample', 'Eva Sample', REST]);
    expect(from(8).at(-1)?.[1]).toBe(8995 + 8994 + 8993);
    // the only one of the others keeps its name
    expect(from(6).map(([label]) => label)).not.toContain(REST);
  });
});

describe('in and out', () => {
  it('has weeks from Monday to Sunday for a month and for 3 months, and no day outside of them', () => {
    const steps = stepsOf([], stretchOf('2026-12', '3m'));
    expect(steps).toHaveLength(14);
    expect(steps.slice(0, 2).map(({ from, to }) => [from, to])).toEqual([['2026-10-01', '2026-10-04'], ['2026-10-05', '2026-10-11']]);
    expect(steps.at(-1)).toEqual({ from: '2026-12-28', to: '2026-12-31', isMonth: false, in: 0, out: 0, left: 0 });
    // no day is missing and none is there twice
    for (const period of ['month', '3m'] as const) for (const month of ['2026-02', '2026-11', '2027-03', '2024-02']) {
      const stretch = stretchOf(month, period);
      const weeks = stepsOf([], stretch);
      expect([weeks[0]?.from, weeks.at(-1)?.to]).toEqual([stretch.from, stretch.to]);
      weeks.slice(1).forEach(({ from }, index) => {
        expect(numberOf(from)).toBe(numberOf(weeks[index]?.to ?? '') + 1);
        expect(new Date(`${from}T12:00:00Z`).getUTCDay()).toBe(1);
      });
    }
  });
  it('has months for 6 months and a year, also the ones without a line', () => {
    const rows = [line('2026-07-03', 'H-E-B #1', -4000, 'Groceries'), line('2026-12-31', 'H-E-B #1', -500, 'Groceries')];
    const steps = stepsOf(rows, stretchOf('2026-12', '6m'));
    expect(steps.map(({ out }) => out)).toEqual([4000, 0, 0, 0, 0, 500]);
    expect(steps.map(({ from, to, isMonth }) => [from, to, isMonth])[3]).toEqual(['2026-10-01', '2026-10-31', true]);
    expect(stepsOf(rows, stretchOf('2026-12', 'year'))).toHaveLength(12);
  });
  it('says money in for a week in which more came back than was spent', () => {
    const rows = [line('2026-12-01', 'TARGET 1', -30000, 'Shopping'), line('2026-12-08', 'TARGET 1', 20000, 'Shopping'), line('2026-12-09', 'H-E-B #1', -4000, 'Groceries')];
    expect(stepsOf(rows, stretchOf('2026-12', 'month')).slice(0, 2).map(step => [step.in, step.out, step.left])).toEqual([[0, 30000, -30000], [16000, 0, 16000]]);
  });
});

describe('the time before', () => {
  const groceries = (...dates: string[]) => dates.map(date => line(date, 'H-E-B #1', -1000, 'Groceries'));
  const december = stretchOf('2026-12', 'month');
  const before = (rows: Transaction[], stretch = december) => stretchSum(rows, stretch).before;

  it('is there when the lines reach over both times', () => {
    expect(before(groceries('2026-11-03', '2026-11-20', '2026-12-30'))).toEqual({ in: 0, out: 2000, left: -2000 });
    expect(runningOf(groceries('2026-11-03', '2026-11-20', '2026-12-30'), december, 'out', LATER)[29]).toEqual({ day: '2026-12-30', total: 1000, before: 2000, added: 1000 });
    // November has no 31st
    expect(runningOf(groceries('2026-11-03', '2026-12-30'), december, 'out', LATER)[30]?.before).toBeUndefined();
  });
  it('is missing when the file begins in the middle of it', () => {
    expect(before(groceries('2026-11-15', '2026-12-30'))).toBeUndefined();
    expect(runningOf(groceries('2026-11-15', '2026-12-30'), december, 'out', LATER).some(day => 'before' in day)).toBe(false);
    expect(before(groceries('2026-10-02', '2026-12-30'), stretchOf('2026-12', '3m'))).toBeUndefined();
    expect(before(groceries('2026-12-30'))).toBeUndefined();
  });
  it('is missing when one of the accounts only begins later', () => {
    const card = line('2026-12-29', 'TARGET 1', -9000, 'Shopping', { accountId: 'card' });
    expect(before([...groceries('2026-11-03', '2026-12-30'), card])).toBeUndefined();
    expect(before([...groceries('2026-11-03', '2026-12-30'), card, { ...card, id: 'x', date: '2026-10-09' }])).toEqual({ in: 0, out: 1000, left: -1000 });
  });
  it('is missing when an account has nothing now, like a card that was not taken in yet', () => {
    const card = line('2026-11-09', 'TARGET 1', -9000, 'Shopping', { accountId: 'card' });
    const older = { ...card, id: 'older', date: '2026-10-09' };
    const rows = [...groceries('2026-11-03', '2026-12-30'), card, older];
    expect(before(rows)).toBeUndefined();
    expect(runningOf(rows, december, 'out', LATER).some(day => 'before' in day)).toBe(false);
    expect(before([...rows, { ...card, id: 'now', date: '2026-12-29' }])).toEqual({ in: 0, out: 10000, left: -10000 });
    // an account that only moved money changes nothing, and neither does one that was quiet in both times
    const savings = line('2026-11-15', 'Online Transfer from CHK ...1234', 30000, 'Transfer', { accountId: 'savings' });
    expect(before([...groceries('2026-11-03', '2026-12-30'), savings, older])).toEqual({ in: 0, out: 1000, left: -1000 });
  });
  it('is missing when the lines of one account end too early, like a card whose statement closed on the 10th', () => {
    const on = (accountId: string, ...dates: string[]) => dates.map(date => line(date, 'H-E-B #1', -1000, 'Groceries', { accountId }));
    const whole = on('one', '2026-11-02', '2026-11-29', '2026-12-04', '2026-12-31');
    const closed = on('two', '2026-11-03', '2026-11-12', '2026-11-28', '2026-12-10');
    expect(before([...whole, ...closed])).toBeUndefined();
    expect(before([...whole, ...closed, ...on('two', '2026-12-28')])).toEqual({ in: 0, out: 5000, left: -5000 });
    // its next statement says as well that nothing is missing
    expect(before([...whole, ...closed, ...on('two', '2027-01-09')])).toEqual({ in: 0, out: 5000, left: -5000 });
    // savings between which only own money moves: nothing of them counts, so nothing can be missing
    const savings = ['2026-11-15', '2026-12-15'].map(date => line(date, 'Online Transfer from CHK ...1234', 30000, 'Transfer', { accountId: 'savings' }));
    expect(before([...whole, ...savings])).toEqual({ in: 0, out: 2000, left: -2000 });
  });
  it('has the whole month before on its last day', () => {
    const { rows } = madeUpAccount(2, '2025-03-01', '2026-12-20');
    const days = runningOf(rows, december, 'out', '2026-12-20');
    expect(days[29]?.before).toBe(thisMonth(rows, '2026-11').out);
    expect(days[19]?.total).toBe(thisMonth(rows, '2026-12').out);
    const grows = days.slice(0, 20).map(({ total }) => total ?? -1);
    expect(grows).toEqual([...grows].sort((a, b) => a - b));
  });
  it('is no sum to compare with while the stretch is still going on, but the line over time has it', () => {
    const rows = groceries('2026-11-03', '2026-11-20', '2026-12-10');
    expect(before(rows)).toBeUndefined();
    expect(runningOf(rows, december, 'out', '2026-12-12')[11]).toEqual({ day: '2026-12-12', total: 1000, before: 1000, added: 0 });
  });
  it('is no line over time either once the stretch is over and one card ends too early', () => {
    const on = (accountId: string, ...dates: string[]) => dates.map(date => line(date, 'H-E-B #1', -1000, 'Groceries', { accountId }));
    const rows = [...on('one', '2026-11-02', '2026-11-29', '2026-12-04', '2026-12-31'), ...on('two', '2026-11-03', '2026-11-28', '2026-12-10')];
    const isCompared = (lines: Transaction[], today: string) => runningOf(lines, december, 'out', today).some(day => 'before' in day);
    expect(isCompared(rows, '2027-01-01')).toBe(false);
    // on its last day the month still goes on, and the line stays
    expect(isCompared(rows, '2026-12-31')).toBe(true);
    // the next statement of the card brings the line back
    expect(isCompared([...rows, ...on('two', '2027-01-09')], '2027-01-10')).toBe(true);
    // only the time before goes, and the stretch itself stays as it is
    const withoutBefore = runningOf(rows, december, 'out', '2026-12-31').map(({ before: _before, ...day }) => day);
    expect(runningOf(rows, december, 'out', '2027-01-01')).toEqual(withoutBefore);
  });
  it('is a line over time exactly when the numbers on top compare, for every stretch that is over', () => {
    const seen = { yes: 0, no: 0 };
    for (const rows of LIVES) for (const period of PERIODS) for (const month of ['2026-06', '2026-11', '2026-12']) for (const end of ['31', '27', '12']) {
      const stretch = stretchOf(month, period);
      const taken = rows.filter(({ date }) => date <= `${month}-${end}`);
      const compared = Boolean(before(taken, stretch));
      seen[compared ? 'yes' : 'no']++;
      for (const follow of FOLLOW) expect(runningOf(taken, stretch, follow, LATER).some(day => 'before' in day)).toBe(compared);
    }
    expect(Math.min(seen.yes, seen.no)).toBeGreaterThan(20);
  });
});

describe('over time and day by day, up to today', () => {
  const december = stretchOf('2026-12', 'month');
  const rows = [line('2026-12-01', 'BROOKSIDE APTS', -145000, 'Housing'), line('2026-12-10', 'H-E-B #1', -4000, 'Groceries')];

  it('stops with today, and the days to come are there without a number', () => {
    const days = runningOf(rows, december, 'out', '2026-12-12');
    expect(days).toHaveLength(31);
    expect(days[11]).toEqual({ day: '2026-12-12', total: 149000, added: 0 });
    expect(days[12]).toEqual({ day: '2026-12-13', added: 0 });
    expect(daysOf(rows, december, '2026-12-12').at(-1)?.day).toBe('2026-12-12');
  });
  it('goes on to a line that the bank dated ahead, so the last number is the one on top', () => {
    const ahead = [...rows, line('2026-12-14', 'TARGET 1', -700, 'Shopping')];
    const known = runningOf(ahead, december, 'out', '2026-12-12').filter(({ total }) => total !== undefined);
    expect(known.at(-1)).toEqual({ day: '2026-12-14', total: 149700, added: 700 });
    expect(daysOf(ahead, december, '2026-12-12')).toHaveLength(14);
  });
  it('has nothing for a time that has not come yet', () => {
    const later = stretchOf('2027-03', 'month');
    expect(daysOf(rows, later, '2026-12-12')).toEqual([]);
    expect(runningOf(rows, later, 'out', '2026-12-12').every(day => day.total === undefined && day.added === 0)).toBe(true);
  });
  it('begins with the first line, because nobody knows the days before it', () => {
    const late = [line('2026-10-05', 'H-E-B #1', -4000, 'Groceries'), line('2026-12-10', 'H-E-B #1', -500, 'Groceries')];
    const year = stretchOf('2026-12', 'year');
    expect(linesBegin(late, year)).toBe('2026-10-05');
    const days = daysOf(late, year, '2026-12-31');
    expect([days.length, days[0]?.day, days.at(-1)?.day]).toEqual([88, '2026-10-05', '2026-12-31']);
    // the steps stay, with nothing in them
    expect(stepsOf(late, year).map(({ out }) => out)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 4000, 0, 500]);
    // a quiet day after the first line is a day without spending
    expect(linesBegin(late, december)).toBeUndefined();
    expect(daysOf(late, december, '2026-12-31')[0]).toEqual({ day: '2026-12-01', out: 0, count: 0, level: 0 });
    expect(linesBegin(late, stretchOf('2026-09', 'month'))).toBeUndefined();
  });
  it('begins with the oldest of all accounts that have a line in the stretch', () => {
    const on = (date: string, accountId: string) => line(date, 'H-E-B #1', -1000, 'Groceries', { accountId });
    const quarter = stretchOf('2026-12', '3m');
    expect(linesBegin([on('2026-12-05', 'card'), on('2026-11-05', 'checking')], quarter)).toBe('2026-11-05');
    expect(linesBegin([on('2026-12-05', 'card'), on('2026-11-05', 'checking'), on('2026-02-05', 'checking')], quarter)).toBeUndefined();
    // one that has no line here says nothing about this time
    expect(linesBegin([on('2026-12-05', 'card'), on('2026-02-05', 'closed')], quarter)).toBe('2026-12-05');
    expect(linesBegin([on('2026-10-01', 'card')], quarter)).toBeUndefined();
    expect(linesBegin([], quarter)).toBeUndefined();
  });
  it('makes the biggest day the darkest, and never a day with nothing', () => {
    const level = (amounts: number[]) => daysOf(amounts.flatMap((cents, index) => (cents ? [line(dayOf(numberOf('2026-12-01') + index), 'H-E-B #1', -cents, 'Groceries')] : [])), december, '2026-12-31')
      .slice(0, amounts.length).map(day => day.level);
    expect(level([500])).toEqual([4]);
    expect(level([500, 0, 145000])).toEqual([1, 0, 4]);
    expect(level([300, 300, 300])).toEqual([4, 4, 4]);
    expect(level([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100])).toEqual([2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4]);
    // each step ends exactly at a 16th, a quarter and 9 of 16 parts
    expect(level([1600, 100, 101, 400, 401, 900, 901])).toEqual([4, 1, 2, 2, 3, 3, 4]);
    // a day six times smaller than the rent is not as dark as the rent, even when it is among the biggest days
    expect(level([145000, 0, 25270, 151400, 900])).toEqual([4, 0, 2, 4, 1]);
  });
  it('never makes a day paler than one on which less went out, and a day below half of the biggest is never the darkest', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { rows } = madeUpAccount(seed, '2025-03-01', '2026-12-31', { known: 0.8 });
      for (const period of ['month', '3m', '6m', 'year'] as const) {
        const days = daysOf(rows, stretchOf('2026-12', period), LATER).sort((a, b) => a.out - b.out);
        const most = days.at(-1)!;
        expect(most.level).toBe(4);
        days.forEach(({ out, level: dark }, index) => {
          expect(dark).toBeGreaterThanOrEqual(days[index - 1]?.level ?? 0);
          expect(dark > 0).toBe(out > 0);
          if (out * 2 < most.out) expect(dark).toBeLessThan(4);
        });
      }
    }
  });
  it('takes what came back off its day, also below zero', () => {
    const back = [
      line('2026-12-01', 'HARBOR OUTFITTERS', -12000, 'Shopping'), line('2026-12-05', 'H-E-B #1', -14909, 'Groceries'),
      line('2026-12-05', 'HARBOR OUTFITTERS REFUND', 5900, 'Shopping'), line('2026-12-06', 'HARBOR OUTFITTERS REFUND', 100, 'Shopping')
    ];
    expect(daysOf(back, december, '2026-12-31').slice(4, 6)).toEqual([{ day: '2026-12-05', out: 9009, count: 1, level: 4 }, { day: '2026-12-06', out: -100, count: 0, level: 0 }]);
  });
  it('keeps a big purchase on its day when even more came back in that category', () => {
    const laptops = [line('2026-12-05', 'BEST BUY 1', -200000, 'Shopping'), line('2026-12-24', 'BEST BUY 1 REFUND', 250000, 'Shopping')];
    expect(stretchSum(laptops, december)).toMatchObject({ in: 50000, out: 0 });
    const days = daysOf(laptops, december, '2026-12-31');
    expect(days.filter(({ out }) => out)).toEqual([{ day: '2026-12-05', out: 200000, count: 1, level: 4 }, { day: '2026-12-24', out: -250000, count: 0, level: 0 }]);
  });
});

it('gives empty charts and no crash when a stretch has no line', () => {
  const far = [line('2024-01-02', 'H-E-B #1', -1000, 'Groceries')];
  for (const rows of [[], far]) for (const period of PERIODS) {
    const stretch = stretchOf('2026-12', period);
    expect(stretchSum(rows, stretch)).toEqual({ in: 0, out: 0, left: 0 });
    expect(partsOf(rows, stretch)).toEqual([]);
    expect(flowOf(rows, stretch)).toEqual({ total: 0, sources: [], uses: [] });
    expect(stepsOf(rows, stretch).every(step => !step.in && !step.out && !step.left)).toBe(true);
    expect(runningOf(rows, stretch, 'left', LATER).every(({ total, before }) => total === 0 && before === undefined)).toBe(true);
    expect(daysOf(rows, stretch, LATER).every(({ out, count, level }) => !out && !count && !level)).toBe(true);
  }
});

it('leaves moves between own accounts out of every chart', () => {
  const rows = [line('2026-12-02', 'Online Transfer to SAV ...4821', -30000, 'Transfer'), line('2026-12-03', 'Payment to Chase card ending in 7730', -50000, 'Transfer')];
  const stretch = stretchOf('2026-12', '3m');
  expect(stretchSum(rows, stretch)).toEqual({ in: 0, out: 0, left: 0 });
  expect([partsOf(rows, stretch), flowOf(rows, stretch).total, daysOf(rows, stretch, LATER).some(({ out, count }) => out || count)]).toEqual([[], 0, false]);
});

it('does not change the lines it gets and does not mind their order', () => {
  const rows = hard(21);
  const mixed = [...rows].sort((a, b) => (a.description < b.description ? -1 : 1));
  const stretch = stretchOf(monthOf('2026-12-31'), '6m');
  for (const count of [stretchSum, partsOf, stepsOf, flowOf]) expect(count(mixed.map(row => Object.freeze({ ...row })), stretch)).toEqual(count(rows, stretch));
});
