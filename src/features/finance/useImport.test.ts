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

it('finds an account again whose name or kind is from before, or was changed since', () => {
  // 'Chase checking' is what we called it before, and a new file is called 'Chase bank account'
  expect(suggestedName(file({ bank: 'Chase' }), 'checking')).toBe('Chase bank account');
  expect(knownAccount(accounts, file({ bank: 'Chase' }), 'Chase bank account')?.id).toBe('c');
  // the person has made savings of it, and the file still says checking
  const changed = accounts.map((one) => (one.id === 'd' ? { ...one, kind: 'savings' as const } : one));
  expect(knownAccount(changed, file({ lastDigits: '4417', kind: 'checking' }), '')?.id).toBe('d');
  // a card with the same digits is another one
  expect(knownAccount(changed, file({ lastDigits: '4417', kind: 'card' }), '')).toBeUndefined();
  expect(knownAccount(changed, file({ lastDigits: '4417', kind: 'other' }), '')?.id).toBe('d');
});

it('gives a new account a name of its own', () => {
  expect(freeName(accounts, 'Card')).toBe('Card');
  expect(freeName(accounts, 'account')).toBe('account 2');
  expect(freeName(accounts, 'Chase bank account')).toBe('Chase bank account 2');
  expect(freeName([...accounts, { id: 'e', name: 'Account 2', kind: 'other' }], 'Account')).toBe('Account 3');
});
