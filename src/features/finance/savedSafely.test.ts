// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Large } from '../../core/storage/pretendDatabase';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { EMPTY_FINANCE, type FinanceData } from '../../domain/finance/types';

// The real storage under the real store, with the large store of the browser pretended. Tabs are whole copies of the
// code. They share what a browser shares: the large store, localStorage, messages and locks.
const shared = vi.hoisted(() => ({ large: undefined as unknown }));
vi.mock('../../core/storage/database', async () => {
  const { Large: Store, pretendDatabase } = await import('../../core/storage/pretendDatabase');
  return pretendDatabase((shared.large ??= new Store()) as Large);
});

const [ANN, BEN] = ['aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002'];
const KEY = STORAGE_KEYS.FINANCE;
const slotOf = (uid: string) => `karthik_pg_sealed_v1::${uid}::${KEY}::device`;
const statement = (name: string): FinanceData => ({
  ...EMPTY_FINANCE,
  accounts: [{ id: `bank-${name}`, name: `Bank of ${name}`, kind: 'checking' }],
  imports: [{ id: `file-${name}`, accountId: `bank-${name}`, fileName: `${name}.csv`, at: 1, lines: 1, from: '2026-12-01', to: '2026-12-01' }],
  rows: [{ id: name, accountId: `bank-${name}`, importId: `file-${name}`, date: '2026-12-01', description: `RENT FOR ${name}`, amount: -145000 }]
});
/** Like the import of a file: what was there stays. */
const add = (name: string) => (now: FinanceData): FinanceData => {
  const one = statement(name);
  return { ...now, accounts: [...now.accounts, ...one.accounts], imports: [...now.imports, ...one.imports], rows: [...now.rows, ...one.rows] };
};
const names = ({ rows }: FinanceData) => rows.map(({ id }) => id);
const large = () => shared.large as Large;
const everything = () => [...[...large()].map((one) => JSON.stringify(one)), JSON.stringify({ ...localStorage })].join('\n');
const secret = (byte: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(byte)));
const rest = () => new Promise((resolve) => { setTimeout(resolve, 40); });

/** Locks as a browser has them, for all tabs together. */
function pretendLocks() {
  const last = new Map<string, Promise<unknown>>();
  return {
    query: async () => ({ held: [] }),
    request: async (name: string, work: () => Promise<unknown>) => {
      const mine = (last.get(name) ?? Promise.resolve()).then(work);
      last.set(name, mine.catch(() => {}));
      return mine;
    }
  };
}

let channels: BroadcastChannel[] = [];
const leaveAll: Array<() => void> = [];

/** The app in a tab that was just opened, with this person signed in. Finance itself is loaded only with `openFinance`. */
async function openTab(uid: string | null) {
  vi.resetModules();
  const [{ localStore }, scope, { loadAccountKey }, account, leftovers, session, vault, status] = await Promise.all([
    import('../../core/storage/localStore'), import('../../core/storage/scope'), import('../../core/storage/accountKey'),
    import('../../core/storage/accountStore'), import('../../core/storage/leftovers'), import('../../core/crypto/e2eeSession'),
    import('../../core/crypto/e2eeVault'), import('../../core/storage/syncStatus')
  ]);
  const signIn = async (who: string | null) => {
    scope.setActiveUserScopeId(who);
    if (!who) return;
    await loadAccountKey(who, 'https://mock.supabase.co', { who });
    // As after each sign-in: what lies on the device is looked through, and Finance may lie there already.
    await account.restoreSaved(who);
  };
  await signIn(uid);
  leaveAll.push(() => scope.setActiveUserScopeId(null));
  // Loaded now, because a later tab has copies of its own. It reads nothing before somebody asks.
  const finance = await import('./store');
  return { localStore, signIn, ...account, ...leftovers, ...session, ...vault, ...status, ...finance };
}

beforeEach(() => {
  localStorage.clear();
  large()?.clear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
  vi.stubGlobal('indexedDB', {});
  vi.stubGlobal('IDBKeyRange', { bound: (from: string, to: string) => ({ from, to }) });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.defineProperty(navigator, 'locks', { configurable: true, value: pretendLocks() });
  const Channel = globalThis.BroadcastChannel;
  vi.stubGlobal('BroadcastChannel', class extends Channel {
    constructor(name: string) {
      super(name);
      channels.push(this);
    }
  });
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) =>
    String(url).endsWith('/rpc/account_device_key')
      ? Response.json(secret(new Headers(init?.headers).get('who') === ANN ? 7 : 8)) : new Response(null, { status: 503 }));
});
afterEach(() => {
  if (large()) large().isFull = false;
  leaveAll.splice(0).forEach((leave) => leave());
  channels.forEach((channel) => channel.close());
  channels = [];
  Reflect.deleteProperty(navigator, 'locks');
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('two tabs of one person', () => {
  it('keeps what the first one imported, although the second one was signed in before that', async () => {
    const first = await openTab(ANN);
    const second = await openTab(ANN);
    expect(await first.changeFinance(add('one'))).toBe(true);
    expect(names(await second.loadFinance())).toEqual(['one']);
    expect(await second.changeFinance(add('two'))).toBe(true);
    await rest();
    expect(names(await first.loadFinance())).toEqual(['one', 'two']);
    expect(names(await (await openTab(ANN)).loadFinance())).toEqual(['one', 'two']);
  });

  it('keeps both of two changes that are made at the same moment', async () => {
    for (const who of [ANN, null]) {
      const [first, second] = [await openTab(who), await openTab(who)];
      await Promise.all([first.loadFinance(), second.loadFinance()]);
      const both = await Promise.all([first.changeFinance(add('one')), second.changeFinance(add('two')), first.changeFinance(add('three'))]);
      expect(both).toEqual([true, true, true]);
      await rest();
      for (const tab of [first, second, await openTab(who)]) expect(names(await tab.loadFinance()).sort()).toEqual(['one', 'three', 'two']);
    }
  });

  it('only reads when it hears of another one, and never saves again what it still holds', async () => {
    const first = await openTab(ANN);
    const second = await openTab(ANN);
    await second.loadFinance();
    const before = large().saves.length;
    await first.changeFinance(add('one'));
    await rest();
    expect(names(await second.loadFinance())).toEqual(['one']);
    expect(large().saves.length).toBe(before + 1);
    // New keys, as after signing in again. This tab has never heard of the second import.
    channels.forEach((channel) => channel.close());
    await first.changeFinance(add('two'));
    second.protectAgain(ANN);
    await second.accountSettled();
    expect(names(await (await openTab(ANN)).loadFinance())).toEqual(['one', 'two']);
  });

  it('sends no word of a statement to the other tabs', async () => {
    const heard: unknown[] = [];
    const spy = new BroadcastChannel('finance-saved');
    spy.onmessage = ({ data }) => heard.push(data);
    const tab = await openTab(ANN);
    await tab.changeFinance(add('one'));
    await rest();
    expect(heard).toEqual([{ from: ANN }]);
  });
});

describe('a save that does not reach the device', () => {
  it('is known to whoever asked, changes nothing, and leaves no readable copy', async () => {
    for (const who of [ANN, null]) {
      const tab = await openTab(who);
      expect(await tab.changeFinance(add('one'))).toBe(true);
      large().isFull = true;
      expect(await tab.changeFinance(add('two'))).toBe(false);
      expect(names(await tab.loadFinance())).toEqual(['one']);
      expect(everything()).not.toContain('RENT FOR two');
      expect(JSON.stringify({ ...localStorage })).not.toContain('RENT');
      large().isFull = false;
      expect(await tab.changeFinance(add('three'))).toBe(true);
      expect(names(await (await openTab(who)).loadFinance())).toEqual(['one', 'three']);
      large().clear();
    }
  });

  it('is also known to whoever uses the storage directly', async () => {
    const tab = await openTab(null);
    large().isFull = true;
    await expect(tab.localStore.set(KEY, statement('one'))).rejects.toThrow('full');
    // What can be made again, or has another copy, goes on as before.
    await tab.localStore.set(STORAGE_KEYS.NOTES_TRASH, [{ id: 'n' }]);
    expect(await tab.localStore.get(STORAGE_KEYS.NOTES_TRASH, null)).toEqual([{ id: 'n' }]);
  });

  it('gives false when the change itself goes wrong, and the next one works', async () => {
    const tab = await openTab(ANN);
    expect(await tab.changeFinance(() => { throw new Error('made up'); })).toBe(false);
    expect(await tab.changeFinance(add('one'))).toBe(true);
  });
});

describe('something saved that cannot be read', () => {
  const show = async (tab: Awaited<ReturnType<typeof openTab>>) => {
    let seen: ReturnType<typeof tab.useFinance> | undefined;
    const root = createRoot(document.createElement('div'));
    const Page = () => { seen = tab.useFinance(); return null; };
    await act(async () => root.render(createElement(Page)));
    await act(rest);
    return { seen: () => seen!, close: () => act(async () => root.unmount()) };
  };

  it('is told to the page and never saved over', async () => {
    for (const [who, name] of [[null, KEY], [ANN, slotOf(ANN)]] as const) {
      const own = await openTab(who);
      const others: unknown[] = [{ ...statement('later'), version: 2 }, { ...EMPTY_FINANCE, rows: 'not a list' }, { ...EMPTY_FINANCE, rows: [null] }];
      for (const value of others) {
        await own.localStore.set(KEY, value);
        const saved = large().get(name);
        const tab = await openTab(who);
        const page = await show(tab);
        expect(page.seen()).toEqual({ data: EMPTY_FINANCE, loaded: true, unreadable: true });
        expect(await tab.changeFinance(add('one'))).toBe(false);
        expect(large().get(name)).toEqual(saved);
        await page.close();
      }
    }
  });

  it('is the same with a damaged copy of an account, and goes only when somebody deletes it', async () => {
    const tab = await openTab(ANN);
    for (const damaged of ['{', JSON.stringify({ stamp: 1, box: secret(3) + secret(4) })]) {
      large().set(slotOf(ANN), damaged);
      tab.forgetFinance();
      const page = await show(tab);
      expect(page.seen().unreadable).toBe(true);
      expect(await tab.changeFinance(add('one'))).toBe(false);
      tab.protectAgain(ANN);
      await tab.accountSettled();
      expect(large().get(slotOf(ANN))).toBe(damaged);
      await act(async () => { expect(await tab.deleteFinance()).toBe(true); });
      expect(page.seen()).toEqual({ data: EMPTY_FINANCE, loaded: true, unreadable: false });
      await act(async () => { expect(await tab.changeFinance(add('one'))).toBe(true); });
      await page.close();
    }
  });

  it('is not the same as nothing', async () => {
    const page = await show(await openTab(ANN));
    expect(page.seen()).toEqual({ data: EMPTY_FINANCE, loaded: true, unreadable: false });
    await page.close();
  });
});

describe('with a vault', () => {
  it('holds nothing while it is locked, saves nothing, and has it all again afterwards', async () => {
    const tab = await openTab(ANN);
    await tab.changeFinance(add('one'));
    const { keyring, dek } = await tab.createVaultKeyring('synthetic example phrase');
    await tab.storeUnlockedDek(ANN, keyring, dek);
    // Switching it on saves again what lies here, now with the vault's own encryption.
    const before = large().get(slotOf(ANN));
    tab.protectAgain(ANN);
    await tab.accountSettled();
    expect(large().get(slotOf(ANN))).not.toBe(before);
    expect(names(await tab.loadFinance())).toEqual(['one']);

    // Asked for before it locked, so it still counts.
    const late = tab.changeFinance(add('just in time'));
    await tab.lockVaultForUser(ANN);
    expect(await late).toBe(true);
    expect(tab.getAccountValue(ANN, KEY)).toBeUndefined();
    expect(names(await tab.loadFinance())).toEqual([]);
    expect(await tab.changeFinance(add('two'))).toBe(false);
    expect(await tab.deleteFinance()).toBe(false);

    await tab.storeUnlockedDek(ANN, keyring, dek);
    expect(names(await tab.loadFinance())).toEqual(['one', 'just in time']);
    expect(await tab.changeFinance(add('two'))).toBe(true);
    // Without the vault's key the copy cannot be opened, not even with the key of the account.
    const next = await openTab(ANN);
    expect(names(await next.loadFinance())).toEqual([]);
    expect(await next.changeFinance(add('three'))).toBe(false);
  });

  /** A tab with an open vault and one import, and a way to do something in the last moment before the vault locks. */
  const openWithVault = async () => {
    const tab = await openTab(ANN);
    const { keyring, dek } = await tab.createVaultKeyring('synthetic example phrase');
    const unlock = () => tab.storeUnlockedDek(ANN, keyring, dek);
    await unlock();
    expect(await tab.changeFinance(add('one'))).toBe(true);
    const lock = async (last: () => void = () => {}) => {
      window.addEventListener('playground:before-vault-lock', last, { once: true });
      await tab.lockVaultForUser(ANN);
    };
    return { tab, unlock, lock, keyring, dek };
  };

  it('saves what fields save while it locks, encrypted for the vault', async () => {
    const { tab, unlock, lock } = await openWithVault();
    const last: Array<Promise<boolean>> = [];
    await lock(() => last.push(tab.changeFinance(add('two')), tab.changeFinance(() => { throw new Error('made up'); }), tab.changeFinance(add('three'))));
    expect(await Promise.all(last)).toEqual([true, false, true]);
    expect(names(await tab.loadFinance())).toEqual([]);
    expect(everything()).not.toContain('RENT FOR');
    expect(names(await (await openTab(ANN)).loadFinance())).toEqual([]);
    await unlock();
    expect(names(await tab.loadFinance())).toEqual(['one', 'two', 'three']);
  });

  it('loses nothing and saves nothing twice, whenever it locks while changes are in line', async () => {
    const { tab, unlock, lock } = await openWithVault();
    const expected = ['one'];
    for (let moments = 0; moments < 14; moments += 1) {
      const asked = ['a', 'b', 'c'].map((name) => `${name}${moments}`);
      const saved = asked.map((name) => tab.changeFinance(add(name)));
      for (let at = 0; at < moments; at += 1) await new Promise((resolve) => { setTimeout(resolve); });
      const last: Array<Promise<boolean>> = [];
      await lock(() => last.push(tab.changeFinance(add(`last${moments}`))));
      // Open again at once, so the page reads while the last copy may still be on its way.
      await unlock();
      void tab.loadFinance();
      expect(await Promise.all([...saved, ...last])).toEqual([true, true, true, true]);
      expected.push(...asked, `last${moments}`);
      await rest();
      expect(names(await tab.loadFinance())).toEqual(expected);
    }
  });

  it('never takes the place of something newer that this tab did not hear of', async () => {
    const { tab, unlock, lock, keyring, dek } = await openWithVault();
    const other = await openTab(ANN);
    await other.storeUnlockedDek(ANN, keyring, dek);
    // Encrypting again changes no content, so after that this tab still knows the newest.
    other.protectAgain(ANN);
    await other.accountSettled();
    const last: Array<Promise<boolean>> = [];
    await lock(() => last.push(tab.changeFinance(add('two'))));
    expect(await last.pop()).toBe(true);
    await unlock();
    expect(names(await tab.loadFinance())).toEqual(['one', 'two']);

    for (const channel of channels) channel.postMessage = () => {};
    expect(await other.changeFinance(add('three'))).toBe(true);
    await lock(() => last.push(tab.changeFinance(add('four'))));
    expect(await last.pop()).toBe(false);
    await unlock();
    expect(names(await tab.loadFinance())).toEqual(['one', 'two', 'three']);

    await other.deleteFinance();
    await lock(() => last.push(tab.changeFinance(add('five'))));
    expect(await last.pop()).toBe(false);
    expect(large().has(slotOf(ANN))).toBe(false);
  });

  it('says so when the last change does not reach the device', async () => {
    const { tab, unlock, lock } = await openWithVault();
    large().isFull = true;
    const last: Array<Promise<boolean>> = [];
    await lock(() => last.push(tab.changeFinance(add('two'))));
    expect(await Promise.all(last)).toEqual([false]);
    large().isFull = false;
    await unlock();
    expect(names(await tab.loadFinance())).toEqual(['one']);
  });
});

describe('statements of a guest', () => {
  it('wait for whoever signs in, move only when asked, and are gone for a guest afterwards', async () => {
    const tab = await openTab(null);
    await tab.changeFinance((now) => ({ ...add('one')(now), rules: [{ key: 'RENT', category: 'Housing', at: 1 }, { key: 'CAFE', at: 1 }] }));
    expect(await tab.guestCopyWaits()).toBe(false);
    expect(await tab.moveGuestCopy()).toBe(false);

    await tab.signIn(ANN);
    expect(names(await tab.loadFinance())).toEqual([]);
    expect(await tab.guestCopyWaits()).toBe(true);
    expect(large().has(KEY)).toBe(true);
    // What somebody decided before in the account itself counts more than what the guest did.
    await tab.changeFinance((now) => ({ ...now, rules: [{ key: 'CAFE', category: 'Restaurants', at: 2 }] }));

    large().isFull = true;
    expect(await tab.moveGuestCopy()).toBe(false);
    expect(large().has(KEY)).toBe(true);
    large().isFull = false;
    expect(await tab.moveGuestCopy()).toBe(true);
    const own = await tab.loadFinance();
    expect([own.accounts, own.imports, own.rows]).toEqual([statement('one').accounts, statement('one').imports, statement('one').rows]);
    expect(own.rules).toEqual([{ key: 'CAFE', category: 'Restaurants', at: 2 }, { key: 'RENT', category: 'Housing', at: 1 }]);
    expect(everything()).not.toContain('RENT FOR');
    expect(await tab.guestCopyWaits()).toBe(false);
    expect(names(await (await openTab(null)).loadFinance())).toEqual([]);
    expect(names(await (await openTab(ANN)).loadFinance())).toEqual(['one']);
  });

  it('stay where they are when the account has lines of its own, or somebody else comes meanwhile', async () => {
    const tab = await openTab(null);
    await tab.changeFinance(add('guest'));
    await tab.signIn(ANN);
    const late = tab.moveGuestCopy();
    await tab.signIn(BEN);
    expect(await late).toBe(false);
    await tab.signIn(ANN);
    await tab.changeFinance(add('one'));
    expect(await tab.guestCopyWaits()).toBe(false);
    expect(await tab.moveGuestCopy()).toBe(false);
    expect(names(await tab.loadFinance())).toEqual(['one']);
    expect(names((await tab.localStore.get(KEY, EMPTY_FINANCE)))).toEqual(['one']);
    await tab.signIn(null);
    expect(names(await tab.loadFinance())).toEqual(['guest']);
  });
});

it('shows the statements of one person to nobody else in the same browser', async () => {
  const tab = await openTab(ANN);
  await tab.changeFinance(add('one'));
  for (const who of [BEN, null]) {
    await tab.signIn(who);
    expect(names(await tab.loadFinance())).toEqual([]);
    expect(await tab.guestCopyWaits()).toBe(false);
    expect(await tab.localStore.get(KEY, null)).toBeNull();
  }
  expect(everything()).not.toContain('RENT FOR');
  // Even under Ben's name the copy of Ann stays closed: it is tied to her account, and to her key.
  large().set(slotOf(BEN), large().get(slotOf(ANN)));
  await tab.signIn(BEN);
  expect(names(await tab.loadFinance())).toEqual([]);
  expect(await tab.changeFinance(add('ben'))).toBe(false);
  await tab.signIn(ANN);
  expect(names(await tab.loadFinance())).toEqual(['one']);
});
