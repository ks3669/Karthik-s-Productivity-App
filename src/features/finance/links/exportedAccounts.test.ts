// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readStatement } from '../../../domain/finance/read';
import { EMPTY_FINANCE, type Account, type FinanceData, type StatementFile } from '../../../domain/finance/types';
import { accountWords, madeName, withKinds } from '../accountNames';
import { foundIn, freeName, knownAccount, withFile } from '../useImport';
import { linesAsCsv } from './export';

// Our own list can be taken in again. It knows an account only by its name, so a name must never make two accounts of one.
const read = (text: string): StatementFile => {
  const file = readStatement(text, 'finance-2027-01-02.csv');
  if ('problem' in file) throw new Error(file.problem);
  return file;
};

/** Takes a file in just as the window does when nobody changes anything in it. */
function takeIn(data: FinanceData, text: string) {
  const found = foundIn(read(text), 'finance-2027-01-02.csv');
  const known = withKinds(data).accounts;
  const account = knownAccount(known, found.file, found.fresh.name) ?? { ...found.fresh, name: freeName(known, found.fresh.name) };
  return { ...withFile(data, found, account, 2), account, isGuessed: found.isGuessed };
}

/** The data of a person with these accounts, each with three lines of its own. */
const dataOf = (accounts: Account[]): FinanceData => ({
  ...EMPTY_FINANCE, accounts,
  imports: accounts.map(({ id }) => ({ id: `i${id}`, accountId: id, fileName: `${id}.csv`, at: 1, lines: 3, from: '2026-12-10', to: '2026-12-12' })),
  rows: accounts.flatMap(({ id }, at) => [10, 11, 12].map((day) =>
    ({ id: `${id}${day}`, accountId: id, importId: `i${id}`, date: `2026-12-${day}`, description: `SHOP ${id} ${day}`, amount: -1000 - at * 100 - day })))
});
const linesOf = (data: FinanceData, { id }: Account) => data.rows.filter(({ accountId }) => accountId === id);

/** As the version from before this one wrote it: the name that is saved, and no digits. */
const asBefore = (data: FinanceData, one: Account) =>
  ['Date,Description,Company,Category,Amount,Account,Note', ...linesOf(data, one).map(({ date, description, amount }) =>
    `${date},${description},,,-${(-amount / 100).toFixed(2)},${one.name},`)].join('\r\n') + '\r\n';

const of = (id: string, name: string, kind: Account['kind'], lastDigits?: string): Account => ({ id, name, kind, ...(lastDigits ? { lastDigits } : {}) });

const today = [
  of('a', madeName({ kind: 'checking', lastDigits: '4821' }), 'checking', '4821'),
  of('b', madeName({ kind: 'card', lastDigits: '9931' }), 'card', '9931'),
  // the same digits as the first one, and it is a card
  of('c', madeName({ kind: 'card', lastDigits: '4821' }), 'card', '4821'),
  of('d', 'Everyday', 'checking', '4417'),
  of('e', 'Everyday', 'savings', '5520'),
  of('f', 'Rainy day', 'savings'),
  of('g', madeName({ bank: 'Ally', kind: 'savings' }), 'savings'),
  of('h', madeName({ bank: 'Apple Card', kind: 'card' }), 'card')
];
const before = [
  of('a', 'Chase checking', 'checking', '4821'),
  of('b', 'Chase card', 'card', '9931'),
  of('c', 'Chase card 2', 'card', '1207'),
  of('d', 'Ally savings', 'savings'),
  of('e', 'Wells Fargo account', 'other'),
  of('f', 'Account', 'other', '3310'),
  of('g', 'Everyday', 'checking', '4417')
];

describe('the list with the names of the page', () => {
  it('has the name that the page shows', () => {
    const data = dataOf([...today, ...before].map((one, at) => ({ ...one, id: `n${at}` })));
    for (const one of data.accounts) expect(linesAsCsv(linesOf(data, one), data.accounts).split('\r\n')[1]).toContain(`,${accountWords(one)},`);
  });

  it.each([['from today', today], ['from before', before]])('finds every account again, %s', (_, accounts) => {
    const data = dataOf(accounts);
    for (const one of accounts) {
      const back = takeIn(data, linesAsCsv(linesOf(data, one), data.accounts));
      expect([one.name, back.account.id, back.added, back.already]).toEqual([one.name, one.id, 0, 3]);
      expect(back.data.accounts).toEqual(accounts);
    }
  });

  it('makes the same accounts on a device that has none, one file after the other, and none twice', () => {
    const data = dataOf(today);
    let other = EMPTY_FINANCE;
    for (const round of [1, 2]) {
      for (const one of today) {
        const back = takeIn(other, linesAsCsv(linesOf(data, one), data.accounts));
        expect([round, one.name, back.added]).toEqual([round, one.name, round === 1 ? 3 : 0]);
        other = back.data;
      }
    }
    expect(other.accounts).toHaveLength(today.length);
    // A second 'Everyday' gets a number. A person's own name does not say the kind, so the window asks for it.
    const said = (one: Account) => [accountWords(one), ...(['d', 'e', 'f'].includes(one.id) ? [] : [one.kind]), one.lastDigits];
    expect(other.accounts.map((one, at) => said({ ...one, id: today[at]!.id })))
      .toEqual(today.map((one) => said(one.id === 'e' ? { ...one, name: 'Everyday 2' } : one)));
  });

  it('asks for the kind only where the name does not say it', () => {
    const data = dataOf([...today, ...before].map((one, at) => ({ ...one, id: `n${at}` })));
    const asked = data.accounts.filter((one) => takeIn(EMPTY_FINANCE, linesAsCsv(linesOf(data, one), data.accounts)).isGuessed);
    expect(asked.map(({ name }) => name)).toEqual(['Everyday', 'Everyday', 'Rainy day', 'Wells Fargo account', 'Account', 'Everyday']);
  });

  it('leads a file of the bank to the account that came with the list', () => {
    const data = dataOf(today);
    const back = takeIn(EMPTY_FINANCE, linesAsCsv(linesOf(data, today[0]!), data.accounts)).data;
    const fromBank = { ...read(asBefore(data, today[0]!)), account: { bank: 'Chase', kind: 'checking' as const, lastDigits: '4821' } };
    expect(knownAccount(back.accounts, fromBank, 'Bank account ··4821')?.id).toBe(back.accounts[0]!.id);
  });
});

describe('a list from the version before this one', () => {
  it('finds every account again, whatever the page calls it now', () => {
    const data = dataOf(before);
    for (const one of before) {
      const back = takeIn(data, asBefore(data, one));
      expect([one.name, back.account.id, back.added, back.already]).toEqual([one.name, one.id, 0, 3]);
      expect(back.data.accounts).toEqual(before);
    }
  });

  it('can be taken in where nothing is yet, with the kind that the old name says', () => {
    const data = dataOf(before);
    const made = before.filter(({ kind, name }) => kind !== 'other' && name !== 'Everyday').map((one) => takeIn(EMPTY_FINANCE, asBefore(data, one)));
    expect(made.map(({ account, isGuessed }) => [accountWords(account), account.kind, isGuessed])).toEqual([
      ['Chase bank account', 'checking', false], ['Chase credit card', 'card', false],
      ['Chase credit card 2', 'card', false], ['Ally savings account', 'savings', false]
    ]);
  });
});
