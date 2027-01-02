import { describe, expect, it } from 'vitest';
import type { BankFees, NewCharge, NewPrice } from '../../domain/finance/find';
import { EMPTY_FINANCE, type Transaction } from '../../domain/finance/types';
import { itemsOf, type Flags } from './lookItems';

const TODAY = '2027-01-02';
const row = (id: string, company: string, date = '2026-12-12', amount = -1799): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date, description: company.toUpperCase(), company, amount });
const rows = [row('n1', 'Netflix', '2026-11-12', -1549), row('n2', 'Netflix'), row('c1', 'Cloud Nine Storage', '2026-11-14', -99), row('c2', 'Cloud Nine Storage', '2026-12-14', -999),
  row('g1', 'Ironwood Fitness', '2026-11-05', -3499), row('g2', 'Ironwood Fitness', '2026-12-05', -3499), row('d1', 'Chipotle', '2026-12-30', -4159), row('d2', 'Chipotle', '2026-12-30', -4159),
  row('h1', 'Corner Cup Coffee', '2026-12-09', -18640), row('f1', '', '2026-11-30', -1200), row('f2', '', '2026-12-31', -1200)];
const price = (more: Partial<NewPrice> = {}): NewPrice => ({
  is: 'higher', key: 'NETFLIX', rhythm: 'monthly', now: 1799, was: 1549, wasOn: '2026-11-12', since: '2026-12-12', moreAYear: 3000, rowIds: ['n1', 'n2'], newIds: ['n2'], ...more
});
const full = (more: Partial<NewPrice> = {}) => price({ is: 'full', now: 999, was: 99, wasOn: '2026-11-14', since: '2026-12-14', moreAYear: 10800, rowIds: ['c1', 'c2'], newIds: ['c2'], ...more });
const charge = (more: Partial<NewCharge> = {}): NewCharge => ({
  key: 'IRONWOODFITNES', rhythm: 'monthly', amount: 3499, varies: false, since: '2026-11-05', times: 2, last: '2026-12-05', rowIds: ['g1', 'g2'], ...more
});
const fees = (more: Partial<BankFees> = {}): BankFees => ({
  total: 3600, months: 3, kinds: [{ name: 'monthly service fee', times: 3, total: 3600, each: 1200 }], last: '2026-12-31', rowIds: ['f1', 'f2'], ...more
});
const none: Flags = { doubles: [], highs: [], prices: [], charges: [] };
const items = (flags: Partial<Flags>, today = TODAY) => itemsOf({ ...none, ...flags }, rows, today);
const words = (flags: Partial<Flags>, today?: string) => items(flags, today).map(({ title, why }) => [title, why]);

describe('the words of each flag', () => {
  it('are the ones that were agreed on', () => {
    expect(words({
      doubles: [{ rowIds: ['d1', 'd2'], why: 'The same company took the same amount twice on one day' }], highs: [{ rowId: 'h1', usual: 582 }],
      prices: [full(), price()], charges: [charge()], fees: fees()
    })).toEqual([
      ['Chipotle, twice $41.59', 'The same company took the same amount twice on one day'],
      ['Corner Cup Coffee, $186.40', 'Usually about $5.82, Dec 9'],
      ['Netflix, now $17.99', 'It was $15.49 until November. That is $30.00 more a year'],
      ['Cloud Nine Storage, now $9.99', 'It began at $0.99 on Nov 14. The full price came on Dec 14'],
      ['Ironwood Fitness, new', '$34.99 every month since Nov 5. It has come twice so far'],
      ['Bank fees, $36.00 in three months', 'A monthly service fee of $12.00, three times']
    ]);
  });

  it('name the day where a month alone would not say it, and the year where the month could be two', () => {
    expect(words({ prices: [price({ wasOn: '2026-12-05', rhythm: 'weekly' })] })[0]?.[1]).toMatch(/^It was \$15\.49 until Dec 5\./);
    expect(words({ prices: [price()] }, '2027-10-02')[0]?.[1]).toMatch(/until November 2026\./);
    expect(words({ prices: [full({ wasOn: '2025-12-14' })] })[0]?.[1]).toBe('It began at $0.99 on Dec 14, 2025. The full price came on Dec 14');
  });

  it('say how often a charge comes and how often it came', () => {
    expect(words({ charges: [charge({ rhythm: 'every two weeks', times: 7 })] })[0]?.[1]).toBe('$34.99 every two weeks since Nov 5. It has come seven times so far');
    expect(words({ charges: [charge({ rhythm: 'weekly', times: 13 })] })[0]?.[1]).toBe('$34.99 every week since Nov 5. It has come 13 times so far');
    expect(words({ charges: [charge({ varies: true, rhythm: 'every three months' })] })[0]?.[1]).toBe('About $34.99 every three months since Nov 5. It has come twice so far');
  });

  it('name every kind of fee with its sum, when there are several', () => {
    const [atm, late] = [{ name: 'ATM fee', times: 2, total: 650 }, { name: 'late fee', times: 1, total: 2900, each: 2900 }];
    expect(words({ fees: fees({ total: 7150, kinds: [...fees().kinds, late, atm] }) })).toEqual([['Bank fees, $71.50 in three months', 'Monthly service fees $36.00, late fee $29.00, ATM fees $6.50']]);
    expect(words({ fees: fees({ kinds: [atm] }) })[0]?.[1]).toBe('ATM fees $6.50');
    expect(words({ fees: fees({ kinds: [{ ...atm, each: 325 }] }) })[0]?.[1]).toBe('An ATM fee of $3.25, twice');
  });
});

describe('what a row does', () => {
  const data = { ...EMPTY_FINANCE, rows };
  const fineIn = (flags: Partial<Flags>) => items(flags)[0]!.fine(data).rows.flatMap(({ id, fine }) => (fine ? [`${id} ${fine.join()}`] : []));

  it('leads to all lines of it, and remembers only what it is about', () => {
    expect(items({ prices: [price()] })[0]).toMatchObject({ ids: ['n1', 'n2'], name: 'Netflix', said: 'Netflix is fine' });
    expect(items({ fees: fees() })[0]).toMatchObject({ ids: ['f1', 'f2'], name: 'Bank fees', said: 'Bank fees are fine' });
    expect(fineIn({ prices: [price()] })).toEqual(['n2 price']);
    expect(fineIn({ prices: [price({ newIds: ['n1', 'n2'] })] })).toEqual(['n1 price']);
    expect(fineIn({ charges: [charge()] })).toEqual(['g1 new', 'g2 new']);
    expect(fineIn({ fees: fees() })).toEqual(['f1 fee', 'f2 fee']);
  });

  it('says it once when a new price is also a high payment, and then both are fine', () => {
    const both = { prices: [price()], highs: [{ rowId: 'n2', usual: 300 }] };
    expect(words(both).map(([title]) => title)).toEqual(['Netflix, now $17.99']);
    expect(fineIn(both)).toEqual(['n2 price,unusual']);
  });

  it('is left out when its lines are gone', () => {
    expect(items({ prices: [price({ rowIds: ['x'] })], charges: [charge({ rowIds: [] })], highs: [{ rowId: 'x', usual: 1 }] })).toEqual([]);
  });
});
