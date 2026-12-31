// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS as K } from './keys';
import { Large, pretendDatabase } from './pretendDatabase';
import { ServerRows } from './pretendServer';

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const BEN = 'bbbbbbbb-0000-4000-8000-000000000002';
const DAY = 24 * 60 * 60 * 1000;
const note = (title: string, updatedAt: number, id = 'n1') => ({ id, title, html: `<p>${title}</p>`, updatedAt });

// The mock server. Browser storage is the only thing that survives opening a new tab.
const cloud = new Map<string, ServerRows>();
const keys = new Map<string, string>();
let pushFails: boolean;
let pullFails = false;
let duringPush: (() => void) | undefined;
let slowPush: Promise<void> | undefined;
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
/** Their timers go on running in this file, so they would upload into the next test. */
const signOutTabs: (() => void)[] = [];

/** Loads the app's storage code again, exactly as a new tab would. Earlier tabs count as closed. */
async function openTab(uid: string | null, { sync = true, keepOthers = false } = {}) {
  if (!keepOthers) closeTabs();
  vi.resetModules();
  const [store, scope, account, leftovers, status] = await Promise.all([
    import('./localStore'), import('./scope'), import('./accountStore'), import('./leftovers'), import('./syncStatus')
  ]);
  if (uid) {
    signedIn = uid;
    localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
      access_token: 'synthetic', refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600,
      user: { id: uid, email: 'test@example.invalid' }
    }));
  }
  signOutTabs.push(() => scope.setActiveUserScopeId(null));
  scope.setActiveUserScopeId(uid);
  if (uid && sync) await store.syncUserWorkspaceNow(uid, { fullRefresh: true });
  return { ...store, ...scope, ...account, ...leftovers, ...status };
}

/** Most tests here go without the large store of the browser. Statements are saved there or nowhere. */
function withLargeStore(): Large {
  const large = new Large();
  vi.doMock('./database', () => pretendDatabase(large));
  return large;
}

beforeEach(() => {
  localStorage.clear();
  cloud.clear();
  keys.clear();
  for (const uid of [ANN, BEN]) {
    cloud.set(uid, new ServerRows());
    keys.set(uid, newKey());
  }
  pushFails = keyFails = false;
  duringPush = undefined;
  slowPush = undefined;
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
    if (init?.method) {
      if (pushFails) throw new TypeError('offline');
      const { user_id: added } = JSON.parse(String(init.body)) as { user_id?: string };
      duringPush?.();
      await slowPush;
      const owner = added ?? new URL(String(url)).searchParams.get('user_id')!.slice('eq.'.length);
      return cloud.get(owner)!.answer(String(url), init);
    }
    if (pullFails) return new Response(null, { status: 503 });
    const answer = cloud.get(signedIn)!.answer(String(url));
    await duringPull?.();
    return answer;
  });
});

afterEach(() => {
  closeTabs();
  signOutTabs.splice(0).forEach((signOut) => signOut());
  pullFails = false;
  vi.doUnmock('./database');
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('drops a late download after a switch to another account', async () => {
  const tab = await openTab(ANN, { sync: false });
  cloud.get(ANN)!.set(K.NOTES, [note('Only for Ann', 1)]);
  duringPull = async () => {
    tab.setActiveUserScopeId(BEN);
    tab.putAccountValue(BEN, K.NOTES, [note('Only for Ben', 2)]);
  };
  expect(await tab.hydrateUserWorkspaceFromServer(ANN)).toBe(false);
  expect(tab.getAccountValue(BEN, K.NOTES)).toEqual([note('Only for Ben', 2)]);
  expect(tab.getPullCursor(ANN)).toBeNull();
  expect(tab.isAccountLoaded()).toBe(false);
});

it('retries the workspace and its device key with the renewed session', async () => {
  const tab = await openTab(ANN, { sync: false });
  const auth = await import('../auth/supabaseAuthAdapter');
  const refresh = vi.spyOn(auth, 'refreshSupabaseSession').mockResolvedValue('renewed');
  const attempts: [string, string | null][] = [];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const token = new Headers(init?.headers).get('Authorization');
    const key = String(url).endsWith('/rpc/account_device_key');
    attempts.push([key ? 'key' : 'workspace', token]);
    if (token !== 'Bearer renewed') return new Response(null, { status: 401 });
    return Response.json(key ? keys.get(ANN) : [{ key: K.NOTES, value: [note('From server', 2)] }]);
  });

  expect(await tab.hydrateUserWorkspaceFromServer(ANN)).toBe(true);
  expect(refresh).toHaveBeenCalledOnce();
  expect(attempts).toEqual([
    ['key', 'Bearer synthetic'], ['workspace', 'Bearer synthetic'],
    ['workspace', 'Bearer renewed'], ['key', 'Bearer renewed']
  ]);
  expect(tab.getAccountValue(ANN, K.NOTES)).toEqual([note('From server', 2)]);
  expect(tab.getSyncStatus().state).toBe('synced');
});

it('asks for nothing more once somebody else has signed in while a download waited for a new session', async () => {
  const tab = await openTab(ANN, { sync: false });
  const auth = await import('../auth/supabaseAuthAdapter');
  vi.spyOn(auth, 'refreshSupabaseSession').mockImplementation(async () => {
    tab.setActiveUserScopeId(BEN);
    tab.updateSyncStatus({ state: 'synced', lastSyncedAt: 5 });
    return 'renewed';
  });
  const downloads: string[] = [];
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (!String(url).endsWith('/rpc/account_device_key')) downloads.push(String(url));
    return new Response(null, { status: 401 });
  });
  expect(await tab.hydrateUserWorkspaceFromServer(ANN)).toBe(false);
  expect(downloads).toHaveLength(1);
  expect(tab.getSyncStatus()).toEqual({ state: 'synced', lastSyncedAt: 5 });
});

it('keeps the pending edit if the upload is still unauthorized after one retry', async () => {
  const tab = await openTab(ANN);
  const auth = await import('../auth/supabaseAuthAdapter');
  const refresh = vi.spyOn(auth, 'refreshSupabaseSession').mockResolvedValue('renewed');
  const attempts: (string | null)[] = [];
  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    attempts.push(new Headers(init?.headers).get('Authorization'));
    return new Response(null, { status: 401 });
  });
  await tab.localStore.set(K.NOTES, [note('Pending', 1)]);
  expect(await tab.flushPendingUserSync()).toBe(false);
  expect(refresh).toHaveBeenCalledOnce();
  expect(attempts).toEqual(['Bearer synthetic', 'Bearer renewed']);
  expect(tab.getUnsent(ANN)[K.NOTES]).toBeDefined();
  expect(tab.getSyncStatus().lastError).toBe('Cloud push HTTP 401');
  expect(deviceText()).not.toContain('Pending');
});

it.each(['renewed', null])('sends nothing again once somebody else has signed in (new session: %s)', async (session) => {
  const tab = await openTab(ANN);
  const auth = await import('../auth/supabaseAuthAdapter');
  vi.spyOn(auth, 'refreshSupabaseSession').mockImplementation(async () => {
    tab.setActiveUserScopeId(BEN);
    tab.updateSyncStatus({ state: 'synced', lastSyncedAt: 5 });
    return session;
  });
  const server = vi.mocked(fetch).getMockImplementation()!;
  const sent: (string | null)[] = [];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method !== 'POST') return server(url, init);
    sent.push(new Headers(init.headers).get('Authorization'));
    return new Response(null, { status: sent.length === 1 ? 401 : 403 });
  });
  await tab.localStore.set(K.NOTES, [note('Only for Ann', 1)]);
  expect(await tab.flushPendingUserSync()).toBe(false);
  expect(sent).toEqual(['Bearer synthetic']);
  // What went wrong for Ann is not told to Ben.
  expect(tab.getSyncStatus()).toEqual({ state: 'synced', lastSyncedAt: 5 });

  vi.mocked(auth.refreshSupabaseSession).mockRestore();
  vi.mocked(fetch).mockImplementation(server);
  const back = await openTab(ANN);
  await back.flushPendingUserSync();
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Only for Ann' }]);
  expect(cloud.get(BEN)!.size).toBe(0);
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
  const large = withLargeStore();
  const tab = await openTab(ANN);
  for (const key of tab.listAccountBaseKeys()) await tab.localStore.set(key, [{ id: key, title: 'Readable marker', updatedAt: 1 }]);
  expect(deviceText()).not.toContain('Readable marker');
  await tab.flushPendingUserSync();
  tab.setActiveUserScopeId(null);
  expect(deviceText()).not.toContain('Readable marker');
  expect(savedCopies()).toHaveLength(0);
  expect([...large.keys()]).toEqual([`karthik_pg_sealed_v1::${ANN}::${K.FINANCE}::device`]);
  expect(JSON.stringify([...large])).not.toContain('Readable marker');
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

it('sends a title that was cut inside an emoji with a whole character at its end', async () => {
  const before = await openTab(ANN);
  await before.localStore.set(K.NOTES, [note('Written before', 10)]);
  await before.localStore.set(K.REMINDERS, [{ id: 'r1', title: 'Order the cake \ud83c', updatedAt: 20 }]);
  await before.flushPendingUserSync();
  const cake = { title: 'Order the cake �' };
  expect(cloud.get(ANN)!.get(K.REMINDERS)).toMatchObject([cake]);
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Written before' }]);
  expect(savedCopies()).toHaveLength(0);

  // The other devices and this one end up with the same words, and nobody sends them again.
  duringPush = vi.fn();
  await before.syncUserWorkspaceNow(ANN);
  expect(await before.localStore.get(K.REMINDERS, [])).toMatchObject([cake]);
  expect(duringPush).not.toHaveBeenCalled();
});

it('sends work with such a title that waited on this device', async () => {
  const before = await openTab(ANN);
  pushFails = true;
  await before.localStore.set(K.REMINDERS, [{ id: 'r1', title: 'Order the cake \ud83c', updatedAt: 20 }]);
  await before.localStore.set(K.NOTES, [note('Written afterwards', 30)]);
  await before.flushPendingUserSync();
  expect(savedCopies()).toHaveLength(2);
  pushFails = false;
  await openTab(ANN);
  expect(cloud.get(ANN)!.get(K.REMINDERS)).toMatchObject([{ title: 'Order the cake �' }]);
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Written afterwards' }]);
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
  // As a word of its own. Encrypted text can have these three letters by chance, about once in 1,000 runs.
  expect(deviceText()).not.toMatch(/\bAnn\b/);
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
  // Nobody knows whether the old copy had seen the text from the cloud. So that one stays as well.
  expect(titles).toEqual(['Cloud version (other version)', 'Edited here', 'Only here']);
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
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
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
/** In small steps. On a busy computer one long pause can end before a message that was sent during it arrives. */
const wait = async (ms = 120) => {
  for (let step = 0; step < 4; step += 1) await new Promise((resolve) => setTimeout(resolve, ms / 4));
};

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

type Tab = Awaited<ReturnType<typeof openTab>>;
type Note = ReturnType<typeof note> & { pinned?: boolean; deletedAt?: number };
type Notes = { items: Note[]; bin: Note[] };
/** Changes notes the way the Notes page does: from the lists it shows. */
async function changeNotes(tab: Tab, change: (shown: Notes) => Partial<Notes>) {
  const [items, bin] = await Promise.all([tab.localStore.get<Note[]>(K.NOTES, []), tab.localStore.get<Note[]>(K.NOTES_TRASH, [])]);
  await tab.localStore.change(K.NOTES, { items, bin }, { items, bin, ...change({ items, bin }) });
}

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
  const other = await openTab(ANN, { keepOthers: true });
  await wait();
  other.putAccountValue(ANN, K.NOTES, [note('Older', 40, 'n1')]);
  await changeNotes(other, ({ items }) => ({ items: [note('Binned', 60, 'n2'), ...items], bin: [] }));
  await wait();
  expect(titles(await tab.localStore.get(K.NOTES, []))).toEqual(['Binned', 'Newest']);
  expect(await tab.localStore.get(K.NOTES_TRASH, null)).toEqual([]);
  await tab.flushPendingUserSync();
  expect(titles(cloud.get(ANN)!.get(K.NOTES))).toEqual(['Binned', 'Newest']);
});

/** Two tabs that know each other, as in a real browser: nobody takes the work of an open tab for a leftover. */
async function openTwo(): Promise<[Tab, Tab]> {
  const held: { name: string }[] = [];
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: {
    request: async (name: string) => { held.push({ name }); }, query: async () => ({ held })
  } }));
  return [await openTab(ANN), await openTab(ANN, { keepOthers: true })];
}

/** What both tabs and the server have in the end. They always have to agree. */
async function finalNotes(...tabs: Tab[]): Promise<Notes> {
  await wait();
  for (const tab of tabs) await tab.flushPendingUserSync();
  await wait();
  const onServer = () => [K.NOTES, K.NOTES_TRASH].map((key) => (cloud.get(ANN)!.get(key) ?? []) as Note[]);
  const lists = onServer();
  for (const tab of tabs) {
    expect(await tab.localStore.get(K.NOTES, [])).toEqual(lists[0]);
    expect(await tab.localStore.get(K.NOTES_TRASH, [])).toEqual(lists[1]);
    await tab.syncUserWorkspaceNow(ANN);
    expect(await tab.localStore.get(K.NOTES, [])).toEqual(lists[0]);
  }
  // And it stays that way. No tab has something older on its way.
  await wait();
  expect(onServer()).toEqual(lists);
  return { items: lists[0], bin: lists[1] };
}

const change = (id: string, patch: object) => ({ items }: Notes) =>
  ({ items: items.map((item) => item.id === id ? { ...item, ...patch } : item) });
const discard = (id: string, deletedAt: number) => ({ items, bin }: Notes) => ({
  items: items.filter((item) => item.id !== id), bin: [{ ...items.find((item) => item.id === id)!, deletedAt }, ...bin]
});

it('keeps two changes made in two tabs at the same moment', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2')]);
  const [a, b] = await openTwo();
  await Promise.all([
    changeNotes(a, ({ items }) => ({ items: [note('Added', 10, 'n3'), ...items] })),
    changeNotes(b, change('n1', { title: 'One, changed', updatedAt: 11 }))
  ]);
  expect((await finalNotes(a, b)).items.map(({ title }) => title)).toEqual(['Added', 'One, changed', 'Two']);
});

it('keeps a new note when a tab that opened during its upload changes something else', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('Old', 1, 'n1')]);
  const [a, closed] = await openTwo();
  void closed;
  let uploaded!: () => void;
  slowPush = new Promise((resolve) => { uploaded = resolve; });
  await changeNotes(a, ({ items }) => ({ items: [note('Brand new', 10, 'n0'), ...items] }));
  const upload = a.flushPendingUserSync();
  await wait();
  // The server does not have the new note yet, and nobody told this tab about it.
  const late = await openTab(ANN, { keepOthers: true });
  uploaded();
  slowPush = undefined;
  await upload;
  await wait();
  expect(titles(await late.localStore.get(K.NOTES, []))).toEqual(['Brand new', 'Old']);
  await changeNotes(late, change('n1', { title: 'Old, changed', updatedAt: 20 }));
  expect((await finalNotes(a, late)).items.map(({ title }) => title)).toEqual(['Brand new', 'Old, changed']);
});

it('keeps a pin that is set while the other tab has unsent work', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2')]);
  const [a, b] = await openTwo();
  pushFails = true;
  await changeNotes(b, change('n2', { title: 'Two, typed', updatedAt: 10 }));
  await wait();
  await changeNotes(a, change('n1', { pinned: true }));
  await wait();
  pushFails = false;
  expect((await finalNotes(a, b)).items).toEqual([{ ...note('One', 1, 'n1'), pinned: true }, { ...note('Two', 1, 'n2'), title: 'Two, typed', updatedAt: 10 }]);
});

it('keeps both texts of one note, once, when two tabs wrote in it without knowing', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('Plan', 1, 'n1'), note('Other', 1, 'n2')]);
  const [a, b] = await openTwo();
  await Promise.all([
    changeNotes(a, change('n1', { html: '<p>Words from A</p>', updatedAt: 10 })),
    changeNotes(b, change('n1', { html: '<p>Words from B</p>', updatedAt: 11 }))
  ]);
  expect((await finalNotes(a, b)).items.map(({ title, html }) => [title, html])).toEqual([
    ['Plan', '<p>Words from B</p>'], ['Plan (other version)', '<p>Words from A</p>'], ['Other', '<p>Other</p>']
  ]);
});

it('agrees where an item is when one tab deletes it and the other changes it', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2'), note('Three', 1, 'n3')]);
  const [a, b] = await openTwo();
  await Promise.all([changeNotes(a, discard('n1', 20)), changeNotes(b, change('n1', { title: 'Changed before', updatedAt: 10 }))]);
  await wait();
  await Promise.all([changeNotes(a, discard('n2', 30)), changeNotes(b, change('n2', { title: 'Changed after', updatedAt: 40 }))]);
  const { items, bin: binned } = await finalNotes(a, b);
  expect(items.map(({ title }) => title)).toEqual(['Changed after', 'Three']);
  expect(binned.map(({ title }) => title)).toEqual(['Changed before']);
});

it('takes over a new order, and keeps it when the other tab changes something', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2'), note('Three', 1, 'n3')]);
  const [a, b] = await openTwo();
  await changeNotes(a, ({ items: [one, two, three] }) => ({ items: [three, one, two] }));
  await wait();
  expect((await b.localStore.get<Note[]>(K.NOTES, [])).map(({ title }) => title)).toEqual(['Three', 'One', 'Two']);
  await changeNotes(b, change('n1', { pinned: true }));
  expect((await finalNotes(a, b)).items.map(({ title }) => title)).toEqual(['Three', 'One', 'Two']);
});

/** The next upload stays on its way until the returned function is called. */
function holdUpload() {
  let release!: () => void;
  slowPush = new Promise((resolve) => { release = resolve; });
  return () => {
    slowPush = undefined;
    release();
  };
}

it('keeps what the other tab just changed when a download still has the older list', async () => {
  // Somebody types in one tab, goes to the other one, and closes the first.
  cloud.get(ANN)!.set(K.NOTES, [note('Draft', 1, 'n1'), note('Other', 1, 'n2')]);
  const [a, b] = await openTwo();
  const release = holdUpload();
  await changeNotes(a, change('n1', { title: 'Finished', updatedAt: 10 }));
  const upload = a.flushPendingUserSync();
  await wait();
  await b.syncUserWorkspaceNow(ANN);
  expect(titles(await b.localStore.get(K.NOTES, []))).toEqual(['Finished', 'Other']);
  release();
  await upload;
  channels[0].close();
  channels.shift();
  await changeNotes(b, change('n2', { pinned: true }));
  expect(titles((await finalNotes(b)).items)).toEqual(['Finished', 'Other']);
});

it('does not bring back what the other tab just deleted when a download still has the older list', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('Deleted', 1, 'n1'), note('Other', 1, 'n2')]);
  const [a, b] = await openTwo();
  const release = holdUpload();
  await changeNotes(a, discard('n1', 10));
  const upload = a.flushPendingUserSync();
  await wait();
  // The server does not have a bin yet, so it only sends the list.
  await b.syncUserWorkspaceNow(ANN);
  expect(titles(await b.localStore.get(K.NOTES, []))).toEqual(['Other']);
  expect(titles(await b.localStore.get(K.NOTES_TRASH, []))).toEqual(['Deleted']);
  release();
  await upload;
  const { items, bin } = await finalNotes(a, b);
  expect([titles(items), titles(bin)]).toEqual([['Other'], ['Deleted']]);
});

it('uploads the bin together with words typed here, when a phone saved its older bin just before', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('Deleted', 1, 'n1'), note('Other', 1, 'n2'), note('Deleted on my phone', 1, 'n3')]);
  const [a, b] = await openTwo();
  await changeNotes(a, discard('n1', 10));
  await a.flushPendingUserSync();
  await wait();
  // The phone has not heard of that yet. It saves its whole list and its whole bin.
  cloud.get(ANN)!.set(K.NOTES, [note('Deleted', 1, 'n1'), note('Other', 1, 'n2')])
    .set(K.NOTES_TRASH, [{ ...note('Deleted on my phone', 1, 'n3'), deletedAt: 20 }]);
  await changeNotes(b, change('n2', { title: 'Typed here', updatedAt: 30 }));
  await b.syncUserWorkspaceNow(ANN);
  const [items, bin] = [K.NOTES, K.NOTES_TRASH].map((key) => titles(cloud.get(ANN)!.get(key)));
  expect([items, bin.sort()]).toEqual([['Typed here'], ['Deleted', 'Deleted on my phone']]);
});

it('keeps both changes when the first upload arrives last', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2')]);
  const [a, b] = await openTwo();
  const release = holdUpload();
  await changeNotes(a, change('n1', { title: 'One, changed', updatedAt: 10 }));
  const upload = a.flushPendingUserSync();
  await wait();
  slowPush = undefined;
  await changeNotes(b, change('n2', { title: 'Two, changed', updatedAt: 11 }));
  await b.flushPendingUserSync();
  await wait();
  release();
  await upload;
  expect(titles((await finalNotes(a, b)).items)).toEqual(['One, changed', 'Two, changed']);
});

it('keeps work from another device that only one of the tabs has downloaded', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1')]);
  const [a, b] = await openTwo();
  cloud.get(ANN)!.set(K.NOTES, [note('From my phone', 5, 'n2'), note('One', 1, 'n1')]);
  await b.syncUserWorkspaceNow(ANN);
  await changeNotes(a, change('n1', { pinned: true }));
  await wait();
  expect(titles(await a.localStore.get(K.NOTES, []))).toEqual(['From my phone', 'One']);
  expect(titles((await finalNotes(a, b)).items)).toEqual(['From my phone', 'One']);
});

it.each([['has them', 1], ['has not downloaded them yet', 0]])('keeps the words from a phone when somebody pins and renames the note in the tab that %s', async (_name, who) => {
  cloud.get(ANN)!.set(K.NOTES, [note('Plan', 1, 'n1')]);
  const tabs = await openTwo();
  const written = { ...note('Plan', 50, 'n1'), html: '<p>Words from my phone</p>', shareIds: ['shared there'] };
  cloud.get(ANN)!.set(K.NOTES, [written]);
  // Only the tab in front downloads.
  await tabs[1].syncUserWorkspaceNow(ANN);
  await changeNotes(tabs[who], change('n1', { pinned: true }));
  await wait();
  await changeNotes(tabs[who], change('n1', { title: 'Renamed', updatedAt: 60 }));
  const { items, bin } = await finalNotes(...tabs);
  expect(items).toMatchObject([{ id: 'n1', title: 'Renamed', html: written.html, shareIds: written.shareIds, pinned: true }]);
  expect([items.length, bin.length]).toEqual([1, 0]);
});

it('lets two tabs rest once they agree', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1'), note('Two', 1, 'n2')]);
  const [a, b] = await openTwo();
  await Promise.all([changeNotes(a, change('n1', { pinned: true })), changeNotes(b, change('n2', { pinned: true }))]);
  await finalNotes(a, b);
  const sent = channels.map((channel) => vi.spyOn(channel, 'postMessage'));
  const uploads = vi.mocked(fetch).mock.calls.length;
  await wait(300);
  sent.forEach((post) => expect(post).not.toHaveBeenCalled());
  expect(fetch).toHaveBeenCalledTimes(uploads);
});

it('takes over a list from a tab that still runs the version before this one', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('One', 1, 'n1')]);
  const tab = await openTab(ANN);
  await changeNotes(tab, ({ items }) => ({ items: [note('Only here', 5, 'n2'), ...items] }));
  // That version sends its whole list and does not say what it changed.
  const older = new BroadcastChannel('playground-workspace-v1');
  older.postMessage({ uid: ANN, from: 'older', rows: [{ key: K.NOTES, value: [note('One, changed', 10, 'n1')] }] });
  await wait();
  expect(titles(await tab.localStore.get(K.NOTES, []))).toEqual(['One, changed', 'Only here']);
});

it('keeps what was typed just before another tab answers with a newer text of the same note', async () => {
  cloud.get(ANN)!.set(K.NOTES, [note('Plan', 1, 'n1')]);
  const tab = await openTab(ANN);
  await changeNotes(tab, change('n1', { html: '<p>Words from here</p>', updatedAt: 10 }));
  // An answer does not say what was changed, and the other tab has not heard of these words yet.
  const other = new BroadcastChannel('playground-workspace-v1');
  other.postMessage({ uid: ANN, from: 'other', rows: [{ key: K.NOTES, value: [{ ...note('Plan', 20, 'n1'), html: '<p>From there</p>' }] }] });
  expect((await finalNotes(tab)).items.map(({ html }) => html)).toEqual(['<p>Words from here</p><p>From there</p>']);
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

it('keeps imported statements on the device: never uploaded, not readable, and not for the next person', async () => {
  const large = withLargeStore();
  const ann = await openTab(ANN);
  await ann.localStore.set(K.FINANCE, { version: 1, rows: [{ description: 'RENT FOR ANN MAPLE COURT' }] });
  await ann.localStore.set(K.NOTES, [note('Goes up as always', 10)]);
  await ann.syncUserWorkspaceNow(ANN);
  expect(cloud.get(ANN)!.get(K.NOTES)).toMatchObject([{ title: 'Goes up as always' }]);
  expect(cloud.get(ANN)!.has(K.FINANCE)).toBe(false);
  expect(await ann.localStore.get(K.FINANCE, null)).toMatchObject({ rows: [{ description: 'RENT FOR ANN MAPLE COURT' }] });
  expect(deviceText() + JSON.stringify([...large])).not.toMatch(/MAPLE COURT/);
  const ben = await openTab(BEN);
  expect(await ben.localStore.get(K.FINANCE, null)).toBeNull();
  expect(cloud.get(BEN)!.has(K.FINANCE)).toBe(false);
});

it('says when statements cannot be saved here, instead of losing them without a word', async () => {
  // This test page has no large store (IndexedDB), like a browser that refuses it.
  const ann = await openTab(ANN);
  expect(ann.canKeepOnDevice(ANN)).toBe(false);
  await expect(ann.localStore.set(K.FINANCE, { version: 1 })).rejects.toThrow();
  vi.stubGlobal('indexedDB', {});
  expect(ann.canKeepOnDevice(ANN)).toBe(true);
  keys.delete(BEN);
  const ben = await openTab(BEN);
  expect(ben.canKeepOnDevice(BEN)).toBe(false);
});
