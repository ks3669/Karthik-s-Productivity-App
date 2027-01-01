import { describe, expect, it } from 'vitest';
import type { Category, Transaction } from '../types';
import { monthPlus } from './days';
import { findFees } from './fees';
import { line, madeUpAccount } from './madeUp.test.help';
import { findNewCharges } from './newCharges';
import { findPrices } from './prices';
import { findSeries } from './series';

const TODAY = '2027-01-02';
type More = Partial<Transaction>;

/** One payment in each month, the last one in December 2026. */
function monthly(name: string, day: number, amounts: number[], category?: Category, more: More = {}): Transaction[] {
  return amounts.map((amount, at) => line(`${monthPlus('2026-12', at + 1 - amounts.length)}-${String(day).padStart(2, '0')}`, name, amount, category, more));
}
/** What else is on the account: the statement begins with the first of these lines and ends with the last. */
const around = (from = '2026-06-01', to = '2026-12-31', more: More = {}): Transaction[] =>
  [line(from, 'H-E-B #388 AUSTIN TX', -5066, 'Groceries', more), line(to, 'TRADER JOE S #452 AUSTIN TX', -9642, 'Groceries', more)];
const netflix = (...amounts: number[]) => monthly('NETFLIX.COM', 12, amounts, 'Subscriptions');

const prices = (rows: Transaction[], today = TODAY, everywhere = rows) => findPrices(rows, findSeries(rows, today), today, everywhere);
const fresh = (rows: Transaction[], today = TODAY, everywhere = rows) => findNewCharges(rows, findSeries(rows, today), today, everywhere);
const ids = (rows: Transaction[]) => rows.map(({ id }) => id);
const fine = (rows: Transaction[], marked: string[], what: NonNullable<Transaction['fine']>[number]) =>
  rows.map(row => (marked.includes(row.id) ? { ...row, fine: [what] } : row));

describe('a price that went up', () => {
  it('is told with the old price, its last day, and what it adds up to in a year', () => {
    const rows = netflix(-1549, -1549, -1799);
    expect(prices([...around(), ...rows])).toEqual([{
      is: 'higher', key: 'NETFLIX', rhythm: 'monthly', now: 1799, was: 1549, wasOn: '2026-11-12', since: '2026-12-12', moreAYear: 3000,
      rowIds: ids(rows), newIds: [rows[2]!.id]
    }]);
  });

  it('counts a year by the rhythm of the charge', () => {
    const quarters = ['2026-03-20', '2026-06-20', '2026-09-20', '2026-12-20'].map((day, at) => line(day, 'WATER DISTRICT UTIL PYMT', at < 2 ? -7000 : -8000, 'Bills & Utilities'));
    expect(prices(quarters)).toMatchObject([{ rhythm: 'every three months', moreAYear: 4000, wasOn: '2026-06-20' }]);
    const weeks = ['2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11', '2026-12-18', '2026-12-25'].map((day, at) => line(day, 'PAPER ROUTE RECURRING', at < 4 ? -500 : -600, 'Subscriptions'));
    expect(prices(weeks)).toMatchObject([{ rhythm: 'weekly', moreAYear: 5200 }]);
  });

  it('is not one that went down, and not an offer after which the old price is back', () => {
    expect(prices([...around(), ...netflix(-1799, -1799, -1799, -1549)])).toEqual([]);
    expect(prices([...around(), ...netflix(-1549, -1549, -1549, -1549, -1549, -999, -999, -1549)])).toEqual([]);
  });

  it('is not one odd month', () => {
    expect(prices([...around(), ...netflix(-1549, -1549, -1549, -1549, -1799, -1549)])).toEqual([]);
    expect(prices([...around(), ...netflix(-1549, -1549, -1549, -1549, -1549, -1799, -1549, -1549)])).toEqual([]);
    // three times as much is no price, until it has come twice
    expect(prices([...around(), ...netflix(-1549, -1549, -1549, -1549, -4647)])).toEqual([]);
    expect(prices([...around('2026-07-01'), ...netflix(-1549, -1549, -1549, -1549, -4647, -4647)])).toMatchObject([{ is: 'higher', now: 4647, was: 1549 }]);
  });

  it('is not a tax or a surcharge that moves the amount a little', () => {
    const phone = (...amounts: number[]) => prices([...around(), ...monthly('VERIZON WIRELESS PAYMENTS', 23, amounts, 'Bills & Utilities')]);
    expect(phone(-6500, -6500, -6549, -6549)).toEqual([]);
    expect(phone(-6500, -6500, -6612, -6612)).toEqual([]);
    expect(phone(-15000, -15000, -15250, -15250)).toEqual([]);
    expect(phone(-15000, -15000, -15400, -15400)).toMatchObject([{ moreAYear: 4800 }]);
    expect(prices([...around(), ...netflix(-1549, -1549, -1598)])).toEqual([]);
    expect(prices([...around(), ...netflix(-1549, -1549, -1599)])).toMatchObject([{ moreAYear: 600 }]);
  });

  it('is still found when a tax moves it by some cents after that', () => {
    const rows = netflix(-1549, -1549, -1549, -1549, -1549, -1549, -1799, -1801);
    expect(prices([...around(), ...rows])).toMatchObject([{ now: 1801, was: 1549, since: '2026-11-12', newIds: ids(rows.slice(6)) }]);
  });

  it('is not a first month that was only a part of one', () => {
    const phone = (dates: string[], amounts: number[]) => dates.map((day, at) => line(day, 'VERIZON WIRELESS PAYMENTS', amounts[at]!, 'Bills & Utilities'));
    expect(prices([...around(), ...phone(['2026-10-03', '2026-11-01', '2026-12-01'], [-6067, -6500, -6500])])).toEqual([]);
    expect(prices([...around(), ...phone(['2026-10-23', '2026-11-23', '2026-12-23'], [-2600, -6500, -6500])])).toEqual([]);
    expect(prices([...around(), ...phone(['2026-10-23', '2026-11-01', '2026-12-01'], [-1950, -6500, -6500])])).toEqual([]);
  });

  it('is not a charge that comes once a year', () => {
    const yearly = ['2024-12-09', '2025-12-09', '2026-12-09'].map((day, at) => line(day, 'NAMEHAVEN DOMAINS', at < 2 ? -1998 : -2498, 'Subscriptions'));
    expect(findSeries(yearly, TODAY)).toHaveLength(1);
    expect(prices(yearly)).toEqual([]);
  });

  it('is not one whose money came back, all of it or only what was too much', () => {
    const rows = [...around(), ...netflix(-1549, -1549, -1799)];
    const back = (amount: number, date = '2026-12-15') => line(date, 'NETFLIX.COM REFUND', amount, 'Subscriptions');
    expect(prices([...rows, back(1799)])).toEqual([]);
    expect(prices([...rows, back(250)])).toEqual([]);
    expect(prices([...rows, back(999)])).toHaveLength(1);
    expect(prices([...rows, back(1799, '2026-12-01')])).toHaveLength(1);
  });

  it('is not one of a charge that has ended', () => {
    const rows = [...around('2026-03-01'), ...netflix(-1549, -1549, -1549, -1799, -1799).map(row => ({ ...row, date: `${monthPlus(row.date.slice(0, 7), -4)}-12` }))];
    expect(prices(rows, '2026-08-20')).toHaveLength(1);
    expect(prices(rows)).toEqual([]);
  });

  it('is nothing that a person gets, that the bank takes, that comes in, or that changes every month', () => {
    const none = (rows: Transaction[]) => expect(prices([...around(), ...rows])).toEqual([]);
    none(monthly('Zelle payment to Katherine Walker 1TE0XYZ', 1, [-120000, -120000, -130000], 'Housing'));
    none(monthly('MONTHLY SERVICE FEE', 28, [-1200, -1200, -1500], 'Fees & Interest'));
    none(monthly('ACME ROBOTICS PAYROLL', 15, [231450, 231450, 251450], 'Income'));
    none(monthly('CEDAR VALLEY ELECTRIC BILL PMT', 20, [-8412, -9745, -13108], 'Bills & Utilities'));
  });

  it('stays quiet once it is fine, and the next rise is asked again', () => {
    const rows = [...around('2026-01-01'), ...netflix(-1549, -1549, -1549, -1549, -1549, -1549, -1799)];
    const said = fine(rows, prices(rows)[0]!.newIds, 'price');
    expect(prices(said)).toEqual([]);
    const later = (amount: number) => prices([...said, line('2027-01-12', 'NETFLIX.COM', amount, 'Subscriptions'), line('2027-01-31', 'H-E-B', -900, 'Groceries')], '2027-02-01');
    expect(later(-1799)).toEqual([]);
    expect(later(-1999)).toMatchObject([{ now: 1999, was: 1799, wasOn: '2026-12-12', since: '2027-01-12' }]);
  });

  it('needs the mark on its first line only, also when a statement from before is taken in later', () => {
    const rows = [...around('2026-01-01'), ...netflix(-1549, -1549, -1549, -1799, -1799, -1799)];
    const { newIds } = prices(rows)[0]!;
    expect(newIds).toHaveLength(3);
    expect(prices(fine(rows, newIds.slice(0, 1), 'price'))).toEqual([]);
    // October was missing when it was marked, so the first line with the new price was the one of November.
    expect(prices(fine(rows, newIds.slice(1, 2), 'price'))).toEqual([]);
  });
});

describe('the full price after a cheap start', () => {
  const cloud = (amounts: number[], category: Category = 'Subscriptions') => monthly('CLOUD NINE STORAGE', 14, amounts, category);

  it('is told with the day it began and the day the full price came', () => {
    const rows = cloud([-99, -999]);
    expect(prices([...around('2026-10-01'), ...rows])).toEqual([{
      is: 'full', key: 'CLOUDNINESTORA', rhythm: 'monthly', now: 999, was: 99, wasOn: '2026-11-14', since: '2026-12-14', moreAYear: 10800, rowIds: ids(rows), newIds: [rows[1]!.id]
    }]);
    expect(prices([...around(), ...cloud([-99, -999, -999])])).toMatchObject([{ is: 'full', wasOn: '2026-10-14', since: '2026-11-14' }]);
    expect(prices([...around(), ...cloud([-500, -500, -500, -1299, -1299])])).toMatchObject([{ is: 'full', wasOn: '2026-08-14', since: '2026-11-14' }]);
  });

  it('is only the old price when the statement begins later than the charge may have', () => {
    expect(prices([...around('2026-10-20'), ...cloud([-99, -999])])).toEqual([]);
    expect(prices([...around('2026-08-20'), ...cloud([-500, -500, -1299, -1299])])).toMatchObject([{ is: 'higher', was: 500, wasOn: '2026-10-14' }]);
  });

  it('is not said about two payments that are no subscription, or not a month apart', () => {
    const none = (rows: Transaction[]) => expect(prices([...around(), ...rows])).toEqual([]);
    none(cloud([-99, -999], 'Shopping'));
    none([line('2026-11-14', 'CLOUD NINE STORAGE', -99, 'Subscriptions'), line('2026-12-20', 'CLOUD NINE STORAGE', -999, 'Subscriptions')]);
    none([...cloud([-99, -999]), line('2026-12-20', 'CLOUD NINE STORAGE', -2999, 'Subscriptions')]);
    none(cloud([-799, -999]));
    none(cloud([-999, -99]));
  });

  it('is also found for an app that nobody knows, by its prices', () => {
    const app = (amounts: number[], category?: Category) => prices([...around(), ...monthly('LUMEN PHOTO EDITOR', 14, amounts, category)]);
    for (const category of ['Services', 'Unclear', undefined] as const) expect(app([-99, -999], category)).toMatchObject([{ is: 'full', now: 999, was: 99 }]);
    expect(app([-100, -2999], 'Services')).toHaveLength(1);
    expect(app([-100, -2999, -2999], 'Services')).toHaveLength(1);
    // somebody who came twice, and two things from a shop
    expect(app([-4000, -12000], 'Services')).toEqual([]);
    expect(app([-400, -1200], 'Services')).toEqual([]);
    expect(app([-1299, -2999])).toEqual([]);
  });

  it('is not a first month that was only a part of one', () => {
    // ten of thirty days of 12.99
    expect(prices([...around(), ...cloud([-433, -1299])])).toEqual([]);
    expect(prices([...around(), ...cloud([-433, -1299, -1299])])).toEqual([]);
    const gym = monthly('IRONWOOD FITNESS CLUB MEMBERSHIP', 5, [-1166, -3499, -3499], 'Personal Care & Fitness');
    expect(prices([...around(), ...gym])).toEqual([]);
  });

  it('is not one of a subscription that has ended or whose money came back', () => {
    const rows = [...around('2026-05-01'), ...cloud([-99, -999]).map(row => ({ ...row, date: row.date.replace('-11-', '-07-').replace('-12-', '-08-') }))];
    expect(prices(rows, '2026-10-10')).toEqual([]);
    expect(prices(rows.filter(({ date }) => date < '2026-09'), '2026-09-10')).toHaveLength(1);
    expect(prices([...around(), ...cloud([-99, -999]), line('2026-12-16', 'CLOUD NINE STORAGE', 999, 'Subscriptions')])).toEqual([]);
  });

  it('stays quiet once it is fine, and is not called new then', () => {
    const rows = [...around(), ...cloud([-99, -999, -999])];
    const said = fine(rows, prices(rows)[0]!.newIds, 'price');
    expect([prices(said), fresh(rows), fresh(said)]).toEqual([[], [], []]);
  });
});

describe('a new charge that comes back', () => {
  const gym = (...amounts: number[]) => monthly('IRONWOOD FITNESS CLUB MEMBERSHIP', 5, amounts, 'Personal Care & Fitness');

  it('is told with its first day and how often it has come', () => {
    const rows = gym(-3499, -3499);
    expect(fresh([...around('2026-10-01'), ...rows])).toEqual([{
      key: 'IRONWOODFITNES', rhythm: 'monthly', amount: 3499, varies: false, since: '2026-11-05', times: 2, last: '2026-12-05', rowIds: ids(rows)
    }]);
    expect(fresh([...around(), ...gym(-3499, -3499, -3499)])).toMatchObject([{ since: '2026-10-05', times: 3 }]);
    expect(fresh([...around(), ...monthly('CEDAR VALLEY ELECTRIC BILL PMT', 20, [-8412, -9745, -13108], 'Bills & Utilities')])).toMatchObject([{ varies: true, amount: 9745, times: 3 }]);
  });

  it('is not one that has been there for longer', () => {
    expect(fresh([...around('2026-01-01'), ...gym(-3499, -3499, -3499, -3499, -3499)])).toEqual([]);
  });

  it('is not one that only looks new, because the statement begins late', () => {
    const rows = gym(-3499, -3499);
    expect(fresh([...around('2026-10-20'), ...rows])).toEqual([]);
    expect(fresh(rows)).toEqual([]);
    // the statements of August to October are missing
    const before = around('2026-06-01', '2026-07-31', { importId: 'june' });
    expect(fresh([...before, ...around('2026-11-01'), ...rows])).toEqual([]);
    // and here none is missing: one ends where the next one begins
    const files = [...around('2026-08-01', '2026-10-28', { importId: 'autumn' }), ...around('2026-11-02')];
    expect(fresh([...files, ...rows])).toHaveLength(1);
  });

  it('is not one that another account paid before', () => {
    const before = monthly('IRONWOOD FITNESS CLUB MEMBERSHIP', 5, [-3499, -3499, -3499, -3499], 'Personal Care & Fitness', { accountId: 'b' })
      .map(row => ({ ...row, date: `${monthPlus(row.date.slice(0, 7), -2)}-05` }));
    const here = [...around(), ...gym(-3499, -3499)];
    expect(fresh(here)).toHaveLength(1);
    expect(fresh(here, TODAY, [...here, ...before])).toEqual([]);
  });

  it('can have a fee for joining shortly before, and a first month that was only a part', () => {
    const joined = line('2026-11-01', 'IRONWOOD FITNESS CLUB MEMBERSHIP', -5000, 'Personal Care & Fitness');
    expect(fresh([...around(), joined, ...gym(-3499, -3499, -3499).map(row => ({ ...row, date: `${monthPlus(row.date.slice(0, 7), 1)}-05` })), line('2027-01-20', 'H-E-B', -900)], '2027-01-21'))
      .toMatchObject([{ since: '2026-11-05', times: 3 }]);
    expect(fresh([...around(), ...gym(-1166, -3499, -3499)])).toMatchObject([{ amount: 3499, since: '2026-11-05', times: 2 }]);
  });

  it('is not a charge that comes once a year, and not one that has ended or was given back', () => {
    const yearly = ['2025-12-09', '2026-12-09'].map(day => line(day, 'NAMEHAVEN DOMAINS', -1998, 'Subscriptions'));
    expect(fresh([...around('2024-01-01'), ...yearly])).toEqual([]);
    const ended = gym(-3499, -3499).map(row => ({ ...row, date: row.date.replace('-11-', '-08-').replace('-12-', '-09-') }));
    expect(fresh([...around(), ...ended])).toEqual([]);
    expect(fresh([...around(), ...gym(-3499, -3499), line('2026-12-09', 'IRONWOOD FITNESS CLUB MEMBERSHIP', 3499, 'Personal Care & Fitness')])).toEqual([]);
  });

  it('is nothing that a person gets, that the bank takes, or that pays a card, and no habit', () => {
    const none = (rows: Transaction[]) => expect(fresh([...around(), ...rows])).toEqual([]);
    none(monthly('Zelle payment to Katherine Walker 1TE0XYZ', 1, [-120000, -120000, -120000], 'Housing'));
    none(monthly('MONTHLY SERVICE FEE', 28, [-1200, -1200], 'Fees & Interest'));
    // Also when the bank writes the name of the account after its fee: that is one of the bank fees already.
    none(monthly('Monthly Fee Business Adv Fundamentals', 9, [-1600, -1600], 'Fees & Interest'));
    none(monthly('ACME ROBOTICS PAYROLL', 15, [231450, 231450], 'Income'));
    none(monthly('Payment to Chase card ending in 7730', 18, [-40000, -40000, -40000], 'Transfer'));
    none(monthly('TWIN FOX STUDIO AUSTIN TX', 9, [-3800, -3800], 'Charity & Gifts'));
    none(monthly('SQ *CORNER BARBER AUSTIN TX', 9, [-3500, -3500, -3500], 'Personal Care & Fitness'));
  });

  it('is new for a hundred days after its first payment, so a monthly one comes three or four times', () => {
    const gymUntil = (end: string, count: number) => fresh([...around('2026-01-01', end), ...gym(...Array.from({ length: count }, () => -3499))], end).map(one => one.times);
    expect([2, 3, 4].map(count => gymUntil('2026-12-31', count))).toEqual([[2], [3], []]);
    // The fourth one comes on the ninety-first day.
    expect([4, 5].map(count => gymUntil('2026-12-14', count))).toEqual([[4], []]);
    expect(gymUntil('2026-12-15', 4)).toEqual([]);
  });

  it('stays quiet once it is fine, also when it comes again', () => {
    const rows = [...around(), ...gym(-3499, -3499)];
    const said = fine(rows, fresh(rows)[0]!.rowIds, 'new');
    expect(fresh(said)).toEqual([]);
    expect(fresh([...said, line('2027-01-05', 'IRONWOOD FITNESS CLUB MEMBERSHIP', -3499, 'Personal Care & Fitness')], '2027-01-10')).toEqual([]);
  });
});

describe('the fees of the bank', () => {
  const service = (...amounts: number[]) => monthly('MONTHLY SERVICE FEE', 30, amounts, 'Fees & Interest');

  it('are added up, with the months they came in', () => {
    const rows = service(-1200, -1200, -1200);
    expect(findFees([...around(), ...rows])).toEqual({
      total: 3600, months: 3, kinds: [{ name: 'monthly service fee', times: 3, total: 3600, each: 1200 }], last: '2026-12-30', rowIds: ids(rows)
    });
  });

  it('are told by their kind, the most expensive first', () => {
    const rows = [
      ...service(-1200, -1200), line('2026-11-08', 'NON-CHASE ATM FEE-WITH', -300), line('2026-12-08', 'NON-CHASE ATM FEE-WITH', -350),
      line('2026-12-09', 'OVERDRAFT FEE', -3500), line('2026-12-10', 'RETURNED ITEM FEE', -1000)
    ];
    expect(findFees(rows)).toMatchObject({
      total: 7550, months: 2, kinds: [
        { name: 'overdraft fee', times: 1, each: 3500 }, { name: 'monthly service fee', times: 2 }, { name: 'returned item fee', times: 1 },
        { name: 'ATM fee', times: 2, total: 650 }
      ]
    });
    expect(findFees(rows)?.kinds.at(-1)).not.toHaveProperty('each');
  });

  it('are found whatever somebody called their company', () => {
    expect(findFees(service(-1200, -1200).map(row => ({ ...row, company: 'Chase' })))).toMatchObject({ total: 2400 });
  });

  it('are found when the bank writes the name of the account or of a payment after them', () => {
    const named = (words: string, category?: Category) => findFees(monthly(words, 30, [-1600, -1600], category));
    expect(named('Monthly Fee Business Adv Fundamentals', 'Fees & Interest')).toMatchObject({ total: 3200, kinds: [{ name: 'monthly service fee', each: 1600 }] });
    expect(named('OVERDRAFT FEE FOR A $20.00 ITEM')).toMatchObject({ total: 3200, kinds: [{ name: 'overdraft fee', times: 2 }] });
    // A gym can take a monthly fee as well, and it is not under the fees of the bank.
    expect(named('MONTHLY FEE PLANET FIT CLUB', 'Personal Care & Fitness')).toBeUndefined();
    expect(named('PLANET FIT CLUB MONTHLY FEE', 'Fees & Interest')).toBeUndefined();
  });
  it('are not said for one single month, and not for a few dollars', () => {
    expect(findFees(service(-1200))).toBeUndefined();
    expect(findFees([...service(-1200), line('2026-12-09', 'OVERDRAFT FEE', -3500)])).toBeUndefined();
    expect(findFees([line('2026-11-08', 'NON-CHASE ATM FEE-WITH', -300), line('2026-12-08', 'NON-CHASE ATM FEE-WITH', -350)])).toBeUndefined();
    expect(findFees(around())).toBeUndefined();
  });

  it('are counted over one year back from the last one', () => {
    expect(findFees(service(...Array.from({ length: 20 }, () => -1000)))).toMatchObject({ total: 12000, months: 12 });
    expect(findFees([line('2025-06-09', 'OVERDRAFT FEE', -3500), ...service(-1200)])).toBeUndefined();
  });

  it('do not count what the bank gave back', () => {
    const back = (date: string, words: string, amount: number) => line(date, words, amount, 'Fees & Interest');
    expect(findFees([...service(-1200, -1200, -1200), back('2026-12-31', 'MONTHLY SERVICE FEE REVERSAL', 1200)])).toMatchObject({ total: 2400, months: 2, last: '2026-11-30' });
    expect(findFees([...service(-1200, -1200), back('2026-12-31', 'MONTHLY SERVICE FEE REFUND', 1200)])).toBeUndefined();
    const atm = ['2026-11-03', '2026-12-08', '2026-12-09'].map(day => line(day, 'NON-CHASE ATM FEE-WITH', -500));
    expect(findFees(atm)).toMatchObject({ total: 1500 });
    expect(findFees([...atm, back('2026-12-31', 'ATM FEE REBATE', 1000)])).toBeUndefined();
  });

  it('are not interest, what a card costs once a year, or a fee that somebody else takes', () => {
    const none = (...words: string[]) => expect(findFees(words.flatMap(one => monthly(one, 9, [-9500, -9500], 'Fees & Interest')))).toBeUndefined();
    none('INTEREST CHARGE ON PURCHASES', 'ANNUAL MEMBERSHIP FEE', 'MEMBERSHIP FEE', 'PARKING FEE CITY OF AUSTIN', 'INTEREST PAID');
  });

  it('stay quiet once they are fine, and so do the next ones of the same kind and amount', () => {
    const rows = service(-1200, -1200, -1200);
    const said = fine(rows, findFees(rows)!.rowIds, 'fee');
    expect(findFees(said)).toBeUndefined();
    const more = (amount: number) => [...said, line('2027-01-29', 'MONTHLY SERVICE FEE', amount), line('2027-02-26', 'MONTHLY SERVICE FEE', amount)];
    expect(findFees(more(-1200))).toBeUndefined();
    expect(findFees(more(-1500))).toMatchObject({ total: 3000, months: 2 });
    // Another kind is counted alone, without the ones that are fine.
    const late = ['2026-11-20', '2026-12-20'].map(day => line(day, 'LATE FEE', -2900));
    expect(findFees([...said, ...late])).toEqual({ total: 5800, months: 2, kinds: [{ name: 'late fee', times: 2, total: 5800, each: 2900 }], last: '2026-12-20', rowIds: ids(late) });
  });
});

it('finds in ten busy made-up accounts what was planned, and hardly anything else', () => {
  const found = { planned: 0, others: [] as string[] };
  for (let seed = 1; seed <= 10; seed++) {
    // Netflix costs more from its tenth month on, and the rent from its fifteenth
    const { rows } = madeUpAccount(seed, '2025-09-01', '2026-12-31', { visits: 2 });
    const series = findSeries(rows, '2026-12-31');
    const names = new Map(rows.map(row => [row.id, row.description]));
    const told = [...findPrices(rows, series, '2026-12-31'), ...findNewCharges(rows, series, '2026-12-31')].map(({ rowIds }) => names.get(rowIds[0]!)!);
    const planned = told.filter(name => /^(?:NETFLIX|BROOKSIDE)/.test(name));
    found.planned += planned.length;
    found.others.push(...told.filter(name => !planned.includes(name)));
  }
  expect(found).toEqual({ planned: 20, others: [] });
});

it('is quick with many lines, and with a text that was written to slow it down', () => {
  const rows = [1, 2, 3, 4, 5].flatMap(seed => madeUpAccount(seed, '2024-01-01', '2026-12-31', { visits: 3 }).rows.map(row => ({ ...row, id: `${seed}-${row.id}`, accountId: String(seed) }))).slice(0, 10000);
  const long = ['MONTHLY FEE ', 'FEE ', 'SUBSCR ', 'RETURNED CHARGE '].flatMap(piece => monthly(piece.repeat(20000 / piece.length), 9, Array.from({ length: 250 }, () => -1200)));
  const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number; system: number } } };
  for (const many of [rows, long]) {
    const series = findSeries(many, '2026-12-31');
    const before = process.cpuUsage();
    findPrices(many, series, '2026-12-31');
    findNewCharges(many, series, '2026-12-31');
    findFees(many);
    const after = process.cpuUsage();
    // 30 and 20 when this was written
    expect((after.user + after.system - before.user - before.system) / 1000).toBeLessThan(600);
  }
});
