import { describe, expect, it } from 'vitest';
import type { Category, Series, Transaction } from '../types';
import { dayOf, monthPlus, numberOf, onDay } from './days';
import { dice, line, madeUpAccount } from './madeUp.test.help';
import { merchantKey } from './merchant';
import { everySeries, findSeries } from './series';

const each = (dates: string[], text: string, amounts: number | number[], category?: Category, more: Partial<Transaction> = {}): Transaction[] =>
  dates.map((date, index) => line(date, text, Array.isArray(amounts) ? amounts[index % amounts.length]! : amounts, category, more));
const months = (from: string, count: number, day: number, every = 1): string[] =>
  Array.from({ length: count }, (_, index) => dayOf(onDay(monthPlus(from, index * every), day)));
const steps = (from: string, count: number, every: number): string[] => Array.from({ length: count }, (_, index) => dayOf(numberOf(from) + index * every));
const only = (found: Series[]): Series => {
  expect(found.map(series => `${series.name} ${series.rhythm}`)).toHaveLength(1);
  return found[0]!;
};

describe('charges that come back', () => {
  it('finds a subscription, with its next day', () => {
    const rows = each(months('2026-07', 6, 14), 'NETFLIX.COM 866-579-7172 CA', -1549, 'Subscriptions', { company: 'Netflix' });
    expect(only(findSeries(rows, '2026-12-31'))).toEqual({
      key: 'NETFLIX', name: 'Netflix', company: 'Netflix', rhythm: 'monthly', amount: -1549, varies: false, category: 'Subscriptions',
      rowIds: rows.map(row => row.id), last: '2026-12-14', next: '2027-01-14', sure: true
    });
  });
  it('finds rent that a weekend and a holiday move, and the end of the month', () => {
    // the first of August and of November are on a weekend
    const rent = each(['2026-07-01', '2026-08-03', '2026-09-01', '2026-10-01', '2026-11-02', '2026-12-01'], 'BROOKSIDE APTS WEB PMTS', -145000, 'Housing');
    expect(only(findSeries(rent, '2026-12-20'))).toMatchObject({ rhythm: 'monthly', next: '2027-01-01', sure: true });
    const last = each(['2026-08-31', '2026-09-30', '2026-10-30', '2026-11-30', '2026-12-31'], 'BROOKSIDE APTS WEB PMTS', -145000, 'Housing');
    expect(only(findSeries(last, '2027-01-02'))).toMatchObject({ next: '2027-01-31', sure: true });
    const february = each(['2026-11-30', '2026-12-31', '2027-01-29', '2027-02-26'], 'BROOKSIDE APTS WEB PMTS', -145000, 'Housing');
    expect(only(findSeries(february, '2027-03-01'))).toMatchObject({ next: '2027-03-31' });
  });
  it('knows that a power bill varies', () => {
    const rows = each(months('2026-05', 8, 18), 'CITY POWER AND LIGHT UTIL PYMT', [-9120, -11875, -14310, -15102, -12250, -9480, -8800, -10110], 'Bills & Utilities');
    expect(only(findSeries(rows, '2026-12-31'))).toMatchObject({ varies: true, amount: -10110, rhythm: 'monthly', sure: true });
  });
  it('believes the words of the bank more than a guessed category', () => {
    const bill = (text: string, category?: Category) => findSeries(each(months('2026-10', 3, 20), text, [-8412, -9745, -13108], category), '2026-12-31');
    for (const text of ['CEDAR VALLEY ELECTRIC BILL PMT PPD ID: 0000024680', 'External Withdrawal CEDAR VALLEY - BILLPAY', 'CEDAR VALLEY UTIL PYMT', 'CEDAR VALLEY DES:AUTOPAY ID:123 INDN:JANE DOE CO ID:123456 PPD']) {
      for (const category of ['Home', 'Services', 'Shopping', undefined] as const) expect(only(bill(text, category)), `${text} ${category}`).toMatchObject({ rhythm: 'monthly', varies: true, sure: true });
    }
    // no word says bill: without a category the even days are enough for a quiet one, with a category like these they are not
    expect(only(bill('CEDAR VALLEY AUSTIN TX'))).toMatchObject({ varies: true, sure: false });
    for (const category of ['Home', 'Services', 'Health', 'Shopping'] as const) expect(bill('CEDAR VALLEY AUSTIN TX', category)).toEqual([]);
  });
  it('reads the words of the bank also in the second text of a line', () => {
    const rows = each(months('2026-10', 3, 20), 'CEDAR VALLEY', [-8412, -9745, -13108], 'Home', { memo: 'ONLINE BILL PAYMENT' });
    expect(only(findSeries(rows, '2026-12-31'))).toMatchObject({ varies: true, sure: true });
  });
  it('wants even months from a bill, whatever the bank calls it', () => {
    const uneven = each(['2026-10-02', '2026-10-24', '2026-12-19'], 'CEDAR VALLEY ELECTRIC BILL PMT', [-8412, -9745, -13108], 'Home');
    expect(findSeries(uneven, '2026-12-31')).toEqual([]);
    expect(findSeries(each(months('2026-11', 2, 20), 'CEDAR VALLEY ELECTRIC BILL PMT', [-8412, -9745], 'Home'), '2026-12-31')).toEqual([]);
    const shop = each(['2026-10-20', '2026-11-20', '2026-12-20', '2026-12-28'], 'CEDAR VALLEY AUSTIN TX', [-8412, -9745, -13108, -2200]);
    expect(findSeries(shop, '2026-12-31')).toEqual([]);
  });
  it('keeps a subscription in one piece when its price goes up', () => {
    const rows = each(months('2026-01', 12, 5), 'NETFLIX.COM', [...Array(8).fill(-1549), ...Array(4).fill(-1799)], 'Subscriptions');
    expect(only(findSeries(rows, '2026-12-31'))).toMatchObject({ amount: -1799, varies: false, sure: true });
  });
  it.each([
    ['weekly', steps('2026-10-02', 12, 7), '2026-12-20', '2026-12-25'], ['every two weeks', steps('2026-10-02', 6, 14), '2026-12-20', '2026-12-25'],
    ['every three months', months('2025-10', 5, 20, 3), '2026-12-20', '2027-01-20'], ['yearly', months('2024-03', 3, 9, 12), '2026-12-20', '2027-03-09']
  ])('knows the rhythm %s', (rhythm, dates, today, next) => {
    // a second line of the same account shows that the file goes on until today
    const rows = [...each(dates, 'STARLITE LESSONS', -4000, 'Education'), line(today, 'H-E-B #12 AUSTIN TX', -5210, 'Groceries')];
    expect(only(findSeries(rows, today))).toMatchObject({ rhythm, next, sure: true });
  });
  it('says less loudly what has only two payments or uneven days', () => {
    expect(only(findSeries(each(months('2026-11', 2, 14), 'STATE FARM INSURANCE', -11840, 'Insurance'), '2026-12-31')).sure).toBe(false);
    const uneven = each(['2026-08-03', '2026-09-05', '2026-10-02', '2026-11-05', '2026-12-08'], 'PLANET FIT CLUB FEES', -2499, 'Subscriptions');
    expect(only(findSeries(uneven, '2026-12-31')).sure).toBe(false);
  });
  it('is not disturbed by a payment that was taken twice, or by a month without a file', () => {
    const dates = months('2026-07', 6, 14);
    const rows = each(dates, 'NETFLIX.COM', -1549, 'Subscriptions');
    expect(only(findSeries([...rows, line('2026-10-14', 'NETFLIX.COM', -1549, 'Subscriptions')], '2026-12-31')).rowIds).toHaveLength(6);
    expect(only(findSeries(rows.filter(row => row.date !== '2026-09-14'), '2026-12-31'))).toMatchObject({ rhythm: 'monthly', sure: false });
  });
  it('finds two charges of one company, each with a key of its own', () => {
    const rows = [...each(months('2026-07', 6, 3), 'APPLE.COM/BILL 866-712-7753 CA', -99, 'Subscriptions'), ...each(months('2026-08', 5, 21), 'APPLE.COM/BILL 866-712-7753 CA', -1099, 'Subscriptions'),
      line('2026-10-11', 'APPLE.COM/BILL 866-712-7753 CA', -499, 'Subscriptions')];
    const found = findSeries(rows, '2026-12-31').sort((a, b) => b.amount - a.amount);
    expect(found.map(series => [series.key, series.amount, series.rowIds.length])).toEqual([['APPLECOMBILL', -99, 6], ['APPLECOMBILL 1099', -1099, 5]]);
  });
  it('finds a membership between many other purchases at the same company, also when its price changes', () => {
    const roll = dice(4);
    const rows = [...each(months('2026-01', 12, 9), 'AMAZON PRIME*7Q5PGGFU2', [...Array(7).fill(-1499), ...Array(5).fill(-1699)], 'Shopping', { company: 'Amazon' }),
      ...Array.from({ length: 60 }, () => line(dayOf(numberOf('2026-01-01') + roll.whole(0, 360)), 'AMZN Mktp US*2X3AB45C0', -roll.whole(700, 9000), 'Shopping', { company: 'Amazon' }))];
    const found = only(findSeries(rows, '2026-12-31'));
    expect(found).toMatchObject({ amount: -1699, rhythm: 'monthly' });
    expect(found.rowIds).toHaveLength(12);
  });
  it('finds rent that goes to a person, but not the dinners shared with a friend', () => {
    const rent = each(months('2026-08', 5, 1), 'Zelle payment to Katherine Walker 1TE0XYZ', -90000, 'Transfer');
    expect(only(findSeries(rent, '2026-12-20'))).toMatchObject({ key: 'PERSON KATHERINE WALKER', name: 'Katherine Walker' });
    const friend = each(['2026-08-02', '2026-08-29', '2026-10-01', '2026-11-04', '2026-12-01'], 'VENMO *OMAR VELBY', [-2150, -3400, -1800, -4000, -2600], 'Transfer');
    expect(findSeries(friend, '2026-12-20')).toEqual([]);
  });
  it('finds one subscription that two people pay from two accounts', () => {
    const rows = [...each(months('2026-07', 6, 3), 'SPOTIFY USA', -1199, 'Subscriptions'), ...each(months('2026-07', 6, 12), 'SPOTIFY USA', -1199, 'Subscriptions', { accountId: 'b' })];
    const found = findSeries(rows, '2026-12-31');
    expect(found).toHaveLength(2);
    expect(new Set(found.map(series => series.key)).size).toBe(2);
  });
});

describe('incomes that come back', () => {
  it('finds a salary every two weeks, also when a holiday moves it and the hours change', () => {
    const dates = ['2026-09-04', '2026-09-18', '2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-25', '2026-12-11'];
    const rows = each(dates, 'ACME ROBOTICS DES:PAYROLL ID:123 INDN:JANE DOE CO ID:123456 PPD', [231450, 228010, 231450, 240100], 'Income');
    expect(only(findSeries(rows, '2026-12-20'))).toMatchObject({ rhythm: 'every two weeks', next: '2026-12-25', name: 'Acme Robotics', sure: true });
    expect(only(findSeries(rows, '2026-12-20')).amount).toBeGreaterThan(0);
  });
  it('finds a salary on the 15th and on the last day of the month', () => {
    const dates = ['2026-08-14', '2026-08-31', '2026-09-15', '2026-09-30', '2026-10-15', '2026-10-30', '2026-11-13', '2026-11-30', '2026-12-15'];
    expect(only(findSeries(each(dates, 'ACME ROBOTICS PAYROLL', 198700, 'Income'), '2026-12-20'))).toMatchObject({ rhythm: 'every two weeks', next: '2026-12-31', sure: true });
  });
  it('does not take money back from a shop or interest for an income', () => {
    expect(findSeries(each(months('2026-07', 6, 14), 'TARGET 1234 AUSTIN TX REFUND', 2500, 'Shopping'), '2026-12-31')).toEqual([]);
    expect(findSeries(each(months('2026-07', 6, 30), 'Interest Paid', [12, 14, 13], 'Income'), '2026-12-31')).toEqual([]);
  });
});

describe('what does not come back', () => {
  const nothing = (rows: Transaction[], today = '2026-12-31') => expect(findSeries(rows, today)).toEqual([]);
  it('leaves out weekly groceries, fuel for a round amount, and coffee', () => {
    nothing(each(steps('2026-07-04', 26, 7), 'H-E-B #123 AUSTIN TX', [-10412, -9875, -13120, -8800, -12004], 'Groceries'));
    nothing(each(steps('2026-07-03', 26, 7), 'SHELL OIL 57444212345 AUSTIN TX', -4000, 'Transport'));
    nothing(each(steps('2026-10-01', 90, 1), 'BLUE KETTLE COFFEE AUSTIN TX', -575, 'Restaurants'));
    nothing(each(steps('2026-10-02', 13, 7), 'BLUE KETTLE COFFEE AUSTIN TX', -575, 'Restaurants'));
    nothing(each(steps('2026-07-04', 26, 7), 'H-E-B #123 AUSTIN TX', [-10412, -9875, -13120, -8800, -12004]));
  });
  it('leaves out a monthly shopping trip and a haircut every few weeks', () => {
    nothing(each(months('2026-01', 12, 6), 'COSTCO WHSE #0412 AUSTIN TX', [-21044, -18790, -25310, -19955], 'Groceries'));
    nothing(each(['2026-06-02', '2026-07-08', '2026-08-04', '2026-09-15', '2026-10-13', '2026-11-24'], 'SQ *CORNER BARBER AUSTIN TX', -3500, 'Personal Care & Fitness'));
  });
  it('leaves out cash, checks, own transfers, card payments and lines without a name', () => {
    for (const [text, category] of [['ATM WITHDRAWAL 1234', 'Cash & ATM'], ['CHECK 1201', 'Unclear'], ['Online Transfer to SAV ...1234', 'Transfer'], ['PAYMENT THANK YOU', 'Transfer'], ['DEPOSIT 123456', 'Unclear'], ['VENMO PAYMENT 1234567890', 'Transfer']] as const) {
      nothing(each(months('2026-07', 6, 14), text, -20000, category));
    }
  });
  it('leaves out what has clearly stopped, and keeps what is only a little late', () => {
    const gym = each(months('2026-01', 6, 17), 'PLANET FIT CLUB FEES', -2499, 'Subscriptions');
    const goesOn = line('2026-12-30', 'H-E-B #12 AUSTIN TX', -5210, 'Groceries');
    nothing([...gym, goesOn]);
    expect(everySeries([...gym, goesOn], '2026-12-31')).toMatchObject([{ stopped: true, last: '2026-06-17' }]);
    const late = [...each(months('2026-07', 5, 28), 'PLANET FIT CLUB FEES', -2499, 'Subscriptions'), goesOn];
    expect(only(findSeries(late, '2026-12-30')).next).toBe('2026-12-28');
  });
  it('does not call a series over only because the last file is some weeks old', () => {
    const rows = each(months('2026-05', 6, 14), 'NETFLIX.COM', -1549, 'Subscriptions');
    expect(only(findSeries(rows, '2026-12-20')).next).toBe('2027-01-14');
    nothing(rows, '2027-06-20');
  });
  it('gives nothing for nothing', () => {
    nothing([]);
    nothing([line('2026-12-01', 'NETFLIX.COM', -1549, 'Subscriptions')]);
    nothing(each(months('2026-07', 6, 14), 'NETFLIX.COM', 0, 'Subscriptions'));
  });
});

describe('whole made-up accounts', () => {
  const judge = (seed: number, from: string, known: number) => {
    const made = madeUpAccount(seed, from, '2026-12-31', { known });
    const owner = new Map(made.planned.flatMap(plan => plan.rowIds.map(id => [id, plan] as const)));
    const found = findSeries(made.rows, '2026-12-31');
    const right = new Set(found.map(series => owner.get(series.rowIds[0]!)?.name).filter(Boolean));
    const wanted = made.planned.filter(plan => !plan.over && plan.rowIds.length > 2);
    return { wrong: found.filter(series => !owner.has(series.rowIds[0]!) || owner.get(series.rowIds[0]!)!.over), missed: wanted.filter(plan => !right.has(plan.name)), wanted };
  };
  it('finds every series of three years and calls nothing else one', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { wrong, missed, wanted } = judge(seed, '2024-01-01', 1);
      expect(wanted.length).toBeGreaterThan(8);
      expect(wrong.map(series => series.name)).toEqual([]);
      expect(missed.map(plan => plan.name)).toEqual([]);
    }
  });
  it('stays careful when a file has only half a year and one line in five has no category', () => {
    let [wrong, loud, missed] = [0, 0, 0];
    for (let seed = 1; seed <= 12; seed++) {
      const result = judge(seed, '2026-07-01', 0.8);
      wrong += result.wrong.length;
      loud += result.wrong.filter(series => series.sure).length;
      missed += result.missed.length;
    }
    expect({ missed, loud }).toEqual({ missed: 0, loud: 0 });
    expect(wrong).toBeLessThanOrEqual(2);
  });
  it('does not depend on the order of the lines', () => {
    const { rows } = madeUpAccount(3, '2026-01-01', '2026-12-31');
    const plain = (list: Series[]) => list.map(({ key, next, amount, rowIds }) => [key, next, amount, [...rowIds].sort()]).sort();
    expect(plain(findSeries([...rows].reverse(), '2026-12-31'))).toEqual(plain(findSeries(rows, '2026-12-31')));
  });
});

it('gives the series of a merchant the key of its lines', () => {
  const rows = each(months('2026-07', 6, 14), 'SQ *STARLITE LANES LEAGUE', -4500, 'Subscriptions');
  expect(only(findSeries(rows, '2026-12-31')).key).toBe(merchantKey('STARLITE LANES LEAGUE AUSTIN TX'));
});
