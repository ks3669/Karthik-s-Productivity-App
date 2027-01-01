// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { Account, StatementFile } from '../../domain/finance/types';
import { freeName, knownAccount, suggestedName } from './useImport';

const file = (account: StatementFile['account']) => ({ format: 'CSV', account, lines: [], skipped: [] }) as unknown as StatementFile;
const accounts: Account[] = [
  { id: 'a', name: 'Account', kind: 'other' },
  { id: 'c', name: 'Chase checking', kind: 'checking' },
  { id: 'd', name: 'Everyday', kind: 'checking', lastDigits: '4417' }
];
const known = (account: StatementFile['account']) => knownAccount(accounts, file(account), suggestedName(file(account), account.kind ?? 'other'))?.id;

it('chooses an account only when the file says something about it', () => {
  // Two unknown banks would both be called 'Account', and one press would mix them.
  expect(suggestedName(file({}), 'other')).toBe('Account');
  expect(known({})).toBeUndefined();
  expect(known({ bank: ' ', name: ' ' })).toBeUndefined();
  expect(known({ bank: 'Chase', kind: 'checking' })).toBe('c');
  expect(known({ name: 'Account' })).toBe('a');
  expect(known({ lastDigits: '4417' })).toBe('d');
  expect(known({ lastDigits: '9999' })).toBeUndefined();
});

it('gives a new account a name of its own', () => {
  expect(freeName(accounts, 'Card')).toBe('Card');
  expect(freeName(accounts, 'account')).toBe('account 2');
  expect(freeName([...accounts, { id: 'e', name: 'Account 2', kind: 'other' }], 'Account')).toBe('Account 3');
});
