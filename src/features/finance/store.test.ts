// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { EMPTY_FINANCE, type FinanceData } from '../../domain/finance/types';

const saved = new Map<string, unknown>();
let canSave = true;
let who: string | null = 'ann';
const left: Array<() => void> = [];

vi.mock('../../core/storage/localStore', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => (saved.has(`${who}:${key}`) ? saved.get(`${who}:${key}`) : fallback),
    set: async (key: string, value: unknown) => { saved.set(`${who}:${key}`, value); }
  }
}));
vi.mock('../../core/storage/onlyHere', () => ({ canSaveHere: () => canSave }));
vi.mock('../../core/storage/scope', () => ({
  getActiveUserScopeId: () => who,
  onAccountLeft: (listener: () => void) => { left.push(listener); }
}));

const { changeFinance, forgetFinance, loadFinance } = await import('./store');
const KEY = 'karthik_playground_finance_v1';
const withAccount = (name: string) => (now: FinanceData): FinanceData =>
  ({ ...now, accounts: [...now.accounts, { id: name, name, kind: 'checking' }] });

beforeEach(() => {
  saved.clear();
  canSave = true;
  who = 'ann';
  forgetFinance();
});

it('starts empty and saves each change on top of the one before', async () => {
  expect(await loadFinance()).toEqual(EMPTY_FINANCE);
  // Both are asked for at once. The second one must still see what the first one added.
  const both = await Promise.all([changeFinance(withAccount('one')), changeFinance(withAccount('two'))]);
  expect(both).toEqual([true, true]);
  expect((saved.get(`ann:${KEY}`) as FinanceData).accounts.map((a) => a.id)).toEqual(['one', 'two']);
});

it('changes nothing and says so when this device cannot save', async () => {
  canSave = false;
  expect(await changeFinance(withAccount('one'))).toBe(false);
  expect(saved.size).toBe(0);
  expect((await loadFinance()).accounts).toEqual([]);
});

it('counts something saved in another shape as nothing', async () => {
  saved.set(`ann:${KEY}`, { version: 7, rows: 'not a list' });
  expect(await loadFinance()).toEqual(EMPTY_FINANCE);
});

it('forgets everything when another person comes, and never saves into their account', async () => {
  await changeFinance(withAccount('ann-bank'));
  const late = changeFinance(withAccount('too-late'));
  who = 'ben';
  left.forEach((listener) => listener());
  expect(await late).toBe(false);
  expect((await loadFinance()).accounts).toEqual([]);
  expect(saved.has(`ben:${KEY}`)).toBe(false);
});
