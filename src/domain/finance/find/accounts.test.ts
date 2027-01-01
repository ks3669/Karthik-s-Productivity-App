import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStatement } from '../read';
import { CATEGORIES, type Account, type Category, type Transaction } from '../types';
import { byAccount, linesFor, lookOf } from './accounts';
import { arrivedOnCard, paysCard } from './cardPayments';
import { dayOf, numberOf } from './days';
import { dice, line, madeUpAccount } from './madeUp.test.help';
import { partsOf, stretchOf, stretchSum } from './period';
import { countedAs } from './sums';

const BANK: Account = { id: 'bank', name: 'Checking', kind: 'checking', lastDigits: '4821' };
const SAVINGS: Account = { id: 'savings', name: 'Savings', kind: 'savings', lastDigits: '1188' };
const CARD: Account = { id: 'card', name: 'Card', kind: 'card', lastDigits: '9931' };
const OTHER: Account = { id: 'other', name: 'Other card', kind: 'card', lastDigits: '7730' };
const ALL = [BANK, SAVINGS, CARD, OTHER];

/** One line on one of the accounts. Lines of one account are from one file. */
const on = ({ id }: Account) => (date: string, description: string, amount: number, category?: Category, more: Partial<Transaction> = {}): Transaction =>
  line(date, description, amount, category, { accountId: id, importId: `file of ${id}`, ...more });
const [bank, savings, card, other] = [on(BANK), on(SAVINGS), on(CARD), on(OTHER)];

const data = (...rows: Transaction[]) => ({
  rows: rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
  accounts: ALL.filter(({ id }) => rows.some(({ accountId }) => accountId === id))
});
type Data = ReturnType<typeof data>;

const december = stretchOf('2026-12', 'month');
const top = (all: Data, only?: string, stretch = december) => {
  const { in: into, out } = stretchSum(linesFor(all, only), stretch);
  return { in: into, out };
};
const parts = (all: Data, only?: string) => partsOf(linesFor(all, only), december).map(({ label, amount, count }) => [label, amount, count]);
const sumsOf = (all: Data, id: string, stretch = december) => {
  const { account, ...sums } = byAccount(all, stretch).find(one => one.account.id === id)!;
  return Object.fromEntries(Object.entries(sums).filter(([, cents]) => cents));
};

/** A whole month of both: a salary, rent and food, and a card on which shops were paid. */
const salary = () => bank('2026-12-11', 'BRIGHTWATER LOGISTICS PAYROLL', 400000, 'Income');
const rent = () => bank('2026-12-01', 'MAPLE COURT APTS', -150000, 'Housing');
const shopping = () => [card('2026-12-01', 'HARBOR OUTFITTERS 0112', -30000, 'Shopping'), card('2026-12-29', 'GREENLEAF MARKET 04', -20000, 'Groceries')];
const PAYS = 'CHASE CREDIT CRD AUTOPAY PPD ID: 4760039224';
const THANKS = 'Payment Thank You-Mobile';

describe('a payment to a credit card', () => {
  it('counts nowhere when its other half is on the card', () => {
    const all = data(salary(), rent(), ...shopping(), bank('2026-12-14', PAYS, -50000), card('2026-12-15', THANKS, 50000, 'Transfer'));
    expect(top(all)).toEqual({ in: 400000, out: 200000 });
    expect(top(all, 'bank')).toEqual({ in: 400000, out: 150000 });
    expect(top(all, 'card')).toEqual({ in: 0, out: 50000 });
    expect(sumsOf(all, 'bank')).toEqual({ in: 400000, out: 150000, toCards: 50000 });
    expect(sumsOf(all, 'card')).toEqual({ out: 50000, paid: 50000 });
  });
  it('is money out with the name "Credit card" when only the bank account is here', () => {
    for (const [words, category] of [[PAYS], ['Payment to Chase card ending in 9931 12/14', 'Transfer'], ['CAPITAL ONE CRCARDPMT CA0123', 'Unclear']] as Array<[string, Category?]>) {
      const all = data(salary(), rent(), bank('2026-12-14', words, -50000, category));
      expect(top(all)).toEqual({ in: 400000, out: 200000 });
      expect(top(all, 'bank')).toEqual(top(all));
      expect(parts(all)).toEqual([['Housing', 150000, 1], ['Credit card', 50000, 1]]);
      expect(sumsOf(all, 'bank')).toEqual({ in: 400000, out: 200000 });
    }
  });
  it('keeps the category that somebody gave it, and counts as it says', () => {
    const paid = (category: Category, categoryBy: Transaction['categoryBy']) => data(rent(), bank('2026-12-14', PAYS, -50000, category, { categoryBy }));
    expect(parts(paid('Loans & Debt', 'model'))).toEqual([['Housing', 150000, 1], ['Loans & Debt', 50000, 1]]);
    expect(parts(paid('Loans & Debt', 'you'))).toEqual([['Housing', 150000, 1], ['Loans & Debt', 50000, 1]]);
    // Transfer by hand is the way to say that it does not count
    expect(parts(paid('Transfer', 'you'))).toEqual([['Housing', 150000, 1]]);
    expect(parts(paid('Transfer', 'model'))).toEqual([['Housing', 150000, 1], ['Credit card', 50000, 1]]);
  });
  it('is taken back out of a category when the other half is there, but never against the word of the person', () => {
    const all = (categoryBy: Transaction['categoryBy']) =>
      data(rent(), ...shopping(), bank('2026-12-14', PAYS, -50000, 'Loans & Debt', { categoryBy }), card('2026-12-15', THANKS, 50000, 'Transfer'));
    expect(top(all('model')).out).toBe(200000);
    expect(top(all('you')).out).toBe(250000);
  });
  it('counts again when the lines of the card go, and no more when they come', () => {
    const alone = data(salary(), rent(), bank('2026-12-14', PAYS, -50000));
    expect(top(alone).out).toBe(200000);
    const both = { rows: [...alone.rows, ...shopping(), card('2026-12-15', THANKS, 50000)], accounts: [BANK, CARD] };
    expect(top(both).out).toBe(200000);
    expect(parts(both).map(([label]) => label)).toEqual(['Housing', 'Shopping', 'Groceries']);
    expect(top({ ...both, rows: alone.rows }).out).toBe(200000);
    expect(parts({ ...both, rows: alone.rows }).map(([label]) => label)).toEqual(['Housing', 'Credit card']);
  });
});

describe('two halves', () => {
  /** True when the two are one movement. */
  const isPair = (paid: string, arrived: string, amount = 50000, words = PAYS, more: Partial<Transaction> = {}) => {
    const all = data(card('2026-11-01', 'HARBOR OUTFITTERS', -100, 'Shopping'), card('2027-01-31', 'HARBOR OUTFITTERS', -100, 'Shopping'),
      bank(paid, words, -50000, undefined, more), card(arrived, THANKS, amount));
    return linesFor(all, 'bank').every(row => countedAs(row).as === 'neither');
  };

  it('are a few days apart, and the card can be the first', () => {
    for (const arrived of ['2026-12-09', '2026-12-14', '2026-12-16', '2026-12-21']) expect(isPair('2026-12-14', arrived)).toBe(true);
    for (const arrived of ['2026-12-08', '2026-12-22', '2026-11-14']) expect(isPair('2026-12-14', arrived)).toBe(false);
  });
  it('have the same amount to the cent', () => {
    expect(isPair('2026-12-14', '2026-12-15', 50001)).toBe(false);
    expect(isPair('2026-12-14', '2026-12-15', 49999)).toBe(false);
  });
  it('are found whatever the bank writes, because the card says that it was paid', () => {
    for (const words of ['PAYMENT', 'E-PAYMENT', 'BILL PAYMENT', 'CHECK 1023', 'NORTHWIND FCU ONLINE 0042', 'ONLINE TRANSFER 77120'])
      expect([words, isPair('2026-12-14', '2026-12-15', 50000, words)]).toEqual([words, true]);
    // also when a model took the name of the bank for something else
    for (const category of ['Loans & Debt', 'Services', 'Fees & Interest', 'Unclear', 'Transfer'] as const)
      expect([category, isPair('2026-12-14', '2026-12-15', 50000, 'NORTHWIND FCU ONLINE 0042', { category, categoryBy: 'model' })]).toEqual([category, true]);
  });
  it('are not found in a line that is clearly something else and only costs as much', () => {
    const is = (words: string, more?: Partial<Transaction>) => isPair('2026-12-14', '2026-12-15', 50000, words, more);
    // a shop or a company that somebody found, and a person
    expect(is('HARBOR OUTFITTERS 0112', { company: 'Harbor Outfitters', category: 'Shopping', categoryBy: 'model' })).toBe(false);
    expect(is('COMCAST CABLE PAYMENT', { company: 'Comcast' })).toBe(false);
    for (const words of ['ATM WITHDRAWAL', 'ZELLE PAYMENT TO SAM SAMPLE', 'VENMO PAYMENT 1032', 'DISCOVER STUDENT LOAN PAYMENT', 'MONTHLY SERVICE FEE', 'WIRE TRANSFER OUT 0099', 'CASH APP*SAM SAMPLE'])
      expect([words, is(words)]).toEqual([words, false]);
    // what the person or a rule of the person's own said
    expect(is('NORTHWIND FCU ONLINE 0042', { category: 'Housing', categoryBy: 'you' })).toBe(false);
    expect(is('NORTHWIND FCU ONLINE 0042', { category: 'Housing', categoryBy: 'rule' })).toBe(false);
  });
  it('belong together one to one, the nearest first', () => {
    const around = [card('2026-11-01', 'HARBOR OUTFITTERS', -100, 'Shopping'), card('2027-01-31', 'HARBOR OUTFITTERS', -100, 'Shopping')];
    // three payments and two halves: one is for another card
    const all = data(...around, ...['2026-12-04', '2026-12-09', '2026-12-14'].map(date => bank(date, PAYS, -10000)),
      card('2026-12-05', THANKS, 10000), card('2026-12-15', THANKS, 10000));
    const counted = linesFor(all, 'bank').map(row => [row.date, countedAs(row).as]);
    expect(counted).toEqual([['2026-12-04', 'neither'], ['2026-12-09', 'out'], ['2026-12-14', 'neither']]);
    // a line that says it is for a card comes before one that could be anything
    const unclear = data(...around, bank('2026-12-15', 'PAYMENT', -10000), bank('2026-12-12', PAYS, -10000), card('2026-12-15', THANKS, 10000));
    expect(linesFor(unclear, 'bank').map(row => countedAs(row).as)).toEqual(['neither', 'out']);
    // and one that nobody knows comes before one for which a model has a category, also when that one is nearer
    const shop = data(...around, bank('2026-12-15', 'BLUE KITE 77', -10000, 'Shopping', { categoryBy: 'model' }), bank('2026-12-12', 'PAYMENT', -10000), card('2026-12-15', THANKS, 10000));
    expect(linesFor(shop, 'bank').map(row => countedAs(row).as)).toEqual(['neither', 'out']);
  });
  it('can be on any two cards and come from any account', () => {
    const all = data(
      ...[card, other].flatMap(of => [of('2026-11-01', 'HARBOR OUTFITTERS', -100, 'Shopping'), of('2027-01-31', 'HARBOR OUTFITTERS', -100, 'Shopping')]),
      bank('2026-12-04', 'DISCOVER E-PAYMENT 1234', -7000), other('2026-12-04', 'INTERNET PAYMENT - THANK YOU', 7000),
      savings('2026-12-08', PAYS, -9000), card('2026-12-09', THANKS, 9000)
    );
    expect(top(all)).toEqual({ in: 0, out: 0 });
    expect(['card', 'other'].map(id => sumsOf(all, id))).toEqual([{ paid: 9000 }, { paid: 7000 }]);
    expect(['bank', 'savings'].map(id => sumsOf(all, id))).toEqual([{ toCards: 7000 }, { toCards: 9000 }]);
  });
  it('are never on one and the same account', () => {
    const all = data(rent(), bank('2026-12-14', PAYS, -50000), bank('2026-12-15', 'ELECTRONIC PAYMENT RECEIVED', 50000));
    expect(parts(all)).toEqual([['Housing', 150000, 1], ['Credit card', 50000, 1]]);
  });
  it('are found as well while nobody knows that the account is a card', () => {
    const all = data(rent(), ...shopping(), bank('2026-12-14', PAYS, -50000), card('2026-12-15', THANKS, 50000));
    const unknown = { ...all, accounts: [BANK, { ...CARD, kind: 'other' as const }] };
    expect(top(unknown)).toEqual({ in: 0, out: 200000 });
    // words that say less are only sure on a card, and the same lines count anew once the person has said that it is one
    const mobile = { ...all, rows: all.rows.map(row => (row.description === THANKS ? { ...row, description: 'MOBILE PAYMENT' } : row)) };
    expect(top({ ...mobile, accounts: unknown.accounts })).toEqual({ in: 50000, out: 250000 });
    expect(top(mobile)).toEqual({ in: 0, out: 200000 });
  });
  it('do not change how much a payment between the own accounts is', () => {
    const all = data(bank('2026-12-05', 'Online Transfer to SAV ...1188', -30000, 'Transfer'), savings('2026-12-05', 'Online Transfer from CHK ...4821', 30000, 'Transfer'));
    expect(top(all)).toEqual({ in: 0, out: 0 });
    expect([sumsOf(all, 'bank'), sumsOf(all, 'savings')]).toEqual([{ toOwn: 30000 }, { fromOwn: 30000 }]);
  });
});

describe('the end of the lines of a card', () => {
  /** The card has lines from `from` to `to`, and the bank paid on `paid`. What went out besides what was bought with the card. */
  const counted = (from: string, to: string, paid: string, ...more: Transaction[]) => {
    const all = data(card(from, 'HARBOR OUTFITTERS', -100, 'Shopping'), card(to, 'HARBOR OUTFITTERS', -100, 'Shopping'), bank(paid, PAYS, -50000), ...more);
    return linesFor(all, 'bank').filter(({ date }) => date === paid).map(row => countedAs(row).as)[0];
  };
  it('can come before the card has booked the payment, and then it does not count', () => {
    expect(counted('2026-12-01', '2026-12-31', '2026-12-30')).toBe('neither');
    expect(counted('2026-12-01', '2026-12-29', '2026-12-31')).toBe('neither');
  });
  it('is no reason when the payment is long after it, or before the first line', () => {
    expect(counted('2026-12-01', '2026-12-10', '2026-12-30')).toBe('out');
    expect(counted('2026-12-03', '2026-12-31', '2026-12-01')).toBe('out');
    expect(counted('2026-12-01', '2026-12-31', '2026-12-10')).toBe('out');
  });
  it('is a gap between two files as well', () => {
    const october = ['2026-10-02', '2026-10-31'].map(date => card(date, 'HARBOR OUTFITTERS', -100, 'Shopping', { importId: 'october' }));
    expect(counted('2026-12-01', '2026-12-31', '2026-10-30', ...october)).toBe('neither');
    expect(counted('2026-12-01', '2026-12-31', '2026-11-15', ...october)).toBe('out');
    // the next file begins right behind it, so nothing is missing
    const november = ['2026-11-02', '2026-11-29'].map(date => card(date, 'HARBOR OUTFITTERS', -100, 'Shopping', { importId: 'november' }));
    expect(counted('2026-12-01', '2026-12-31', '2026-10-30', ...october, ...november)).toBe('out');
    // neither is it when the next file has the last days of this one again
    const again = october.map(row => ({ ...row, alsoIn: ['november'] }));
    expect(counted('2026-12-01', '2026-12-31', '2026-10-30', ...again, november[1]!)).toBe('out');
  });
  it('says nothing about another card', () => {
    const last = (words: string, ...more: Transaction[]) => {
      const all = data(card('2026-11-01', 'HARBOR OUTFITTERS', -100, 'Shopping'), card('2026-12-31', 'HARBOR OUTFITTERS', -100, 'Shopping'), ...more, bank('2026-12-30', words, -50000));
      return countedAs(linesFor(all, 'bank').at(-1)!).as;
    };
    expect(last('Payment to Chase card ending in 9931 12/30')).toBe('neither');
    expect(last('Payment to Chase card ending in 5512 12/30')).toBe('out');
    // in November these words had their other half on this card
    const before = [bank('2026-11-30', PAYS, -7000), card('2026-12-01', THANKS, 7000)];
    expect(last(PAYS, ...before)).toBe('neither');
    expect(last('DISCOVER E-PAYMENT 5678', ...before)).toBe('out');
    // and these had none, on a day that the lines of the card do show
    expect(last('DISCOVER E-PAYMENT 5678', bank('2026-11-20', 'DISCOVER E-PAYMENT 1234', -7000))).toBe('out');
  });
});

describe('money that arrives on a card', () => {
  const arrived = (words: string, category?: Category, more: Partial<Transaction> = {}) => data(...shopping(), card('2026-12-20', words, 5900, category, more));
  it('is never income', () => {
    for (const [words, category] of [
      [THANKS, 'Transfer'], ['CAPITAL ONE MOBILE PYMT'], ['ONLINE PAYMENT'], ['MOBILE PAYMENT', 'Income'], ['PAYMENT', 'Loans & Debt'], ['ELECTRONIC PAYMENT', 'Income'], ['ACH PAYMENT RECEIVED', 'Income'], ['CASHBACK BONUS REDEMPTION', 'Income'],
      ['STATEMENT CREDIT'], ['CREDIT'], ['ZELLE FROM SAM SAMPLE'], ['HARBOR OUTFITTERS 0112'], ['HARBOR OUTFITTERS 0112', 'Income']
    ] as Array<[string, Category?]>) {
      const all = arrived(words, category);
      expect([words, top(all).in, top(all, 'card').in]).toEqual([words, 0, 0]);
    }
  });
  it('pays the card, or it comes back from a shop and is taken off there', () => {
    expect(sumsOf(arrived('ONLINE PAYMENT'), 'card')).toEqual({ out: 50000, paid: 5900 });
    for (const category of [undefined, 'Unclear', 'Shopping'] as const) {
      const all = arrived('HARBOR OUTFITTERS 0112', category);
      expect(sumsOf(all, 'card')).toEqual({ out: 44100, back: 5900 });
      expect(parts(all, 'card')).toEqual([['Shopping', 24100, 1], ['Groceries', 20000, 1]]);
    }
  });
  it('is taken off where something was last bought at that shop on that card', () => {
    const bought = (date: string, category: Category, of = card) => of(date, 'HARBOR OUTFITTERS 0112', -6000, category);
    const all = data(bought('2026-12-02', 'Shopping'), bought('2026-12-10', 'Home'), card('2026-12-20', 'HARBOR OUTFITTERS 0112', 5900), bought('2026-12-22', 'Pets'), bought('2026-12-15', 'Travel', other));
    expect(parts(all)).toEqual([['Pets', 6000, 1], ['Shopping', 6000, 1], ['Travel', 6000, 1], ['Home', 100, 1]]);
  });
  it('pays the card when the bank wrote it, whatever a model says, and a shop may have such a word in its name', () => {
    expect(sumsOf(arrived('BRANCH PAYMENT', 'Services', { categoryBy: 'model' }), 'card')).toEqual({ out: 50000, paid: 5900 });
    expect(sumsOf(arrived('COPPER PAYMENT LANTERN', 'Shopping', { categoryBy: 'model' }), 'card')).toEqual({ out: 44100, back: 5900 });
  });
  it('takes no purchase with it when it is only a reward', () => {
    const all = data(...shopping(), bank('2026-12-19', 'BLUE KITE 77', -5900), card('2026-12-20', 'CASHBACK BONUS REDEMPTION', 5900, 'Income'));
    expect(top(all)).toEqual({ in: 0, out: 55900 });
  });
  it('stays income when the person says so', () => {
    expect(sumsOf(arrived('HARBOR OUTFITTERS 0112', 'Income', { categoryBy: 'you' }), 'card')).toEqual({ in: 5900, out: 50000 });
    expect(top(arrived('CASHBACK BONUS REDEMPTION', 'Income', { categoryBy: 'you' })).in).toBe(5900);
  });
  it('is less when the bank gave a payment back', () => {
    const all = data(...shopping(), card('2026-12-10', THANKS, 50000, 'Transfer'), card('2026-12-12', 'RETURNED PAYMENT', -50000, 'Transfer'), card('2026-12-15', THANKS, 50000, 'Transfer'));
    expect(sumsOf(all, 'card')).toEqual({ out: 50000, paid: 50000 });
  });
  it('is money in only as far as more came back in a category than was spent, as everywhere', () => {
    const all = data(...shopping(), card('2026-12-20', 'HARBOR OUTFITTERS 0112', 41000, 'Shopping'));
    expect(sumsOf(all, 'card')).toEqual({ in: 11000, out: 20000, back: 41000 });
    // the same for a shop where nothing was bought since the lines begin
    expect(sumsOf(arrived('COPPER LANTERN SHOP'), 'card')).toEqual({ in: 5900, out: 50000, back: 5900 });
  });
});

describe('the look', () => {
  it('is that of a card when nothing else is there or nothing else is picked', () => {
    const both = data(rent(), ...shopping());
    expect([lookOf(both), lookOf(both, 'bank'), lookOf(both, 'card')]).toEqual(['all', 'all', 'card']);
    expect([lookOf(data(...shopping())), lookOf(data(...shopping(), other('2026-12-04', 'HARBOR', -100))), lookOf(data(rent())), lookOf(data())]).toEqual(['card', 'card', 'all', 'all']);
    // an account whose lines are all gone says nothing
    expect(lookOf({ rows: shopping(), accounts: [BANK, CARD] })).toBe('card');
  });
  it('leaves accounts out that have no line in the stretch, and keeps their order', () => {
    const all = data(...shopping(), rent(), savings('2026-11-04', 'INTEREST PAID', 12, 'Income'));
    expect(byAccount(all, december).map(({ account }) => account.id)).toEqual(['bank', 'card']);
  });
  it('gives the very same lines back when nothing is different, and changes no line that is saved', () => {
    const plain = data(salary(), rent());
    expect(linesFor(plain)).toBe(plain.rows);
    const all = data(salary(), rent(), bank('2026-12-14', PAYS, -50000));
    all.rows.forEach(row => Object.freeze(row));
    const rows = linesFor(all);
    expect(JSON.parse(JSON.stringify(rows))).toEqual(JSON.parse(JSON.stringify(all.rows)));
    expect(structuredClone(rows)).toEqual(structuredClone(all.rows));
    expect(rows.filter((row, index) => row !== all.rows[index])).toHaveLength(1);
    // the name of the box is no category of a line, so neither the device nor a backup file ever gets it
    expect(parts(all).map(([label]) => label)).toContain('Credit card');
    expect(JSON.stringify(rows)).not.toContain('Credit card');
    expect(rows.every(({ category }) => !category || CATEGORIES.includes(category))).toBe(true);
    expect(parts({ ...all, rows: structuredClone(rows) })).toEqual(parts(all));
  });
});

describe('the words of the bank', () => {
  const pays = (words: string) => paysCard(bank('2026-12-14', words, -50000));
  it('say that a card was paid', () => {
    for (const words of [
      PAYS, 'CHASE CREDIT CRD EPAY WEB ID: 5760039224', 'CITI CARD ONLINE PAYMENT WEB ID: CITICTP', 'CITI AUTOPAY PAYMENT 081234567', 'CAPITAL ONE MOBILE PMT 3X12',
      'CAPITAL ONE DES:CRCARDPMT ID:3X12 INDN:SAM SAMPLE', 'AMERICAN EXPRESS ACH PMT M1234', 'AMEX EPAYMENT ACH PMT W1234', 'DISCOVER DES:E-PAYMENT ID:1234',
      'BK OF AMER VISA ONLINE PMT CKF123', 'BANK OF AMERICA CREDIT CARD Bill Payment', 'Online Banking payment to CRD 9931 Confirmation# 123', 'BARCLAYCARD US CREDITCARD 1234',
      'SYNCHRONY BANK PAYMENT 604', 'APPLECARD GSBANK PAYMENT 12345', 'WF Credit Card AUTO PAY 251212', 'US BANK CREDIT CARD PAYMENT', 'CARDMEMBER SERV WEB PYMT',
      'ONLINE TRANSFER TO CREDIT CARD ...9931', 'TARGET CARD SRVC BILL PAY', 'BILL PAY CHASE CARD SERVICES',
      'CHASE CREDIT CRD AUTOPAY PPD ID: 0', 'CAPITAL ONE MOBILE PMT WEB ID: 0', 'CAPITAL ONE CRCARDPMT PPD ID: 0', 'AMERICAN EXPRESS ACH PMT M1234 WEB ID: 0',
      'AMEX EPAYMENT ACH PMT', 'DISCOVER E-PAYMENT 1234 WEB ID: 0', 'APPLECARD GSBANK PAYMENT 1234', 'BK OF AMER VISA ONLINE PMT', 'WELLS FARGO CARD CCPYMT',
      'BARCLAYCARD US CREDITCARD', 'SYNCHRONY BANK PAYMENT', 'CHASE CREDIT CRD EPAY', 'CITI CARD ONLINE PAYMENT WEB ID: 0', 'CITI AUTOPAY PAYMENT',
      'Online Banking payment to CRD 9931 Confirmation# 1', 'Payment to Chase card ending in 9931',
      'WITHDRAWAL BREAD FINANCIAL - EPAY', 'ELECTRONIC WITHDRAWAL AMZ_STORECRD_PMT', 'AMAZON CORP SYF PAYMNT 604578', 'ACH PMT TARGET CARD PAYMENT', 'US BANK CARD AUTO PYMT',
      'BK OF AMER VISA DES:ONLINE PMT ID:0937', 'CITICARDS AUTOPAY 261127', 'EFT DEBIT DISCOVER DC PYMNTS', 'WEB AUTHORIZED PMT COMENITY BANK', 'DSNB MACYS AUTO PYMT',
      'KOHLS CARD PAYMENT', 'PREMIER BANKCARD EPAY 2332280', 'FIRST NATIONAL BANK OMAHA CC PAYMENT', 'ONLINE TRANSFER TO WELLS FARGO ACTIVE CASH CARD XXXXXX1234 REF #IB0ABC'
    ]) {
      expect([words, pays(words)]).toEqual([words, true]);
      // the name of a bank that somebody found takes nothing away from what the line says
      expect([words, paysCard(bank('2026-12-14', words, -50000, 'Transfer', { company: 'Capital One', categoryBy: 'model' }))]).toEqual([words, true]);
    }
  });
  it('say nothing of a card', () => {
    for (const words of [
      'PAYMENT', 'GEICO *AUTO AUTOPAY', 'VERIZON WIRELESS PAYMENTS', 'CITI BIKE NYC APPLE PAY ENDING IN 1234', 'CAPITAL ONE AUTO CARPAY', 'DISCOVER STUDENT LOAN PAYMENT',
      'WELLS FARGO HOME MTG AUTO PAY', 'DEBIT CARD PURCHASE HARBOR OUTFITTERS', 'PURCHASE AUTHORIZED ON 12/12 CREDIT CARD SHOP', 'ZELLE PAYMENT TO SAM SAMPLE',
      'ONLINE TRANSFER TO SAV ...1188', 'CHECK 1023', 'CREDIT CARD ANNUAL FEE', 'GIFT CARD SERVICES', 'HALLMARK CARD SHOP', 'DISCOVERY PLUS PAYMENT',
      'CREDIT CARD CASH ADVANCE', 'FTB CREDIT CARD PMT', 'GREEN CARD PAYMENT', 'TARGET CARD 0000 APPLE PAY', 'TRANSFER TO PREPAID CARD XXXX1234', 'COMENITY DIRECT PAYMENT',
      // these can as well be a loan or a shop, so they are left alone
      'BANK OF AMERICA ONLINE PMT', 'HOME DEPOT AUTO PYMT', 'WEB AUTHORIZED PMT CAPITAL ONE', 'NAVY FEDERAL ONLINE PMT'
    ]) expect([words, pays(words)]).toEqual([words, false]);
    // money that comes is no payment that goes
    expect(paysCard(bank('2026-12-14', PAYS, 50000))).toBe(false);
  });
  it('mean more on an account that is a card', () => {
    const mobile = card('2026-12-14', 'MOBILE PAYMENT', 50000);
    expect([arrivedOnCard(mobile, true), arrivedOnCard(mobile, false)]).toEqual([true, false]);
    expect(arrivedOnCard(card('2026-12-14', 'PAYMENT REVERSAL', 50000), true)).toBe(false);
  });
});

describe('two statements of one person', () => {
  /** The lines of a made-up file, before anybody has said what they are. */
  const fileOf = (of: Account, name: string): Transaction[] => {
    const file = readStatement(readFileSync(new URL(`../read/samples/${name}`, import.meta.url), 'utf8'), name);
    return 'problem' in file ? [] : file.lines.map((one, index) => ({ ...one, id: `${of.id} ${index}`, accountId: of.id, importId: name }));
  };
  const [own, onCard] = [fileOf(BANK, 'chase4821_sam-bank.csv'), fileOf(CARD, 'chase9931_sam-card.csv')];
  const months = ['2026-10', '2026-11', '2026-12'];
  const each = (all: Data, id: string) => months.map(month => sumsOf(all, id, stretchOf(month, 'month')));
  const tops = (all: Data, only?: string) => months.map(month => top(all, only, stretchOf(month, 'month')));

  // whoever made the files added these up by hand, without any code of the app
  it('add up to what was worked out by hand', () => {
    const all = data(...own, ...onCard);
    expect(each(all, 'bank')).toEqual([
      { in: 644508, out: 183420, toCards: 48620 },
      // 215.00 went to a card that is not here
      { in: 429672, out: 172646 + 21500, toCards: 73155 },
      { in: 433872, out: 183676, toCards: 103491, toOwn: 30000 }
    ]);
    expect(each(all, 'card')).toEqual([{ out: 73155, paid: 48620 }, { out: 103491, paid: 73155 }, { out: 74803 - 5900, back: 5900, paid: 103491 }]);
    expect(tops(all)).toEqual([{ in: 644508, out: 183420 + 73155 }, { in: 429672, out: 172646 + 21500 + 103491 }, { in: 433872, out: 183676 + 74803 - 5900 }]);
  });
  it('add up as well when one of them is not here', () => {
    expect(tops(data(...own))).toEqual([{ in: 644508, out: 183420 + 48620 }, { in: 429672, out: 172646 + 94655 }, { in: 433872, out: 183676 + 103491 }]);
    const alone = data(...onCard);
    expect(each(alone, 'card')).toEqual(each(data(...own, ...onCard), 'card'));
    expect(tops(alone).map(({ in: into }) => into)).toEqual([0, 0, 0]);
  });
  it('have the same sums when the bank names the payments in words that nobody knows', () => {
    const unknown = own.map(row => (/Payment to Chase card/.test(row.description) ? { ...row, description: 'NORTHWIND FCU ONLINE 0042' } : row));
    expect(tops(data(...unknown, ...onCard))).toEqual(tops(data(...own, ...onCard)));
  });
});

describe('many made-up lives', () => {
  const WORDS: Array<[string, string]> = [
    [PAYS, THANKS], ['CITI CARD ONLINE PAYMENT WEB ID: CITICTP', 'ONLINE PAYMENT, THANK YOU'], ['DISCOVER E-PAYMENT 1234', 'INTERNET PAYMENT - THANK YOU'],
    ['CAPITAL ONE MOBILE PMT 3X12', 'CAPITAL ONE MOBILE PYMT'], ['PAYMENT', 'PAYMENT RECEIVED']
  ];
  /** A bank account and a card in 2026. Each month the card is paid, and what was bought on it is what really went out. */
  function life(seed: number) {
    const roll = dice(seed);
    const [pays, thanks] = roll.pick(WORDS);
    const account = (of: Account, file: number) => madeUpAccount(file, '2026-01-01', '2026-12-31', { known: 0.8 }).rows
      .map(row => ({ ...row, accountId: of.id, importId: `file of ${of.id}` }));
    const own = account(BANK, seed);
    const bought = account(CARD, seed + 1000).filter(({ amount }) => amount < 0);
    const payments = Array.from({ length: 12 }, (_, month) => {
      const day = numberOf(`2026-${String(month + 1).padStart(2, '0')}-05`) + roll.whole(0, 15);
      const amount = roll.whole(20000, 300000);
      return [bank(dayOf(day), pays, -amount), card(dayOf(day + roll.whole(-3, 6)), thanks, amount)];
    });
    return { own, bought, paid: payments.map(([one]) => one!), halves: payments.map(([, one]) => one!) };
  }
  const sorted = (...lists: Transaction[][]) => data(...lists.flat());

  it('have the same sums as if nobody had written the payments down', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { own, bought, paid, halves } = life(seed);
      const [all, without] = [sorted(own, bought, paid, halves), sorted(own, bought)];
      for (const period of ['month', '3m', 'year'] as const) for (const month of ['2026-03', '2026-08', '2026-12']) {
        const stretch = stretchOf(month, period);
        for (const only of [undefined, 'bank', 'card']) expect(top(all, only, stretch)).toEqual(top(without, only, stretch));
      }
      const sums = byAccount(all, stretchOf('2026-12', 'year'));
      const whole = paid.reduce((sum, { amount }) => sum - amount, 0);
      expect(sums.map(({ toCards, paid: arrived }) => [toCards, arrived])).toEqual([[whole, 0], [0, whole]]);
    }
  });
  it('have all payments as money out when the card is not here, and nothing else changes', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { own, paid } = life(seed);
      if (paid[0]?.description === 'PAYMENT') continue;
      const stretch = stretchOf('2026-12', 'year');
      const [all, without] = [sorted(own, paid), sorted(own)];
      const whole = paid.reduce((sum, { amount }) => sum - amount, 0);
      expect(top(all, undefined, stretch)).toEqual({ in: top(without, undefined, stretch).in, out: top(without, undefined, stretch).out + whole });
      expect(linesFor(without)).toBe(without.rows);
    }
  });
  it('show for each account what byAccount says', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { own, bought, paid, halves } = life(seed);
      const all = sorted(own, bought, paid.slice(0, 7), halves.slice(3));
      const stretch = stretchOf('2026-12', '6m');
      for (const { account, in: into, out } of byAccount(all, stretch)) expect({ in: into, out }).toEqual(top(all, account.id, stretch));
    }
  });
});
