import { expect, it } from 'vitest';
import type { Account } from '../../domain/finance/types';
import { accountName, accountWords, fromWords, madeName, withKind } from './accountNames';

const account = (name: string, kind: Account['kind'], lastDigits?: string): Account => ({ id: 'a', name, kind, ...(lastDigits ? { lastDigits } : {}) });

it('makes a name of the kind and the last digits, or else of the bank', () => {
  expect(madeName({ bank: 'Chase', kind: 'checking', lastDigits: '4821' })).toBe('Bank account ··4821');
  expect(madeName({ bank: 'Chase', kind: 'card', lastDigits: '9931' })).toBe('Credit card ··9931');
  expect(madeName({ bank: 'Chase', kind: 'card' })).toBe('Chase credit card');
  expect(madeName({ bank: 'Ally', kind: 'savings' })).toBe('Ally savings account');
  expect(madeName({ bank: 'US Bank', kind: 'checking' })).toBe('US Bank account');
  expect(madeName({ bank: 'Apple Card', kind: 'card' })).toBe('Apple Card');
  expect(madeName({ bank: ' ' })).toBe('Account');
});

it('says the names that we made before in the same way', () => {
  expect(accountName(account('Chase checking', 'checking', '4821'))).toBe('Bank account ··4821');
  expect(accountName(account('Chase checking', 'checking'))).toBe('Chase bank account');
  expect(accountName(account('Chase checking 2', 'checking'))).toBe('Chase bank account 2');
  // the digits tell the two apart already
  expect(accountName(account('Chase checking 2', 'checking', '4821'))).toBe('Bank account ··4821');
  expect(accountName(account('Apple Card card', 'card'))).toBe('Apple Card');
  expect(accountName(account('US Bank account', 'card'))).toBe('US Bank credit card');
});

it('never touches a name that a person or a file has written', () => {
  for (const name of ['Everyday', 'Joint checking', 'Sam and Jordan savings', 'Northfield Bank checking', 'My card', 'Account of Sam', 'Card 4417']) {
    for (const kind of ['checking', 'savings', 'card', 'other'] as const) {
      expect(accountName(account(name, kind))).toBe(name);
      expect(withKind(account(name, kind), 'card').name).toBe(name);
    }
  }
  // 'Savings' for an account of another kind is what somebody calls it
  expect(accountName(account('Savings', 'checking'))).toBe('Savings');
});

it('adds the digits to an own name that does not have them', () => {
  expect(accountWords(account('Everyday', 'checking', '4821'))).toBe('Everyday ··4821');
  expect(accountWords(account('Card 4417', 'card', '4417'))).toBe('Card 4417');
  expect(accountWords(account('Bank account ··4821', 'checking', '4821'))).toBe('Bank account ··4821');
});

it('lets a name that we made go along with another kind, as often as somebody wants', () => {
  const start = account('Bank account ··4821', 'checking', '4821');
  const card = withKind(start, 'card');
  expect(card).toEqual({ ...start, kind: 'card', name: 'Credit card ··4821' });
  expect(withKind(withKind(card, 'savings'), 'checking')).toEqual(start);
  for (const name of ['Chase bank account', 'Chase bank account 2', 'US Bank account', 'Bank account', 'Bank account 3', 'Apple Card bank account']) {
    const one = account(name, 'checking');
    expect(withKind(withKind(withKind(one, 'card'), 'savings'), 'checking'), name).toEqual(one);
  }
  expect(withKind(account('Bank account ··4821 2', 'checking', '4821'), 'card').name).toBe('Credit card ··4821 2');
});

it('tells two accounts of one kind at two banks apart, with digits or without', () => {
  for (const kind of ['checking', 'savings', 'card'] as const) {
    const old = { checking: 'checking', savings: 'savings', card: 'card' }[kind];
    const pairs = [
      // from a file today, from before, and one of each
      [account(madeName({ bank: 'Chase', kind, lastDigits: '4821' }), kind, '4821'), account(madeName({ bank: 'Ally', kind }), kind)],
      [account(`Chase ${old}`, kind, '4821'), account(`Ally ${old}`, kind)],
      [account(`Chase ${old}`, kind), account(madeName({ bank: 'Ally', kind }), kind)],
      [account(`Chase ${old}`, kind), account(`Chase ${old} 2`, kind)]
    ];
    for (const [one, other] of pairs) expect(accountWords(one!)).not.toBe(accountWords(other!));
  }
});

it('understands the words that it writes, and leaves open what they do not say', () => {
  expect(fromWords('Bank account ··4821')).toEqual({ name: 'Bank account ··4821', kind: 'checking', lastDigits: '4821' });
  expect(fromWords('Credit card ··9931 2')).toEqual({ name: 'Credit card ··9931 2', kind: 'card', lastDigits: '9931' });
  expect(fromWords('Ally savings account')).toEqual({ name: 'Ally savings account', kind: 'savings' });
  expect(fromWords('Chase checking')).toEqual({ name: 'Chase checking', kind: 'checking' });
  expect(fromWords('Apple Card')).toEqual({ name: 'Apple Card', kind: 'card' });
  // the digits are not a part of a name that somebody wrote
  expect(fromWords('Everyday ··4417')).toEqual({ name: 'Everyday', lastDigits: '4417' });
  for (const name of ['Account', 'Chase account', 'US Bank account', 'Gift card', 'Joint checking', 'Card 4417', '··4417', 'Trip ··12345']) expect(fromWords(name)).toEqual({ name });
});
