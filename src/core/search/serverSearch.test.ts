// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toBase64 } from '../crypto/sealedBox';

const vault = vi.hoisted(() => ({ state: { userId: 'ann', status: 'unencrypted', kid: null } as Record<string, unknown> }));
const signIn = vi.hoisted(() => ({
  getValidSupabaseAccessToken: vi.fn(async () => 'token'), refreshSupabaseSession: vi.fn(async () => 'new-token')
}));
const clearSearchCodes = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../auth/supabaseAuthAdapter', () => signIn);
vi.mock('../crypto/e2eeSession', () => ({ getE2eeState: () => vault.state }));
vi.mock('../storage/cloudSyncAdapter', () => ({
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://mock.supabase.co', supabaseAnonKey: 'anon' })
}));
vi.mock('../storage/dejaVuCleanup', () => ({ clearSearchCodes }));

const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const codes = (texts: number, model = 'gte-base-1') =>
  Response.json({ state: 'on', model, codes: toBase64(new Uint8Array(texts * 768).fill(7)) });
const sent = () => network.mock.calls.map(([url, init]) => [url.split('/').at(-1), JSON.parse(String(init.body))]);

let search: typeof import('./serverSearch');
let setActiveUserScopeId: (uid: string | null) => void;
/** Starts in a fresh tab, where the database gives this answer. */
async function open(answer: string) {
  network.mockResolvedValueOnce(Response.json(answer));
  await search.loadServerSearchState('ann');
  network.mockClear();
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 5, 20) });
  vi.stubGlobal('fetch', network);
  vault.state = { userId: 'ann', status: 'unencrypted', kid: null };
  ({ setActiveUserScopeId } = await import('../storage/scope'));
  setActiveUserScopeId('ann');
  search = await import('./serverSearch');
});
afterEach(() => {
  setActiveUserScopeId(null);
  network.mockReset();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ['ask', 'ask'], ['on', 'on'], ['off', 'off'], ['vault', 'none'], ['closed', 'none'], ['unavailable', 'none']
])('asks the database once for each visit: %s', async (answer, state) => {
  network.mockResolvedValue(Response.json(answer));
  expect(search.getServerSearchState('ann')).toBe('checking');
  await Promise.all([search.loadServerSearchState('ann'), search.loadServerSearchState('ann')]);
  await search.loadServerSearchState('ann');
  expect(search.getServerSearchState('ann')).toBe(state);
  expect(sent()).toEqual([['smart_search_state', {}]]);
  // Codes that were left on this device go too, for example after a "no" on another device.
  expect(clearSearchCodes).toHaveBeenCalledTimes(state === 'off' ? 1 : 0);
});

it('is never on for an account with a vault, or before that is certain', async () => {
  await open('on');
  for (const [status, state] of [['locked', 'none'], ['unlocked', 'none'], ['unknown', 'checking'], ['unencrypted', 'on']]) {
    vault.state = { userId: 'ann', status, kid: null };
    expect(search.getServerSearchState('ann')).toBe(state);
  }
  vault.state = { userId: 'bob', status: 'unencrypted', kid: null };
  expect(search.getServerSearchState('ann')).toBe('checking');
});

it('changes nothing while the database does not have smart search yet', async () => {
  network.mockResolvedValue(new Response('{}', { status: 404 }));
  await search.loadServerSearchState('ann');
  expect(search.getServerSearchState('ann')).toBe('none');
});

it('says when it could not find out, and tries again', async () => {
  network.mockRejectedValueOnce(new TypeError('offline'));
  await search.loadServerSearchState('ann');
  expect(search.getServerSearchState('ann')).toBe('failed');
  network.mockResolvedValueOnce(Response.json('on'));
  const again = search.loadServerSearchState('ann');
  expect(search.getServerSearchState('ann')).toBe('checking');
  await again;
  expect(search.getServerSearchState('ann')).toBe('on');
});

it('saves the answer, and a no deletes the codes on this device', async () => {
  await open('ask');
  const listener = vi.fn();
  search.subscribeServerSearch(listener);
  network.mockResolvedValueOnce(Response.json('on'));
  await search.chooseServerSearch('ann', true);
  expect(search.getServerSearchState('ann')).toBe('on');
  network.mockResolvedValueOnce(Response.json('off'));
  await search.chooseServerSearch('ann', false);
  expect(search.getServerSearchState('ann')).toBe('off');
  expect(clearSearchCodes).toHaveBeenCalledWith('ann');
  expect(listener).toHaveBeenCalledTimes(2);
  expect(sent()).toEqual([['smart_search_choose', { allow: true }], ['smart_search_choose', { allow: false }]]);

  // An answer that was not saved must not look saved.
  network.mockResolvedValueOnce(new Response('', { status: 500 }));
  await search.chooseServerSearch('ann', true);
  expect(search.getServerSearchState('ann')).toBe('failed');
});

it('keeps a no when an earlier request to our server ends after it', async () => {
  await open('on');
  let finish!: (response: Response) => void;
  network.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const reading = search.readOnServer('ann', ['Dentist']);
  await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
  network.mockResolvedValueOnce(Response.json('off'));
  await search.chooseServerSearch('ann', false);
  finish(codes(1));
  await reading;
  expect(search.getServerSearchState('ann')).toBe('off');
});

it('returns one code for each text and never sends two requests at once', async () => {
  await open('on');
  const waiting: (() => void)[] = [];
  network.mockImplementation((_url, init) => new Promise((resolve) => {
    waiting.push(() => resolve(codes(JSON.parse(String(init.body)).texts.length)));
  }));
  const outdated = new AbortController();
  const all = [
    search.readOnServer('ann', ['a', 'b']), search.readOnServer('ann', ['den'], outdated.signal), search.readOnServer('ann', ['dentist'])
  ];
  await vi.waitFor(() => expect(waiting).toHaveLength(1));
  expect(network).toHaveBeenCalledOnce();
  expect(network.mock.calls[0][0]).toBe('/api/search-model');
  expect(network.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer token' });
  // A search that was typed over meanwhile is not worth a request.
  outdated.abort();
  waiting[0]();
  await vi.waitFor(() => expect(waiting).toHaveLength(2));
  waiting[1]();
  const [two, none, one] = await Promise.all(all);
  expect(two!.map((code) => code.length)).toEqual([768, 768]);
  expect(two![0][0]).toBe(7);
  expect(none).toBeNull();
  expect(one).toHaveLength(1);
  expect(sent()).toEqual([['search-model', { texts: ['a', 'b'] }], ['search-model', { texts: ['dentist'] }]]);
});

it('goes on after a request that failed', async () => {
  await open('on');
  network.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(codes(1));
  await expect(search.readOnServer('ann', ['a'])).rejects.toThrow('offline');
  expect(await search.readOnServer('ann', ['a'])).toHaveLength(1);
  expect(search.getServerSearchState('ann')).toBe('on');
});

it('renews an old sign-in once, for our server and for the database', async () => {
  await open('on');
  const old = () => new Response('', { status: 401 });
  network.mockResolvedValueOnce(old()).mockResolvedValueOnce(codes(1));
  expect(await search.readOnServer('ann', ['a'])).toHaveLength(1);
  network.mockResolvedValueOnce(old()).mockResolvedValueOnce(Response.json([]));
  expect(await search.askDatabase('ann', 'codes')).toEqual([]);
  expect(network.mock.calls.map(([, init]) => new Headers(init.headers).get('authorization')))
    .toEqual(['Bearer token', 'Bearer new-token', 'Bearer token', 'Bearer new-token']);
  expect(new Headers(network.mock.calls[3][1].headers).get('apikey')).toBe('anon');
  network.mockImplementation(async () => old());
  await expect(search.readOnServer('ann', ['a'])).rejects.toThrow('401');
  await expect(search.askDatabase('ann', 'codes')).rejects.toThrow('401');
  expect(signIn.refreshSupabaseSession).toHaveBeenCalledTimes(4);
});

it('refuses codes from another model or of the wrong length', async () => {
  await open('on');
  network.mockResolvedValueOnce(codes(1, 'gte-base-2')).mockResolvedValueOnce(codes(2));
  await expect(search.readOnServer('ann', ['a'])).rejects.toThrow('Refresh');
  await expect(search.readOnServer('ann', ['a'])).rejects.toThrow('Refresh');
});

it('rests when the free time of the day is used up, and goes on at midnight UTC', async () => {
  await open('on');
  network.mockResolvedValueOnce(Response.json({ state: 'resting' }));
  expect(await search.readOnServer('ann', ['a'])).toBeNull();
  expect(search.getServerSearchState('ann')).toBe('resting');
  expect(new Date(search.restEndsAt()).toISOString()).toBe('2027-01-06T00:00:00.000Z');
  await vi.advanceTimersByTimeAsync(4 * 3600_000 - 1);
  expect(search.getServerSearchState('ann')).toBe('resting');
  await vi.advanceTimersByTimeAsync(1);
  expect(search.getServerSearchState('ann')).toBe('on');
});

it('drops an answer that arrives after another account signed in', async () => {
  let finish!: (response: Response) => void;
  network.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const late = search.loadServerSearchState('ann');
  await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
  setActiveUserScopeId('bob');
  vault.state = { userId: 'bob', status: 'unencrypted', kid: null };
  network.mockResolvedValueOnce(Response.json('ask'));
  await search.loadServerSearchState('bob');
  finish(Response.json('on'));
  await late;
  expect(search.getServerSearchState('bob')).toBe('ask');
  await expect(search.readOnServer('ann', ['a'])).rejects.toThrow('Not signed in');
  await expect(search.askDatabase('ann', 'codes')).rejects.toThrow('Not signed in');
  expect(network).toHaveBeenCalledTimes(2);
});

it('wakes the server while someone types, but not again while it is awake', async () => {
  await open('on');
  network.mockImplementation(async () => codes(0));
  search.wakeServer('ann');
  search.wakeServer('ann');
  await vi.advanceTimersByTimeAsync(60_000);
  search.wakeServer('ann');
  expect(sent()).toEqual([['search-model', { texts: [] }]]);
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  search.wakeServer('ann');
  await vi.advanceTimersByTimeAsync(0);
  expect(network).toHaveBeenCalledTimes(2);
});
