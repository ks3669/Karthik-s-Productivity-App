import { describe, expect, it } from 'vitest';
import type { Category, Transaction } from '../types';
import { dayOf, numberOf } from './days';
import { findDoubles } from './doubles';
import { findHigh } from './high';
import { dice, line, madeUpAccount } from './madeUp.test.help';

const ids = (rows: Transaction[]) => rows.map(row => row.id);

describe('the same payment taken twice', () => {
  const twice = (text: string, amount: number, category?: Category, second = '2026-11-14', more: Partial<Transaction> = {}): Transaction[] =>
    [line('2026-11-14', text, amount, category), line(second, text, amount, category, more)];
  const nothing = (rows: Transaction[]) => expect(findDoubles(rows)).toEqual([]);

  it('finds it on one day and on the next one, and says why', () => {
    const rows = twice('TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants');
    expect(findDoubles(rows)).toEqual([{ rowIds: ids(rows), why: 'The same company took the same amount twice on one day' }]);
    const next = twice('TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants', '2026-11-15');
    expect(findDoubles(next)).toEqual([{ rowIds: ids(next), why: 'The same company took the same amount twice within two days' }]);
    nothing(twice('TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants', '2026-11-16'));
  });
  it('finds it although the bank writes a new number into each line', () => {
    expect(findDoubles([line('2026-11-14', 'CHECKCARD 1113 STARLITE LANES AUSTIN TX 24445007209001234567890', -6400, 'Entertainment'),
      line('2026-11-14', 'CHECKCARD 1113 STARLITE LANES AUSTIN TX 24445007209009876543210', -6400, 'Entertainment')])).toHaveLength(1);
  });
  it('finds three at once, and rent that was taken twice', () => {
    const three = [...twice('STARLITE LANES', -6400, 'Entertainment'), line('2026-11-14', 'STARLITE LANES', -6400, 'Entertainment')];
    expect(findDoubles(three)).toEqual([{ rowIds: ids(three), why: 'The same company took the same amount 3 times on one day' }]);
    expect(findDoubles(twice('BROOKSIDE APTS WEB PMTS', -145000, 'Housing'))).toHaveLength(1);
  });
  it('leaves out other amounts, other companies, other accounts, and money that came in', () => {
    nothing([line('2026-11-14', 'STARLITE LANES', -6400), line('2026-11-14', 'STARLITE LANES', -6500)]);
    nothing([line('2026-11-14', 'STARLITE LANES', -6400), line('2026-11-14', 'MOONLIGHT BOWLING', -6400)]);
    nothing(twice('STARLITE LANES', -6400, undefined, '2026-11-14', { accountId: 'b' }));
    nothing(twice('ACME ROBOTICS PAYROLL', 231450));
  });
  it('leaves out a charge and its refund, and a double that is already paid back', () => {
    nothing([line('2026-11-14', 'STARLITE LANES', -6400), line('2026-11-14', 'REFUND STARLITE LANES', 6400)]);
    nothing([...twice('STARLITE LANES', -6400, 'Entertainment'), line('2026-11-19', 'STARLITE LANES REFUND', 6400, 'Entertainment')]);
  });
  it('leaves out what people really pay twice', () => {
    nothing(twice('MTA*NYCT PAYGO NEW YORK NY', -290, 'Transport'));
    nothing(twice('BLUE KETTLE COFFEE AUSTIN TX', -575, 'Restaurants'));
    nothing(twice('UNITED 0162345678901 UNITED.COM TX', -38420, 'Travel'));
    nothing([line('2026-11-14', 'UNITED 0162345678901 UNITED.COM TX', -38420), line('2026-11-14', 'UNITED 0162345678902 UNITED.COM TX', -38420)]);
    nothing([line('2026-11-14', 'AMZN Mktp US*2X3AB45C0 Amzn.com/bill WA', -2599, 'Shopping'), line('2026-11-14', 'AMZN Mktp US*7Q5PG9FU2 Amzn.com/bill WA', -2599, 'Shopping')]);
    nothing(twice('ATM WITHDRAWAL 1234', -20000, 'Cash & ATM'));
    nothing(twice('OVERDRAFT FEE', -3500, 'Fees & Interest'));
    // one fee for each of two people, at any office
    for (const category of ['Government & Taxes', 'Immigration'] as const) nothing(twice('USCIS LOCKBOX PHOENIX AZ', -41000, category));
    nothing(twice('SCHOOLPAY LUNCH', -6000, 'Education'));
    nothing(twice('Zelle payment to Katherine Walker 1TE0XYZ', -50000));
    nothing([line('2026-11-14', 'CHECK 1201', -9000), line('2026-11-14', 'CHECK 1202', -9000)]);
  });
  it('leaves out a habit: parking at work every day, the same two things every week', () => {
    nothing(['02', '03', '04', '05', '06', '09', '10'].map(day => line(`2026-11-${day}`, 'DOWNTOWN GARAGE AUSTIN TX', -3200, 'Transport')));
    nothing(['04', '04', '11', '11', '18', '18'].map(day => line(`2026-11-${day}`, 'STARLITE LANES', -3600, 'Entertainment')));
  });
  it('takes two days in a row for two visits when the place took this amount before or later', () => {
    const lunch = twice('TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants', '2026-11-15');
    for (const [day, accountId] of [['2026-08-03', 'a'], ['2026-12-20', 'a'], ['2026-08-03', 'b']] as const) {
      const other = line(day, 'TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants', { accountId });
      nothing([...lunch, other]);
      // on one and the same day it is still worth a look
      const oneDay = twice('TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants');
      const said = [{ rowIds: ids(oneDay), why: 'The same company took the same amount twice on one day' }];
      expect(findDoubles([...oneDay, other])).toEqual(said);
      expect(findDoubles([...oneDay, line('2026-11-15', 'TST* THE SALTY ANCHOR AUSTIN TX', -4820, 'Restaurants'), other])).toEqual(said);
    }
    expect(findDoubles([...lunch, line('2026-08-03', 'TST* THE SALTY ANCHOR AUSTIN TX', -5310, 'Restaurants')])).toHaveLength(1);
  });
  it('finds a bill that was taken again on the next day, although it is the same amount every month', () => {
    const rent = ['2026-09-01', '2026-10-01', '2026-11-02', '2026-11-03', '2026-12-01'].map(day => line(day, 'BROOKSIDE APTS WEB PMTS', -145000, 'Housing'));
    expect(findDoubles(rent)).toEqual([{ rowIds: ids(rent.slice(2, 4)), why: 'The same company took the same amount twice within two days' }]);
  });
  it('does not ask again about what is fine', () => {
    const rows = twice('STARLITE LANES', -6400, 'Entertainment');
    nothing(rows.map(row => ({ ...row, fine: ['duplicate'] })));
    nothing([{ ...rows[0]!, fine: ['duplicate'] }, rows[1]!]);
    expect(findDoubles(rows.map(row => ({ ...row, fine: ['unusual'] })))).toHaveLength(1);
  });
});

describe('unusually high payments', () => {
  const visits = (text: string, amounts: number[], category?: Category): Transaction[] => amounts.map((amount, index) => line(dayOf(numberOf('2026-03-02') + index * 13), text, -amount, category));
  const steady = [2499, 2499, 2499, 2499, 2499, 2499, 2499];
  const nothing = (rows: Transaction[]) => expect(findHigh(rows)).toEqual([]);

  it('finds one that lies far above all the others', () => {
    const gym = visits('PLANET FIT CLUB FEES', [...steady, 24990], 'Personal Care & Fitness');
    expect(findHigh(gym)).toEqual([{ rowId: gym[7]!.id, usual: 2499 }]);
    const power = visits('CITY POWER AND LIGHT UTIL PYMT', [9120, 11875, 12310, 13102, 12250, 9480, 8800, 48210], 'Bills & Utilities');
    expect(findHigh(power)).toEqual([{ rowId: power[7]!.id, usual: 11875 }]);
  });
  it('needs enough earlier payments', () => {
    nothing(visits('PLANET FIT CLUB FEES', [2499, 2499, 2499, 2499, 2499, 24990], 'Personal Care & Fitness'));
    nothing(visits('PLANET FIT CLUB FEES', [24990, ...steady], 'Personal Care & Fitness'));
  });
  it('says nothing about small sums, or about a place where the amounts always jump', () => {
    nothing(visits('BLUE KETTLE COFFEE', [575, 575, 525, 575, 575, 525, 575, 2875], 'Restaurants'));
    nothing(visits('TST* THE SALTY ANCHOR', [2100, 6400, 1500, 9900, 3100, 1200, 7600, 18900], 'Restaurants'));
  });
  it.each(['Housing', 'Travel', 'Transfer', 'Loans & Debt', 'Government & Taxes', 'Immigration', 'Education', 'Income', 'Health', 'Shopping', 'Home', 'Unclear'] as const)('never asks about %s', category => {
    nothing(visits('BROOKSIDE COMPANY', [...steady, 249900], category));
  });
  it('never asks about a line without a category, a person, or a company with a hotel among its lines', () => {
    nothing(visits('BROOKSIDE COMPANY', [...steady, 249900]));
    nothing(visits('Zelle payment to Katherine Walker 1TE0XYZ', [...steady, 249900], 'Services'));
    const rows = visits('BROOKSIDE COMPANY', [...steady, 249900], 'Restaurants');
    nothing(rows.map((row, index) => (index === 2 ? { ...row, category: 'Travel' as const } : row)));
  });
  it('lets heating cost more in the winter', () => {
    nothing(visits('VALLEY GAS UTIL PYMT', [3100, 2600, 2400, 2300, 2400, 2700, 4200, 9100, 15800, 18200, 14100, 8000], 'Bills & Utilities'));
  });
  it('does not ask again about what is fine', () => {
    const rows = visits('PLANET FIT CLUB FEES', [...steady, 24990], 'Personal Care & Fitness');
    nothing(rows.map(row => ({ ...row, fine: ['unusual'] })));
  });
});

describe('three years of busy accounts', () => {
  it('asks about nearly nothing where nothing is wrong, and finds what was planted', () => {
    let [high, doubles, found, planted] = [0, 0, 0, 0];
    for (let seed = 1; seed <= 8; seed++) {
      const { rows } = madeUpAccount(seed, '2024-01-01', '2026-12-31');
      high += findHigh(rows).length;
      doubles += findDoubles(rows).length;
      const roll = dice(seed);
      const real = rows.filter(row => row.amount < -6500 && (row.category === 'Restaurants' || row.category === 'Housing'));
      const row = real[roll.whole(0, real.length - 1)]!;
      const twin = { ...row, id: 'twin' };
      planted++;
      if (findDoubles([...rows, twin]).some(double => double.rowIds.includes('twin') && double.rowIds.includes(row.id))) found++;
    }
    expect(found).toBe(planted);
    // eight people, three years each
    expect(high).toBeLessThanOrEqual(4);
    expect(doubles).toBeLessThanOrEqual(8);
  });
});
