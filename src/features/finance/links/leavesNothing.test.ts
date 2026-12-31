// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { EMPTY_FINANCE, type FinanceData } from '../../../domain/finance/types';

// Statements lie in the large store of the browser, which the pages of these tests do not have. This one keeps things
// the same way: by name, and a whole range of names can be deleted at once.
const [ANN, BEN] = ['aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002'];
interface Range { from: string; to: string }
const large = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../../core/storage/database', () => {
  const within = (key: string, what: string | Range) => (typeof what === 'string' ? key === what : key >= what.from && key <= what.to);
  const keys = (what?: string | Range) => [...large.keys()].filter((key) => !what || within(key, what));
  const db = {
    get: async (_: string, key: string) => structuredClone(large.get(key)),
    put: async (_: string, value: unknown, key: string) => void large.set(key, structuredClone(value)),
    delete: async (_: string, what: string | Range) => keys(what).forEach((key) => large.delete(key)),
    getAllKeys: async (_: string, what?: Range) => keys(what)
  };
  return { STORE_NAME: 'kv', getDb: async () => db };
});

const statement = (name: string): FinanceData => ({
  ...EMPTY_FINANCE, rows: [{ id: name, accountId: 'a', importId: 'i', date: '2026-12-01', description: `RENT FOR ${name}`, amount: -145000 }]
});
const secret = (byte: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(byte)));
const everything = () => [...[...large].map((one) => JSON.stringify(one)), JSON.stringify({ ...localStorage })].join('\n');

/** The app as a tab that was just opened, with this person in it. */
async function openTab(uid: string | null) {
  vi.resetModules();
  const [{ localStore }, { setActiveUserScopeId }, { loadAccountKey }, { accountSettled }, { forgetAccount, tidyDevice }, finance] = await Promise.all([
    import('../../../core/storage/localStore'), import('../../../core/storage/scope'), import('../../../core/storage/accountKey'),
    import('../../../core/storage/accountStore'), import('../../../core/storage/leftovers'), import('../store')
  ]);
  setActiveUserScopeId(uid);
  if (uid) await loadAccountKey(uid, 'https://mock.supabase.co', {});
  return { localStore, setActiveUserScopeId, accountSettled, forgetAccount, tidyDevice, ...finance };
}

beforeEach(() => {
  large.clear();
  localStorage.clear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('IDBKeyRange', { bound: (from: string, to: string): Range => ({ from, to }) });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
    String(url).endsWith('/rpc/account_device_key') ? Response.json(secret(7)) : new Response(null, { status: 503 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('removes the statements of a deleted account from the large store, and of nobody else', async () => {
  for (const [uid, name] of [[ANN, 'ANN'], [BEN, 'BEN'], [null, 'GUEST']] as const) {
    const tab = await openTab(uid);
    expect(await tab.changeFinance(() => statement(name))).toBe(true);
    await tab.accountSettled();
  }
  const ofAnn = () => [...large.keys()].filter((key) => key.includes(ANN));
  expect(ofAnn()).toEqual([`karthik_pg_sealed_v1::${ANN}::${STORAGE_KEYS.FINANCE}::device`]);
  // Encrypted for whoever has an account. A guest has no key.
  expect(everything()).not.toMatch(/RENT FOR (ANN|BEN)/);

  const tab = await openTab(ANN);
  // The app closes the account first, as after a real deletion.
  tab.setActiveUserScopeId(null);
  await tab.forgetAccount(ANN);
  expect(everything()).not.toContain(ANN);
  expect([...large.keys()].filter((key) => key.includes(STORAGE_KEYS.FINANCE))).toHaveLength(2);
  expect((await tab.localStore.get(STORAGE_KEYS.FINANCE, EMPTY_FINANCE)).rows[0]!.description).toBe('RENT FOR GUEST');
});

it('removes them also when they were changed right before the account goes', async () => {
  const tab = await openTab(ANN);
  await tab.changeFinance(() => statement('ANN'));
  void tab.changeFinance((now) => ({ ...now, rows: [...now.rows, ...statement('LATE').rows] }));
  tab.setActiveUserScopeId(null);
  await tab.forgetAccount(ANN);
  // In turns, not in milliseconds: the late change needs a fixed number of steps, however busy the machine is.
  for (let turn = 0; turn < 40; turn += 1) await new Promise((resolve) => { setTimeout(resolve); });
  expect(everything()).not.toContain(ANN);
  expect((await tab.loadFinance()).rows).toEqual([]);
});

it('keeps the statements of a signed-out account for 30 days, and those of a guest for good', async () => {
  for (const uid of [ANN, null]) {
    const tab = await openTab(uid);
    await tab.changeFinance(() => statement('KEPT'));
    await tab.accountSettled();
  }
  const days = (count: number) => vi.spyOn(Date, 'now').mockReturnValue(start + count * 24 * 60 * 60 * 1000);
  const start = Date.now();
  const left = () => [...large.keys()].filter((key) => key.includes(STORAGE_KEYS.FINANCE)).length;
  const tab = await openTab(BEN);
  days(29);
  await tab.tidyDevice(BEN);
  expect(left()).toBe(2);
  days(31);
  await tab.tidyDevice(BEN);
  expect(everything()).not.toContain(ANN);
  expect(left()).toBe(1);
});
