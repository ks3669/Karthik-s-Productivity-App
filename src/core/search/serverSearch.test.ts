// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toBase64 } from '../crypto/sealedBox';

const vault = vi.hoisted(() => ({
  state: { userId: 'ann', status: 'unencrypted', kid: null } as Record<string, unknown>, listeners: new Set<() => void>()
}));
const signIn = vi.hoisted(() => ({
  getValidSupabaseAccessToken: vi.fn(async () => 'token'), refreshSupabaseSession: vi.fn(async () => 'new-token')
}));
const clearSearchCodes = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../auth/supabaseAuthAdapter', () => signIn);
vi.mock('../crypto/e2eeSession', () => ({
  getE2eeState: () => vault.state,
  subscribeE2eeState: (listener: () => void) => { vault.listeners.add(listener); }
}));
vi.mock('../storage/cloudSyncAdapter', () => ({
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://mock.supabase.co', supabaseAnonKey: 'anon' })
}));
vi.mock('../storage/dejaVuCleanup', () => ({ clearSearchCodes }));

type Network = (url: string, init: RequestInit) => Promise<Response>;
/** Answers what the database is asked before every text. Everything else goes to `network`. */
const database = vi.fn<Network>();
const network = vi.fn<Network>();
const everything = vi.fn<Network>((url, init) => (url.endsWith('/smart_search_state') ? database : network)(url, init));
const says = (answer: string) => database.mockImplementation(async () => Response.json(answer));
const codes = (texts: number, model = 'gte-base-1') =>
  Response.json({ state: 'on', model, codes: toBase64(new Uint8Array(texts * 768).fill(7)) });
const codesFor = async (_url: string, init: RequestInit) => codes(JSON.parse(String(init.body)).texts.length);
/** Everything that left this device, in order. */
const sent = () => everything.mock.calls.map(([url, init]) => [url.split('/').at(-1), JSON.parse(String(init.body))]);
const sentTexts = () => sent().filter(([name]) => name === 'search-model').map(([, { texts }]) => texts.join());
/** An answer that comes when the test says so. Like a real one, it ends when the request is cancelled. */
function later() {
  let finish!: (response: Response) => void;
  const answer: Network = (_url, { signal }) => new Promise((resolve, reject) => {
    finish = resolve;
    signal?.addEventListener('abort', () => reject(signal.reason));
  });
  return { answer, finish: (response: Response) => finish(response) };
}
const none = () => null;

let search: typeof import('./serverSearch');
let setActiveUserScopeId: (uid: string | null) => void;
/** Starts in a fresh tab, where the database gives this answer. */
async function open(answer: string) {
  says(answer);
  await search.loadServerSearchState('ann');
  everything.mockClear();
  database.mockClear();
}
const leaveTabs: (() => void)[] = [];
/** Loads the code again, exactly as another tab of the same browser would. */
async function anotherTab(uid: string): Promise<typeof search> {
  vi.resetModules();
  const scope = await import('../storage/scope');
  scope.setActiveUserScopeId(uid);
  leaveTabs.push(() => scope.setActiveUserScopeId(null));
  return import('./serverSearch');
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 5, 20) });
  vi.stubGlobal('fetch', everything);
  vault.listeners.clear();
  vault.state = { userId: 'ann', status: 'unencrypted', kid: null };
  ({ setActiveUserScopeId } = await import('../storage/scope'));
  setActiveUserScopeId('ann');
  search = await import('./serverSearch');
});
afterEach(() => {
  setActiveUserScopeId(null);
  leaveTabs.splice(0).forEach((leave) => leave());
  network.mockReset();
  database.mockReset();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ['ask', 'ask'], ['on', 'on'], ['off', 'off'], ['vault', 'none'], ['closed', 'none'], ['unavailable', 'none']
])('asks the database once for each visit: %s', async (answer, state) => {
  says(answer);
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
  database.mockResolvedValue(new Response('{}', { status: 404 }));
  await search.loadServerSearchState('ann');
  expect(search.getServerSearchState('ann')).toBe('none');
});

it('says when it could not find out, and tries again', async () => {
  database.mockRejectedValueOnce(new TypeError('offline'));
  await search.loadServerSearchState('ann');
  expect(search.getServerSearchState('ann')).toBe('failed');
  says('on');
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
  expect(sent()).toEqual([
    ['smart_search_state', {}], ['search-model', { texts: ['a', 'b'] }],
    ['smart_search_state', {}], ['search-model', { texts: ['dentist'] }]
  ]);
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

it('needs a sign-in of this person, also after it was renewed', async () => {
  const signInOf = (sub: string) => `made.${btoa(JSON.stringify({ sub }))}.up`;
  const signedIn = (...people: string[]) =>
    people.forEach((sub) => signIn.getValidSupabaseAccessToken.mockResolvedValueOnce(signInOf(sub)));
  const refused = (request: Promise<unknown>) => expect(request).rejects.toThrow('Not signed in');
  await open('on');
  signedIn('bob');
  await refused(search.readOnServer('ann', ['a']));
  signedIn('bob');
  await refused(search.askDatabase('ann', 'save'));
  // It changes right before the database is asked.
  signedIn('ann', 'bob');
  await refused(search.readOnServer('ann', ['a']));
  expect(sent()).toEqual([]);

  // It has run out, and the new one is not theirs.
  signedIn('ann', 'ann');
  signIn.refreshSupabaseSession.mockResolvedValueOnce(signInOf('bob'));
  network.mockResolvedValueOnce(new Response('', { status: 401 }));
  await refused(search.readOnServer('ann', ['a']));
  expect(everything.mock.calls.map(([, { headers }]) => new Headers(headers).get('authorization')))
    .toEqual(Array(2).fill(`Bearer ${signInOf('ann')}`));

  // Their no still counts here at once, and it is saved later.
  everything.mockClear();
  signedIn('bob');
  await search.chooseServerSearch('ann', false);
  expect(search.getServerSearchState('ann')).toBe('failed');
  expect(sent()).toEqual([]);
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
  database.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const late = search.loadServerSearchState('ann');
  await vi.waitFor(() => expect(database).toHaveBeenCalledOnce());
  setActiveUserScopeId('bob');
  vault.state = { userId: 'bob', status: 'unencrypted', kid: null };
  says('ask');
  await search.loadServerSearchState('bob');
  finish(Response.json('on'));
  await late;
  expect(search.getServerSearchState('bob')).toBe('ask');
  await expect(search.readOnServer('ann', ['a'])).rejects.toThrow('Not signed in');
  await expect(search.askDatabase('ann', 'codes')).rejects.toThrow('Not signed in');
  expect(everything).toHaveBeenCalledTimes(2);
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

it('asks the database right before every text, and only then', async () => {
  await open('on');
  network.mockImplementation(codesFor);
  await search.readOnServer('ann', []);
  await search.readOnServer('ann', ['a']);
  await search.readOnServer('ann', ['b']);
  expect(sent()).toEqual([
    ['search-model', { texts: [] }],
    ['smart_search_state', {}], ['search-model', { texts: ['a'] }],
    ['smart_search_state', {}], ['search-model', { texts: ['b'] }]
  ]);
});

it.each([
  ['off', async () => Response.json('off')], ['ask', async () => Response.json('ask')],
  ['none', async () => Response.json('vault')], ['none', async () => Response.json('closed')],
  ['none', async () => Response.json('unavailable')], ['none', async () => new Response('{}', { status: 404 })],
  ['on', async () => Response.json('perhaps')], ['on', async () => Response.json({ state: 'on' })],
  ['on', async () => new Response('<html>on</html>')], ['on', async () => new Response('"on"', { status: 500 })],
  ['on', async () => { throw new TypeError('offline'); }]
])('sends no text without a clear yes (%#)', async (state, answer) => {
  await open('on');
  network.mockImplementation(codesFor);
  database.mockImplementation(answer);
  expect(await search.readOnServer('ann', ['a']).catch(none)).toBeNull();
  expect(search.getServerSearchState('ann')).toBe(state);
  expect(sentTexts()).toEqual([]);
  // After a problem the next one is asked for again. After a clear answer nobody asks.
  says('on');
  await search.readOnServer('ann', ['b']);
  expect(sentTexts()).toEqual(state === 'on' ? ['b'] : []);
});

it('waits five seconds for a yes and not longer', async () => {
  await open('on');
  network.mockImplementation(codesFor);
  database.mockImplementationOnce(later().answer);
  const reading = search.readOnServer('ann', ['a']).catch(none);
  const ended = vi.fn();
  void reading.then(ended);
  await vi.advanceTimersByTimeAsync(4999);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(ended).toHaveBeenCalledWith(null);
  expect(sentTexts()).toEqual([]);
  expect(await search.readOnServer('ann', ['b'])).toHaveLength(1);
});

it.each([['forward', 3600_000], ['back', -3600_000]])('does not count a yes from before the clock went %s', async (_name, ms) => {
  // Timers rest while a computer sleeps. Only the clock tells that the answer is old.
  await open('on');
  network.mockImplementation(codesFor);
  const question = later();
  database.mockImplementationOnce(question.answer);
  const reading = search.readOnServer('ann', ['a']).catch(none);
  await vi.waitFor(() => expect(database).toHaveBeenCalledOnce());
  vi.setSystemTime(Date.now() + ms);
  question.finish(Response.json('on'));
  expect(await reading).toBeNull();
  expect(sentTexts()).toEqual([]);
});

/** The person answers in this tab, and it is saved. */
async function choose(allow: boolean) {
  network.mockResolvedValueOnce(Response.json(allow ? 'on' : 'off'));
  await search.chooseServerSearch('ann', allow);
}

it('throws away what waits when the answer changes', async () => {
  await open('on');
  const first = later();
  network.mockImplementationOnce(first.answer);
  const all = ['a', 'b', 'c'].map((text) => search.readOnServer('ann', [text]));
  await vi.waitFor(() => expect(sentTexts()).toEqual(['a']));
  says('off');
  first.finish(codes(1));
  expect((await Promise.all(all)).slice(1)).toEqual([null, null]);
  expect(sentTexts()).toEqual(['a']);
  expect(search.getServerSearchState('ann')).toBe('off');
  // The third did not have to ask.
  expect(database).toHaveBeenCalledTimes(2);
});

it('throws it away also when the answer is a yes again later', async () => {
  await open('on');
  let renew!: (token: string) => void;
  signIn.getValidSupabaseAccessToken.mockReturnValueOnce(new Promise((resolve) => { renew = resolve; }));
  const all = ['a', 'b'].map((text) => search.readOnServer('ann', [text]));
  await vi.waitFor(() => expect(signIn.getValidSupabaseAccessToken).toHaveBeenCalledTimes(2));
  await choose(false);
  await choose(true);
  expect(search.getServerSearchState('ann')).toBe('on');
  renew('token');
  expect(await Promise.all(all)).toEqual([null, null]);
  expect(sentTexts()).toEqual([]);
});

it.each(['on', 'off'])('does not take over an "%s" that is older than the last choice', async (old) => {
  await open('on');
  const question = later();
  database.mockImplementationOnce(question.answer);
  const reading = search.readOnServer('ann', ['a']);
  await vi.waitFor(() => expect(database).toHaveBeenCalledOnce());
  await choose(false);
  if (old === 'off') await choose(true);
  question.finish(Response.json(old));
  expect(await reading).toBeNull();
  expect(search.getServerSearchState('ann')).toBe(old === 'on' ? 'off' : 'on');
  expect(sentTexts()).toEqual([]);
});

it('does not take over the first answer of a visit when the person has chosen meanwhile', async () => {
  const question = later();
  database.mockImplementationOnce(question.answer);
  const loading = search.loadServerSearchState('ann');
  await vi.waitFor(() => expect(database).toHaveBeenCalledOnce());
  await choose(false);
  question.finish(Response.json('on'));
  await loading;
  expect(search.getServerSearchState('ann')).toBe('off');
});

it('counts a no at once, before it is saved', async () => {
  await open('on');
  const question = later(), save = later();
  database.mockImplementationOnce(question.answer);
  const reading = search.readOnServer('ann', ['a']).catch(none);
  await vi.waitFor(() => expect(database).toHaveBeenCalledOnce());
  network.mockImplementationOnce(save.answer);
  const saving = search.chooseServerSearch('ann', false);
  expect(search.getServerSearchState('ann')).toBe('off');
  expect(clearSearchCodes).toHaveBeenCalledWith('ann');
  // The yes was asked for before the no.
  question.finish(Response.json('on'));
  expect(await reading).toBeNull();
  expect(search.getServerSearchState('ann')).toBe('off');
  await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
  save.finish(Response.json('off'));
  await saving;
  expect(search.getServerSearchState('ann')).toBe('off');
  expect(sentTexts()).toEqual([]);
  // The page may be closed at once. The answer still has to arrive.
  expect(network.mock.calls[0][1].keepalive).toBe(true);
});

it('takes back a request that is on its way as soon as it is known that nothing may be read', async () => {
  await open('on');
  network.mockImplementationOnce(later().answer);
  const all = ['a', 'b'].map((text) => search.readOnServer('ann', [text]));
  await vi.waitFor(() => expect(sentTexts()).toEqual(['a']));
  // Another change of the same account does not stop it.
  vault.listeners.forEach((listener) => listener());
  expect(network.mock.calls[0][1].signal!.aborted).toBe(false);
  vault.state = { userId: 'ann', status: 'locked', kid: 'k' };
  vault.listeners.forEach((listener) => listener());
  expect(network.mock.calls[0][1].signal!.aborted).toBe(true);
  expect(await Promise.all(all)).toEqual([null, null]);
  expect(sentTexts()).toEqual(['a']);
  expect(database).toHaveBeenCalledOnce();
});

it('tells the other tabs of this browser at once, without the network', async () => {
  await open('on');
  const second = await anotherTab('ann'), stranger = await anotherTab('bob');
  await second.loadServerSearchState('ann');
  vault.state = { userId: 'bob', status: 'unencrypted', kid: null };
  await stranger.loadServerSearchState('bob');
  vault.state = { userId: 'ann', status: 'unencrypted', kid: null };
  network.mockImplementationOnce(later().answer);
  const all = ['a', 'b'].map((text) => second.readOnServer('ann', [text]));
  await vi.waitFor(() => expect(sentTexts()).toEqual(['a']));
  const [, request] = network.mock.calls[0];
  database.mockClear();

  const save = later();
  network.mockImplementationOnce(save.answer);
  const saving = search.chooseServerSearch('ann', false);
  await vi.waitFor(() => expect(second.getServerSearchState('ann')).toBe('off'));
  expect(request.signal!.aborted).toBe(true);
  expect(await Promise.all(all)).toEqual([null, null]);
  expect(await second.readOnServer('ann', ['c'])).toBeNull();
  expect(sentTexts()).toEqual(['a']);
  expect(database).not.toHaveBeenCalled();
  save.finish(Response.json('off'));
  await saving;

  network.mockResolvedValueOnce(Response.json('on'));
  await search.chooseServerSearch('ann', true);
  await vi.waitFor(() => expect(second.getServerSearchState('ann')).toBe('on'));
  // Somebody else in this browser has an answer of their own.
  vault.state = { userId: 'bob', status: 'unencrypted', kid: null };
  expect(stranger.getServerSearchState('bob')).toBe('on');
});

it('asks again before the second try with a renewed sign-in', async () => {
  await open('on');
  network.mockImplementationOnce(async () => {
    says('off');
    return new Response('', { status: 401 });
  });
  expect(await search.readOnServer('ann', ['a']).catch(none)).toBeNull();
  expect(sentTexts()).toEqual(['a']);
  expect(signIn.refreshSupabaseSession).toHaveBeenCalledOnce();
  expect(search.getServerSearchState('ann')).toBe('off');
});

it('sends nothing for an account that was left while the database was asked', async () => {
  await open('on');
  const question = later();
  database.mockImplementationOnce(question.answer);
  const reading = search.readOnServer('ann', ['a']).catch(none);
  await vi.waitFor(() => expect(database).toHaveBeenCalledOnce());
  setActiveUserScopeId('bob');
  question.finish(Response.json('on'));
  expect(await reading).toBeNull();
  expect(sentTexts()).toEqual([]);
});

/** Somebody else uses this tab for a while. Afterwards the app asks where the account stands. */
async function comeBack() {
  setActiveUserScopeId('bob');
  await search.loadServerSearchState('bob');
  setActiveUserScopeId('ann');
  everything.mockClear();
  await search.loadServerSearchState('ann');
}

it('saves a no that could not be saved, instead of asking for the old answer', async () => {
  await open('on');
  const fail = async () => {
    network.mockResolvedValueOnce(new Response('', { status: 500 }));
    await search.chooseServerSearch('ann', false);
    expect(search.getServerSearchState('ann')).toBe('failed');
  };
  await fail();
  const seen: string[] = [];
  search.subscribeServerSearch(() => seen.push(search.getServerSearchState('ann')));
  network.mockResolvedValueOnce(Response.json('off'));
  await search.loadServerSearchState('ann');
  expect(sent()).toEqual([['smart_search_choose', { allow: false }], ['smart_search_choose', { allow: false }]]);
  expect(seen).toEqual(['off']);
  // Once it is saved, a later visit asks. There may be a yes from another device.
  await comeBack();
  expect(sent()).toEqual([['smart_search_state', {}]]);
  expect(search.getServerSearchState('ann')).toBe('on');

  // A yes in another tab is newer as well.
  await fail();
  const second = await anotherTab('ann');
  await second.loadServerSearchState('ann');
  network.mockResolvedValueOnce(Response.json('on'));
  await second.chooseServerSearch('ann', true);
  await vi.waitFor(() => expect(search.getServerSearchState('ann')).toBe('on'));
  await comeBack();
  expect(sent()).toEqual([['smart_search_state', {}]]);
});

it('saves a no by itself as soon as the network is back', async () => {
  await open('on');
  network.mockRejectedValueOnce(new TypeError('offline'));
  await search.chooseServerSearch('ann', false);
  expect(search.getServerSearchState('ann')).toBe('failed');
  network.mockResolvedValueOnce(Response.json('off'));
  dispatchEvent(new Event('online'));
  expect(search.getServerSearchState('ann')).toBe('off');
  await vi.advanceTimersByTimeAsync(0);
  expect(sent()).toEqual([['smart_search_choose', { allow: false }], ['smart_search_choose', { allow: false }]]);
  // Now there is nothing left to save.
  dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(0);
  expect(everything).toHaveBeenCalledTimes(2);
  expect(search.getServerSearchState('ann')).toBe('off');
});

it('lets every tab find out by itself that the day is used up', async () => {
  await open('on');
  const second = await anotherTab('ann');
  await second.loadServerSearchState('ann');
  network.mockResolvedValueOnce(Response.json({ state: 'resting' }));
  expect(await search.readOnServer('ann', ['a'])).toBeNull();
  // This one is heard, so the one before it was not told.
  network.mockResolvedValueOnce(Response.json('off'));
  const seen: string[] = [];
  second.subscribeServerSearch(() => seen.push(second.getServerSearchState('ann')));
  await search.chooseServerSearch('ann', false);
  await vi.waitFor(() => expect(seen).toEqual(['off']));
});

it('keeps the last of two quick answers, and saves them in this order', async () => {
  await open('ask');
  const yes = later();
  network.mockImplementationOnce(yes.answer).mockResolvedValueOnce(Response.json('off'));
  const seen: string[] = [];
  search.subscribeServerSearch(() => seen.push(search.getServerSearchState('ann')));
  const both = [search.chooseServerSearch('ann', true), search.chooseServerSearch('ann', false)];
  await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
  yes.finish(Response.json('on'));
  await Promise.all(both);
  expect(sent()).toEqual([['smart_search_choose', { allow: true }], ['smart_search_choose', { allow: false }]]);
  expect(seen).toEqual(['off']);
});
