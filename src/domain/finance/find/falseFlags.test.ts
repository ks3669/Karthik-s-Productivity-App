import { describe, expect, it } from 'vitest';
import type { Category, Transaction } from '../types';
import { dayOf, monthPlus, numberOf } from './days';
import { findFees } from './fees';
import { dice, line } from './madeUp.test.help';
import { findNewCharges } from './newCharges';
import { findPrices } from './prices';
import { findSeries } from './series';

// Made-up statements on which the flags once said something that was not true. A wrong one is worse than one that is missing.

const TODAY = '2027-01-02';

/** One payment in each month, the last one in `end`. The amounts are above zero. */
const monthly = (name: string, day: number, amounts: number[], category?: Category, end = '2026-12'): Transaction[] =>
  amounts.map((amount, at) => line(`${monthPlus(end, at + 1 - amounts.length)}-${String(day).padStart(2, '0')}`, name, -amount, category));
const times = (count: number, amount: number): number[] => Array.from({ length: count }, () => amount);
const around = (from = '2025-01-02', to = '2026-12-31'): Transaction[] => [line(from, 'H-E-B #388', -5066, 'Groceries'), line(to, 'TRADER JOES', -9642, 'Groceries')];

const prices = (rows: Transaction[], today = TODAY) => {
  const all = [...around(), ...rows];
  return findPrices(all, findSeries(all, today), today).map(({ is, was, now }) => `${is} ${was} ${now}`);
};
const fresh = (rows: Transaction[], from?: string) => {
  const all = [...around(from), ...rows];
  return findNewCharges(all, findSeries(all, TODAY), TODAY).map(({ key }) => key);
};
const fine = (rows: Transaction[]) => rows.map((row) => ({ ...row, fine: ['fee' as const] }));

describe('one odd payment is no new price', () => {
  it.each<[string, string, number[], number, Category]>([
    ['a phone bill with something extra', 'VERIZON WIRELESS PAYMENTS', times(5, 6500), 8200, 'Bills & Utilities'],
    ['rent with a fee for being late', 'BROOKSIDE APTS WEB PMTS', times(8, 145000), 152500, 'Housing'],
    ['more water in one month', 'WATER DISTRICT UTIL PYMT', times(6, 4200), 5600, 'Bills & Utilities'],
    ['an insurance', 'PROGRESSIVE INS', times(8, 8000), 9900, 'Insurance']
  ])('like %s', (_, name, before, now, category) => {
    expect(prices(monthly(name, 5, [...before, now], category))).toEqual([]);
    expect(prices(monthly(name, 5, [...before, now, now], category))).toEqual([`higher ${before[0]} ${now}`]);
  });

  it('but the first one is enough for a subscription, also when only the bank calls it one', () => {
    expect(prices(monthly('NETFLIX.COM', 12, [1549, 1549, 1799], 'Subscriptions'))).toEqual(['higher 1549 1799']);
    expect(prices(monthly('LUMEN SUBSCRIPTION', 12, [1549, 1549, 1799], 'Services'))).toEqual(['higher 1549 1799']);
  });
});

describe('a price is not new while the old one is still taken', () => {
  const apple = (day: number, amounts: number[]) => monthly('APPLE.COM/BILL', day, amounts, 'Subscriptions');

  it('because that is a second charge of the same company', () => {
    for (const day of [3, 5, 6, 7, 8, 9, 10, 12, 20]) for (const many of [3, 6, 12]) for (const more of [1, 2, 3]) for (const amount of [1099, 1299])
      expect(prices([...apple(5, times(many, 999)), ...apple(day, times(more, amount))]), `${many} on the 5th, and ${more} times ${amount} on the ${day}th`).toEqual([]);
    expect(prices([...apple(5, times(8, 999)), line('2026-12-08', 'APPLE.COM/BILL', -1299, 'Subscriptions')])).toEqual([]);
    expect(prices([...monthly('PROGRESSIVE INS', 5, times(8, 8000), 'Insurance'), ...monthly('PROGRESSIVE INS', 6, [9900, 9900], 'Insurance')])).toEqual([]);
    // and when nothing else is taken, it is a price
    expect(prices(apple(5, [...times(8, 999), 1099]))).toEqual(['higher 999 1099']);
  });

  it('and nobody knows that before the day on which the old one is due', () => {
    const until = (end: string, day: number) => {
      const all = [...around('2025-01-02', end), ...apple(8, times(6, 1099)), ...apple(day, [1499])].filter(({ date }) => date <= end);
      return findPrices(all, findSeries(all, end), end).length;
    };
    // The old one is due on December 8. A weekend or a holiday can make it three days later.
    expect(['2026-12-05', '2026-12-07'].map((end) => until(end, 5))).toEqual([0, 0]);
    const alone = (end: string, day: string) => {
      const all = [...around('2025-01-02', end), ...monthly('APPLE.COM/BILL', 8, times(6, 1099), 'Subscriptions', '2026-11'), line(day, 'APPLE.COM/BILL', -1499, 'Subscriptions')];
      return findPrices(all, findSeries(all, end), end).length;
    };
    expect(['2026-12-05', '2026-12-11', '2026-12-12'].map((end) => alone(end, '2026-12-05'))).toEqual([0, 0, 1]);
    expect(alone('2026-12-08', '2026-12-08')).toBe(1);
  });

  it('also not for any two that both go on', () => {
    const wrong: string[] = [];
    for (let seed = 0; seed < 1500; seed++) {
      const roll = dice(seed + 99);
      const [one, two] = [roll.pick([999, 1099, 1299, 1549]), roll.pick([1199, 1399, 1499, 1799])];
      const [first, second] = [roll.whole(1, 28), roll.whole(1, 28)];
      const end = `2026-12-${String(roll.whole(1, 31)).padStart(2, '0')}`;
      const all = [...around('2025-01-02', end), ...[...apple(first, times(roll.whole(3, 12), one)), ...apple(second, times(roll.whole(1, 12), two))].filter(({ date }) => date <= end)];
      const found = findPrices(all, findSeries(all, end), end).map(({ was, now }) => `now ${now}, was ${was}, until ${end}`);
      if (found.length) wrong.push(`${one} on ${first}, ${two} on ${second}: ${found.join()}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('an offer that is over', () => {
  const two = (first: number, full: number, category?: Category, day = '14') =>
    prices([line('2026-11-14', 'CLOUD NINE STORAGE', -first, category), line(`2026-12-${day}`, 'CLOUD NINE STORAGE', -full, category)]);

  it('needs a dollar at most and then the full price on the same day, when there are only two payments', () => {
    for (const category of ['Subscriptions', 'Services', 'Unclear', undefined] as const) {
      expect(two(99, 999, category)).toEqual(['full 99 999']);
      expect(two(100, 499, category)).toEqual(['full 100 499']);
      expect([two(500, 1499, category), two(199, 999, category), two(99, 498, category)]).toEqual([[], [], []]);
      expect([two(99, 999, category, '13'), two(99, 999, category, '15')]).toEqual([['full 99 999'], ['full 99 999']]);
      expect([two(99, 999, category, '12'), two(99, 999, category, '16')]).toEqual([[], []]);
    }
    expect(prices(monthly('SPARKLE CAR WASH', 9, [500, 1499], 'Services'))).toEqual([]);
  });

  it('is told once the full price has come twice', () => {
    expect(prices(monthly('CLOUD NINE STORAGE', 14, [500, 1499, 1499], 'Subscriptions'))).toEqual(['full 500 1499']);
    expect(prices(monthly('CLOUD NINE STORAGE', 14, [500, 500, 500, 1299], 'Subscriptions'))).toEqual([]);
    expect(prices(monthly('CLOUD NINE STORAGE', 14, [500, 500, 500, 1299, 1299], 'Subscriptions'))).toEqual(['full 500 1299']);
  });

  it('is not the part of a first month, whatever its cents', () => {
    const club = (first: string, paid: number, full: number) =>
      prices([line(first, 'GLOW CLUB', -paid, 'Subscriptions'), ...monthly('GLOW CLUB', 15, [full, full], 'Subscriptions')]);
    for (const day of ['2026-10-12', '2026-10-13', '2026-10-17', '2026-10-18']) expect(club(day, 1500, 3000)).toEqual([]);
    // Half the price for the first month is an offer, when it was paid on the same day.
    expect(club('2026-10-15', 1500, 3000)).toEqual(['full 1500 3000']);
    // Whichever way the company rounds its cents, and in a month of 30 or of 31 days
    for (const days of [30, 31]) for (let part = 1; part < 20; part++) for (const round of [Math.floor, Math.round, Math.ceil])
      expect(club('2026-10-18', round(3499 * part / days), 3499), `${part} of ${days} days`).toEqual([]);
  });

  it('is hardly ever found in visits by chance', () => {
    const wrong: string[] = [];
    for (const category of ['Subscriptions', 'Services', 'Unclear', undefined, 'Restaurants', 'Bills & Utilities'] as const) for (let seed = 0; seed < 700; seed++) {
      const roll = dice(seed * 7 + 1);
      const visits = Array.from({ length: roll.whole(2, 6) }, () =>
        line(dayOf(numberOf('2026-09-01') + roll.whole(0, 120)), 'BLUE DOOR', -roll.pick([299, 499, 500, 999, 1299, 1499]), category));
      const found = prices(visits);
      if (found.length) wrong.push(`${category} ${found.join()}`);
    }
    expect(wrong).toEqual([]);
  });
});

it('what a debt is paid with has no price', () => {
  for (const name of ['APPLECARD GSBANK PAYMENT', 'CAPITAL ONE MOBILE PMT', 'TOYOTA FINANCIAL SVCS'])
    expect(prices(monthly(name, 28, [...times(5, 38000), 45000, 45000], 'Loans & Debt'))).toEqual([]);
});

describe('a new charge', () => {
  const coop = (name: string, amounts: number[], day = 10, end = '2026-12', category: Category = 'Bills & Utilities') => monthly(name, day, amounts, category, end);
  const now = coop('PEDERNALES ELEC COOP', [4500, 4500]);

  it('is not new when only the name of the company is', () => {
    expect(fresh(now)).toHaveLength(1);
    expect(fresh([...coop('PEC ELECTRIC COOP', times(6, 4500), 10, '2026-10'), ...now])).toEqual([]);
    for (const day of [7, 13]) expect(fresh([...coop('PEC ELECTRIC COOP', times(6, 4500), day, '2026-10'), ...now])).toEqual([]);
    // The statement begins in October, so nobody knows whether the old one had been there for long.
    expect(fresh([...coop('PEC ELECTRIC COOP', [4500], 10, '2026-10'), ...now], '2026-10-01')).toEqual([]);
  });

  it('is new when the other one goes on, had another amount or day, or was only one payment', () => {
    for (const other of [
      coop('PEC ELECTRIC COOP', times(8, 4500)), coop('PEC ELECTRIC COOP', times(6, 6000), 10, '2026-10'), coop('PEC ELECTRIC COOP', times(6, 4500), 20, '2026-10'),
      coop('PEC ELECTRIC COOP', times(6, 4500), 10, '2026-08'), coop('CORNER BOOKS', [4500], 10, '2026-10', 'Shopping')
    ]) expect(fresh([...other, ...now])).toContain(findSeries(now, TODAY)[0]!.key);
    const elsewhere = coop('PEC ELECTRIC COOP', times(6, 4500), 10, '2026-10').map((row) => ({ ...row, accountId: 'b' }));
    expect(fresh([...elsewhere, ...now])).toHaveLength(1);
  });
});

describe('the fees of the bank', () => {
  const overdrafts = [line('2026-11-04', 'OVERDRAFT FEE', -3500), line('2026-12-04', 'OVERDRAFT FEE', -3500)];
  const names = (rows: Transaction[]) => findFees(rows)?.kinds.map(({ name, times: count, total }) => `${name} ${count} ${total}`);

  it('do not count one that came back, also when the line does not call it a fee', () => {
    const back = (words: string, day = '2026-12-06', amount = 3500) => names([...overdrafts, line('2026-10-04', 'OVERDRAFT FEE', -3500), line(day, words, amount)]);
    for (const words of ['OVERDRAFT REFUND', 'OD REVERSAL', 'NSF ITEM REVERSED', 'ACCOUNT REBATE', 'OVERDRAFT WAIVED', 'COURTESY CREDIT']) expect(back(words)).toEqual(['overdraft fee 2 7000']);
    expect(names([overdrafts[0]!, line('2026-11-06', 'OVERDRAFT REFUND', 3500), overdrafts[1]!, line('2026-12-11', 'OVERDRAFT REFUND', 3500)])).toBeUndefined();
    // Other money, another amount, too late, or from before the fee
    for (const other of [back('MOBILE DEPOSIT'), back('OVERDRAFT REFUND', '2026-12-06', 3000), back('OVERDRAFT REFUND', '2026-12-12'), back('OVERDRAFT REFUND', '2026-10-03')]) expect(other).toEqual(['overdraft fee 3 10500']);
    // One of them takes only one fee away.
    expect(names([...overdrafts, line('2026-12-05', 'OVERDRAFT FEE', -3500), line('2026-12-06', 'COURTESY CREDIT', 3500)])).toEqual(['overdraft fee 2 7000']);
  });

  it('are not the money that was taken out', () => {
    for (const words of ['ATM WITHDRAWAL 04/12 WITH FEE', 'NON-CHASE ATM WITHDRAWAL FEE', 'ATM W/D FEE INCL', 'CASH WITHDRAWAL CHARGE']) {
      expect(names(['2026-11-05', '2026-12-05'].map((day) => line(day, words, -4300)))).toBeUndefined();
      expect(names(['2026-10-05', '2026-11-05', '2026-12-05'].map((day) => line(day, words, -400)))).toHaveLength(1);
    }
    expect(names(['2026-11-05', '2026-12-05'].map((day) => line(day, 'EXCESS WITHDRAWAL FEE', -1500)))).toHaveLength(1);
  });

  it('are still a fee when the line names a withdrawal and another kind of fee', () => {
    for (const [words, name] of [
      ['OVERDRAFT FEE FOR ATM WITHDRAWAL', 'overdraft fee'], ['ATM WITHDRAWAL OVERDRAFT FEE', 'overdraft fee'], ['OVERDRAFT FEE ATM WITHDRAWAL 1200 CONGRESS AVE', 'overdraft fee'],
      ['RETURNED ITEM FEE ATM WITHDRAWAL 1200 CONGRESS AVE', 'returned item fee'], ['NSF FEE CASH WITHDRAWAL', 'insufficient funds fee'], ['LATE FEE CASH WITHDRAWAL', 'late fee'],
      ['FOREIGN TRANSACTION FEE ATM WITHDRAWAL', 'foreign transaction fee'], ['WIRE WITHDRAWAL FEE', 'wire fee'], ['MONTHLY SERVICE FEE WITHDRAWAL', 'monthly service fee']
    ] as const) for (const amount of [900, 3500]) expect(names(['2026-11-05', '2026-12-05'].map((day) => line(day, words, -amount))), words).toEqual([`${name} 2 ${amount * 2}`]);
    // These words say nothing more about the fee, so above fifteen dollars it is the money again.
    for (const words of ['FOREIGN ATM WITHDRAWAL WITH FEE', 'CASH WITHDRAWAL SERVICE CHARGE', 'LATE NIGHT ATM WITHDRAWAL FEE'])
      expect(names(['2026-11-05', '2026-12-05'].map((day) => line(day, words, -4300))), words).toBeUndefined();
    // And an overdraft is a penalty also there: who said that two were fine is asked about the next ones.
    const two = (...days: string[]) => days.map((day) => line(day, 'ATM WITHDRAWAL OVERDRAFT FEE', -3500));
    expect(names([...fine(two('2026-11-04', '2026-12-04')), ...two('2027-01-04', '2027-02-04')])).toEqual(['overdraft fee 2 7000']);
  });

  describe('stay fine as long as their nature says', () => {
    const next = (words: string, amount: number) => [line('2027-01-04', words, -amount), line('2027-02-04', words, -amount)];
    const said = (words: string, amount: number) => fine([line('2026-11-04', words, -amount), line('2026-12-04', words, -amount)]);

    it('for good, with the same amount, when they come by themselves', () => {
      for (const words of ['MONTHLY SERVICE FEE', 'MONTHLY MAINTENANCE FEE', 'PAPER STATEMENT FEE', 'Monthly Fee Business Adv Fundamentals']) {
        const more = (amount: number) => names([...said(words, 1200), ...next(words, amount)].map((row) => ({ ...row, category: 'Fees & Interest' as const })));
        expect(more(1200)).toBeUndefined();
        expect(more(1500)).toHaveLength(1);
      }
    });

    it('for good, whatever the amount, when they follow what somebody often does', () => {
      for (const words of ['FOREIGN TRANSACTION FEE', 'NON-CHASE ATM FEE-WITH', 'WIRE FEE']) for (const amount of [540, 3000]) expect(names([...said(words, 500), ...next(words, amount)])).toBeUndefined();
      // one kind says nothing about another
      expect(names([...said('FOREIGN TRANSACTION FEE', 500), ...next('WIRE FEE', 1500)])).toEqual(['wire fee 2 3000']);
    });

    it('only for the ones that were there, when they are a penalty', () => {
      for (const [words, name] of [['OVERDRAFT FEE', 'overdraft fee'], ['RETURNED ITEM FEE', 'returned item fee'], ['LATE FEE', 'late fee'], ['OVERDRAFT FEE FOR A $20.00 ITEM', 'overdraft fee']] as const) {
        expect(names(said(words, 3500))).toBeUndefined();
        expect(names([...said(words, 3500), ...next(words, 3500), line('2027-02-05', words, -3500)])).toEqual([`${name} 3 10500`]);
      }
    });
  });

  it('are counted quickly, also when thousands of them came back', () => {
    const rows = Array.from({ length: 20000 }, (_, at) => line(dayOf(numberOf('2017-01-01') + Math.floor(at / 6)), at % 2 ? 'ATM FEE' : 'ATM FEE REBATE', at % 2 ? -300 : 300, 'Fees & Interest'));
    const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number } } };
    const before = process.cpuUsage().user;
    findFees(rows);
    // 30 when this was written, and 700 before
    expect((process.cpuUsage().user - before) / 1000).toBeLessThan(350);
  });
});
