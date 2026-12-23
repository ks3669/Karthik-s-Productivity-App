// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS as K } from './keys';

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const BEN = 'bbbbbbbb-0000-4000-8000-000000000002';
const DAY = 24 * 60 * 60 * 1000;
const note = (title: string, updatedAt: number, id = 'n1') => ({ id, title, html: `<p>${title}</p>`, updatedAt });

// The mock server. Browser storage is the only thing that survives opening a new tab.
const cloud = new Map<string, Map<string, unknown>>();
const keys = new Map<string, string>();
let pushFails: boolean;
let pullFails = false;
let duringPush: (() => void) | undefined;
let duringPull: (() => Promise<void>) | undefined;
let signedIn: string;

const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const deviceText = () => Array.from({ length: localStorage.length }, (_, i) => {
  const name = localStorage.key(i)!;
  return name + localStorage.getItem(name);
}).join('\n');
const savedCopies = () => deviceText().split('\n').filter((line) => line.startsWith('karthik_pg_sealed_v1::'));
const old = (uid: string, key: string, value: unknown) => localStorage.setItem(`u_${uid}::${key}`, JSON.stringify(value));

let channels: BroadcastChannel[] = [];
let keyFails: boolean;
const closeTabs = () => channels.splice(0).forEach((channel) => channel.close());

/** Loads the app's storage code again, exactly as a new tab would. Earlier tabs count as closed. */
async function openTab(uid: string | null, { sync = true, keepOthers = false } = {}) {
  if (!keepOthers) closeTabs();
  vi.resetModules();
  const [store, scope, account, leftovers] = await Promise.all([
    import('./localStore'), import('./scope'), import('./accountStore'), import('./leftovers')
  ]);
  if (uid) {
    signedIn = uid;
    localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
      access_token: 'synthetic', refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600,
      user: { id: uid, email: 'test@example.invalid' }
    }));
  }
  scope.setActiveUserScopeId(uid);
  if (uid && sync) await store.syncUserWorkspaceNow(uid, { fullRefresh: true });
  return { ...store, ...scope, ...account, ...leftovers };
}

beforeEach(() => {
  localStorage.clear();
  cloud.clear();
  keys.clear();
  for (const uid of [ANN, BEN]) {
    cloud.set(uid, new Map());
    keys.set(uid, newKey());
  }
  pushFails = keyFails = false;
  duringPush = undefined;
  duringPull = undefined;
  const Channel = globalThis.BroadcastChannel;
  vi.stubGlobal('BroadcastChannel', class extends Channel {
    constructor(name: string) {
      super(name);
      channels.push(this);
    }
    // A closed tab sends nothing, although its code is still loaded in this test.
    postMessage(message: unknown) {
      if (channels.includes(this)) super.postMessage(message);
    }
  });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).endsWith('/rpc/account_device_key')) {
      if (keyFails) return new Response(null, { status: 503 });
      const key = keys.get(signedIn);
      return key ? Response.json(key) : Response.json({ message: 'account_unavailable' }, { status: 400 });
    }
    if (init?.method === 'POST') {
      if (pushFails) throw new TypeError('offline');
      const rows = JSON.parse(String(init.body));
      duringPush?.();
      for (const row of rows) cloud.get(row.user_id)!.set(row.key, row.value);
      return new Response(null, { status: 201 });
    }
    if (pullFails) return new Response(null, { status: 503 });
    const rows = [...cloud.get(signedIn)!];
    await duringPull?.();
    return Response.json(rows.map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() })));
  });
});

afterEach(() => {
  closeTabs();
  pullFails = false;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('saves an edit encrypted before returning, then removes the copy once it is uploaded', async () => {
  const tab = await openTab(ANN);
  void tab.localStore.set(K.NOTES, [note('Secret plan', 10)]);
  // Nothing has been awaited: closing the tab at this exact moment would keep the edit.
  expect(savedCopies()).toHaveLength(1);
  expect(deviceText()).not.toContain('Secret');
  expect(await tab.flushPendingUserSync()).toBe(true);
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Secret plan' }]);
  expect(savedCopies()).toHaveLength(0);
  expect(await tab.localStore.get(K.NOTES, [])).toMatchObject([{ title: 'Secret plan' }]);
});

it('never writes anything readable for any kind of account data', async () => {
  const tab = await openTab(ANN);
  for (const key of tab.listAccountBaseKeys()) await tab.localStore.set(key, [{ id: key, title: 'Readable marker', updatedAt: 1 }]);
  expect(deviceText()).not.toContain('Readable marker');
  await tab.flushPendingUserSync();
  tab.setActiveUserScopeId(null);
  expect(deviceText()).not.toContain('Readable marker');
  expect(savedCopies()).toHaveLength(0);
});

it('brings back work after a crash while offline, and uploads it', async () => {
  const before = await openTab(ANN);
  pushFails = true;
  await before.localStore.set(K.NOTES, [note('Typed offline', 10)]);
  await before.localStore.set(K.AVATAR, 7);
  expect(await before.flushPendingUserSync()).toBe(false);
  pushFails = false;
  cloud.get(ANN)!.set(K.NOTES, [note('From my phone', 5, 'n2')]);
  cloud.get(ANN)!.set(K.AVATAR, 3);
  const after = await openTab(ANN);
  const titles = (await after.localStore.get<{ title: string }[]>(K.NOTES, [])).map(({ title }) => title).sort();
  expect(titles).toEqual(['From my phone', 'Typed offline']);
  expect(cloud.get(ANN)!.get(K.NOTES)).toHaveLength(2);
  expect(cloud.get(ANN)!.get(K.AVATAR)).toBe(7);
  expect(savedCopies()).toHaveLength(0);
});

it('keeps an edit made while the previous one is uploading', async () => {
  const tab = await openTab(ANN);
  duringPush = () => {
    duringPush = undefined;
    void tab.localStore.set(K.NOTES, [note('Second', 20)]);
  };
  await tab.localStore.set(K.NOTES, [note('First', 10)]);
  await tab.flushPendingUserSync();
  expect(savedCopies()).toHaveLength(1);
  await tab.flushPendingUserSync();
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Second' }]);
  expect(savedCopies()).toHaveLength(0);
});

it('combines work left by two crashed tabs, and leaves an open tab alone', async () => {
  const names: string[] = [];
  const realNavigator = navigator;
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: {
    request: async (name: string) => { names.push(name); },
    query: async () => ({ held: open.map((name) => ({ name })) })
  } }));
  let open: string[] = [];
  pushFails = true;
  try {
    const first = await openTab(ANN);
    await first.localStore.set(K.NOTES, [note('First tab', 10, 'n1')]);
    open = [names[0]];
    const second = await openTab(ANN);
    expect(await second.localStore.get(K.NOTES, [])).toEqual([]);
    await second.localStore.set(K.NOTES, [note('Second tab', 20, 'n2')]);
    expect(savedCopies()).toHaveLength(2);
    open = [];
    pushFails = false;
    await openTab(ANN);
    expect(cloud.get(ANN)!.get(K.NOTES)).toHaveLength(2);
    expect(savedCopies()).toHaveLength(0);
  } finally {
    vi.stubGlobal('navigator', realNavigator);
  }
});

it('keeps accounts apart on a shared browser and returns unsent work to its owner', async () => {
  const ann = await openTab(ANN);
  pushFails = true;
  await ann.localStore.set(K.NOTES, [note('Only for Ann', 10)]);
  await ann.localStore.set(K.SHARED_SEARCH_CACHE, [{ id: 's', title: 'Shared with Ann' }]);
  ann.setActiveUserScopeId(null);
  expect(await ann.localStore.get(K.NOTES, [])).toEqual([]);
  expect(await ann.hasWaitingWork()).toBe(true);
  pushFails = false;
  const ben = await openTab(BEN);
  await ben.tidyDevice(BEN);
  expect(await ben.localStore.get(K.NOTES, [])).toEqual([]);
  expect(cloud.get(BEN)!.size).toBe(0);
  expect(deviceText()).not.toContain('Ann');
  const back = await openTab(ANN);
  expect(await back.localStore.get(K.NOTES, [])).toMatchObject([{ title: 'Only for Ann' }]);
  expect(await back.hasWaitingWork()).toBe(false);
});

it.each(['deleted', 'made again with a new key'])('cannot open anything once the account is %s', async (how) => {
  const tab = await openTab(ANN);
  pushFails = true;
  await tab.localStore.set(K.NOTES, [note('Gone for good', 10)]);
  pushFails = false;
  if (how === 'deleted') keys.delete(ANN);
  else keys.set(ANN, newKey());
  const later = await openTab(ANN);
  expect(await later.localStore.get(K.NOTES, [])).toEqual([]);
  expect(cloud.get(ANN)!.has(K.NOTES)).toBe(false);
  expect(deviceText()).not.toContain('Gone for good');
});

it('moves old readable copies: unsent work is uploaded, nothing is lost, nothing readable stays', async () => {
  old(ANN, K.NOTES, [note('Edited here', 30), note('Only here', 10, 'n3')]);
  old(ANN, K.NOTES_TRASH, [{ ...note('Thrown away', 5, 'n4'), deletedAt: 20 }]);
  old(ANN, K.REMINDERS, [{ id: 'r1', title: 'Old synced text', updatedAt: 1 }]);
  old(ANN, K.AVATAR, 9);
  localStorage.setItem('karthik_pg_dirty_keys_v1', JSON.stringify({ [ANN]: { [K.NOTES]: 5, [K.NOTES_TRASH]: 6 } }));
  cloud.get(ANN)!.set(K.NOTES, [note('Cloud version', 20), note('Thrown away', 5, 'n4')]);
  cloud.get(ANN)!.set(K.REMINDERS, [{ id: 'r1', title: 'Newer in cloud', updatedAt: 2 }]);
  const tab = await openTab(ANN);
  await tab.flushPendingUserSync();
  const titles = (cloud.get(ANN)!.get(K.NOTES) as { title: string }[]).map(({ title }) => title).sort();
  expect(titles).toEqual(['Edited here', 'Only here']);
  expect(await tab.localStore.get(K.REMINDERS, [])).toMatchObject([{ title: 'Newer in cloud' }]);
  // Never marked as unsent, but missing online, so it is uploaded instead of deleted.
  expect(cloud.get(ANN)!.get(K.AVATAR)).toBe(9);
  expect(deviceText()).not.toMatch(/u_a|Edited here|Only here|Thrown away|Old synced/);
  expect(localStorage.getItem('karthik_pg_dirty_keys_v1')).toBeNull();
});

it('keeps the old copy until it is uploaded when no key is available', async () => {
  keys.delete(ANN);
  pushFails = true;
  old(ANN, K.NOTES, [note('Not uploaded yet', 10)]);
  localStorage.setItem('karthik_pg_dirty_keys_v1', JSON.stringify({ [ANN]: { [K.NOTES]: 1 } }));
  const tab = await openTab(ANN);
  expect(await tab.localStore.get(K.NOTES, [])).toMatchObject([{ title: 'Not uploaded yet' }]);
  expect(tab.hasUnprotectedWork()).toBe(true);
  expect(deviceText()).toContain('Not uploaded yet');
  pushFails = false;
  await tab.flushPendingUserSync();
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Not uploaded yet' }]);
  expect(tab.hasUnprotectedWork()).toBe(false);
  expect(deviceText()).not.toContain('Not uploaded yet');
});

it('never falls back to readable storage, and warns before closing when an edit is not safe', async () => {
  keys.delete(ANN);
  const tab = await openTab(ANN);
  expect(tab.getSyncStatus()).toMatchObject({ state: 'error' });
  pushFails = true;
  await tab.localStore.set(K.NOTES, [note('No key yet', 10)]);
  expect(deviceText()).not.toContain('No key yet');
  const closing = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(closing);
  expect(closing.defaultPrevented).toBe(true);
  keys.set(ANN, newKey());
  await tab.syncUserWorkspaceNow(ANN);
  expect(tab.hasUnprotectedWork()).toBe(false);
  expect(savedCopies()).toHaveLength(1);
});

it('reports an edit it could not store because the browser is full', async () => {
  const tab = await openTab(ANN);
  pushFails = true;
  const full = vi.spyOn(Object.getPrototypeOf(localStorage) === Object.prototype ? localStorage : Storage.prototype, 'setItem')
    .mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  await tab.localStore.set(K.NOTES, [note('Too big', 10)]);
  expect(tab.hasUnprotectedWork()).toBe(true);
  expect(tab.getSyncStatus().lastError).toContain('Check available storage');
  full.mockRestore();
});

it('clears what other accounts left, keeps their unsent work for 30 days, and never touches guest work', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
  localStorage.setItem(K.NOTES, JSON.stringify([note('Guest note', 1)]));
  old(BEN, K.REMINDERS, [{ id: 'r', title: 'Uploaded long ago' }]);
  old(BEN, K.NOTES, [note('Never uploaded', 1)]);
  localStorage.setItem('playground:vault:' + BEN, '{}');
  localStorage.setItem('karthik_pg_dirty_keys_v1', JSON.stringify({ [BEN]: { [K.NOTES]: 1 } }));
  const tab = await openTab(null);
  await tab.tidyDevice(null);
  expect(deviceText()).not.toContain('Uploaded long ago');
  expect(deviceText()).toContain('Never uploaded');
  expect(await tab.hasWaitingWork()).toBe(true);
  vi.setSystemTime(Date.now() + 29 * DAY);
  await tab.tidyDevice(null);
  expect(deviceText()).toContain('Never uploaded');
  vi.setSystemTime(Date.now() + 2 * DAY);
  await tab.tidyDevice(null);
  expect(deviceText()).not.toContain(BEN);
  expect(deviceText()).not.toContain('Never uploaded');
  expect(deviceText()).toContain('Guest note');
  expect(await tab.hasWaitingWork()).toBe(false);
});

it('starts the 30 days again each time the account is used here', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
  const tab = await openTab(ANN);
  pushFails = true;
  await tab.localStore.set(K.NOTES, [note('Waiting', 1)]);
  await tab.tidyDevice(ANN);
  vi.setSystemTime(Date.now() + 25 * DAY);
  await tab.tidyDevice(ANN);
  vi.setSystemTime(Date.now() + 25 * DAY);
  tab.setActiveUserScopeId(null);
  await tab.tidyDevice(null);
  expect(savedCopies()).toHaveLength(1);
  vi.setSystemTime(Date.now() + 29 * DAY);
  await tab.tidyDevice(null);
  expect(savedCopies()).toHaveLength(1);
  vi.setSystemTime(Date.now() + 2 * DAY);
  await tab.tidyDevice(null);
  expect(savedCopies()).toHaveLength(0);
});

it('does not let a default set before loading replace a saved choice', async () => {
  cloud.get(ANN)!.set(K.ALERTS_ENABLED, false);
  const tab = await openTab(ANN, { sync: false });
  await tab.localStore.set(K.ALERTS_ENABLED, true);
  await tab.localStore.set(K.NOTES, [note('Typed early', 10)]);
  await tab.syncUserWorkspaceNow(ANN, { fullRefresh: true });
  expect(await tab.localStore.get(K.ALERTS_ENABLED, null)).toBe(false);
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Typed early' }]);
});

const titles = (value: unknown) => (value as { title: string }[]).map(({ title }) => title).sort();
const wait = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

it('tells the screen when saved work appears only after a later key request succeeds', async () => {
  const before = await openTab(ANN);
  pushFails = true;
  await before.localStore.set(K.NOTES, [note('Typed offline', 10)]);
  pushFails = false;
  keyFails = true;
  const tab = await openTab(ANN);
  expect(await tab.localStore.get(K.NOTES, [])).toEqual([]);
  let shown: unknown = [];
  const refresh = () => { void tab.localStore.get(K.NOTES, []).then((value) => { shown = value; }); };
  window.addEventListener('playground:storage-scope-changed', refresh);
  keyFails = false;
  await tab.syncUserWorkspaceNow(ANN);
  await wait(10);
  window.removeEventListener('playground:storage-scope-changed', refresh);
  expect(titles(shown)).toEqual(['Typed offline']);
  await tab.localStore.set(K.NOTES, [note('Next edit', 20, 'n2'), ...(shown as object[])]);
  await tab.flushPendingUserSync();
  expect(titles(cloud.get(ANN)!.get(K.NOTES))).toEqual(['Next edit', 'Typed offline']);
});

it('loads a closed tab\'s copy once, so it cannot undo a newer choice', async () => {
  const before = await openTab(ANN);
  pushFails = true;
  await before.localStore.set(K.AVATAR, 5);
  const save = Storage.prototype.setItem;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
    if (name.startsWith('karthik_pg_sealed_v1::')) throw new DOMException('full', 'QuotaExceededError');
    save.call(this, name, value);
  });
  const tab = await openTab(ANN);
  expect(await tab.localStore.get(K.AVATAR, 0)).toBe(5);
  await tab.localStore.set(K.AVATAR, 8);
  await tab.syncUserWorkspaceNow(ANN);
  expect(await tab.localStore.get(K.AVATAR, 0)).toBe(8);
  // Nothing newer is stored yet, so the old copy has to stay until the upload.
  expect(savedCopies()).toHaveLength(1);
  pushFails = false;
  await tab.syncUserWorkspaceNow(ANN);
  await tab.syncUserWorkspaceNow(ANN);
  full.mockRestore();
  expect(cloud.get(ANN)!.get(K.AVATAR)).toBe(8);
  expect(savedCopies()).toHaveLength(0);
});

it('keeps fresh work when a tab was left open for more than 30 days', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
  const tab = await openTab(ANN);
  await tab.tidyDevice(ANN);
  vi.setSystemTime(Date.now() + 40 * DAY);
  pushFails = true;
  await tab.localStore.set(K.NOTES, [note('Typed a minute ago', 1)]);
  // As if the browser was closed without signing out, and the session had ended.
  const later = await openTab(null);
  await later.tidyDevice(null);
  expect(savedCopies()).toHaveLength(1);
});

it.each([['during a download', false], ['after a failed download', true]])('keeps edits from two tabs made %s', async (_, fails) => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2')]);
  const a = await openTab(ANN);
  const b = await openTab(ANN, { keepOthers: true });
  const edit = async (tab: typeof a, id: string, title: string, at: number) => {
    const list = await tab.localStore.get<ReturnType<typeof note>[]>(K.NOTES, []);
    await tab.localStore.set(K.NOTES, list.map((item) => item.id === id ? note(title, at, id) : item));
  };
  if (fails) {
    pullFails = true;
    await b.syncUserWorkspaceNow(ANN);
    pullFails = false;
    await edit(a, 'n1', 'One from A', 10);
  } else {
    duringPull = async () => {
      duringPull = undefined;
      await edit(a, 'n1', 'One from A', 10);
      await a.flushPendingUserSync();
      await wait();
    };
    await b.syncUserWorkspaceNow(ANN);
  }
  await wait();
  await edit(b, 'n2', 'Two from B', 20);
  await wait();
  await b.syncUserWorkspaceNow(ANN);
  await a.syncUserWorkspaceNow(ANN);
  expect(titles(cloud.get(ANN)!.get(K.NOTES))).toEqual(['One from A', 'Two from B']);
  for (const tab of [a, b]) expect(titles(await tab.localStore.get(K.NOTES, []))).toEqual(['One from A', 'Two from B']);
});

it('lets another tab restore an item from the Recycle Bin, but not bring back an older version', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('Newest', 50, 'n1')]);
  cloud.get(ANN)!.set(K.NOTES_TRASH, [{ ...note('Binned', 5, 'n2'), deletedAt: 20 }]);
  const tab = await openTab(ANN);
  expect(tab.mergeTabValue(ANN, K.NOTES_TRASH, [])).toBe(true);
  tab.mergeTabValue(ANN, K.NOTES, [note('Binned', 60, 'n2'), note('Older', 40, 'n1')]);
  expect(titles(await tab.localStore.get(K.NOTES, []))).toEqual(['Binned', 'Newest']);
  await tab.flushPendingUserSync();
  expect(titles(cloud.get(ANN)!.get(K.NOTES))).toEqual(['Binned', 'Newest']);
});

it('reports work lost when the account is closed from elsewhere, and only once', async () => {
  keyFails = true;
  const tab = await openTab(ANN);
  pushFails = true;
  await tab.localStore.set(K.NOTES, [note('Unsafe', 10)]);
  expect(await tab.saveBeforeLeaving()).toBe(false);
  tab.setActiveUserScopeId(null);
  expect(tab.takeLostWork()).toBe(true);
  expect(tab.takeLostWork()).toBe(false);
});

it('opens the account even when one old copy is damaged', async () => {
  localStorage.setItem(`u_${ANN}::${K.REMINDERS}`, '{broken');
  old(ANN, K.NOTES, [note('Still fine', 10)]);
  const tab = await openTab(ANN);
  expect(titles(await tab.localStore.get(K.NOTES, []))).toEqual(['Still fine']);
  expect(tab.getSyncStatus().state).toBe('synced');
});

it('removes every trace of a deleted account, and nothing of anyone else', async () => {
  const guest = JSON.stringify([note('Guest words', 1)]);
  old(BEN, K.NOTES, [note('Words of Ben', 1)]);
  const tab = await openTab(ANN);
  localStorage.setItem(K.NOTES, guest);
  localStorage.setItem('playground:vault:' + BEN, '{}');
  localStorage.setItem('playground:lock', JSON.stringify({ uid: ANN, nonce: 'x' }));
  localStorage.setItem('karthik_pg_cat_sweep_v2::' + ANN, '1');
  localStorage.setItem('karthik_playground_look_v1', '{"palette":"forest"}');
  localStorage.setItem('karthik_pg_dirty_keys_v1', JSON.stringify({ [ANN]: { x: 1 }, [BEN]: { x: 1 } }));
  localStorage.setItem('karthik_pg_pending_idb_v1', JSON.stringify({ [`u_${ANN}::x`]: 1, [`u_${BEN}::x`]: 1 }));
  old(ANN, K.REMINDERS, []);
  pushFails = true;
  void tab.localStore.set(K.NOTES, [note('Never uploaded', 9)]);
  expect(savedCopies().length).toBeGreaterThan(0);
  localStorage.setItem('playground:vault:' + ANN, '{}');
  // Closing the account records when it was last used here, so that has to go as well.
  tab.setActiveUserScopeId(null);
  expect(deviceText()).toContain(ANN);
  localStorage.removeItem('karthik_playground_supabase_session_v1'); // Only tests keep a session here.
  await tab.forgetAccount(ANN);
  expect(deviceText()).not.toContain(ANN);
  expect(deviceText()).not.toContain('karthik_playground_look_v1');
  expect(localStorage.getItem(K.NOTES)).toBe(guest);
  expect(localStorage.getItem('playground:vault:' + BEN)).toBe('{}');
  expect(localStorage.getItem(`u_${BEN}::${K.NOTES}`)).toContain('Words of Ben');
  expect(JSON.parse(localStorage.getItem('karthik_pg_dirty_keys_v1')!)).toEqual({ [BEN]: { x: 1 } });
  expect(JSON.parse(localStorage.getItem('karthik_pg_pending_idb_v1')!)).toEqual({ [`u_${BEN}::x`]: 1 });
  await tab.forgetAccount('');
  expect(localStorage.getItem(K.NOTES)).toBe(guest);
});
