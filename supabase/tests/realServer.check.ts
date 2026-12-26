// @vitest-environment jsdom
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS as K } from '../../src/core/storage/keys';
import { ServerRows } from '../../src/core/storage/pretendServer';

/**
 * Two devices of one person, with the app's own saving code, on the real server program. All other
 * tests use a pretend server, so the last test here looks whether that one answers like the real one.
 * Started by run-real-server.sh.
 */
const { REAL_SERVER = '', JWT_SECRET = '', ANN = '', BEN = '' } = process.env;
const APP_SERVER = 'https://mock.supabase.co';
interface Note { id: string; title: string; html: string; updatedAt: number }
type Row = { key: string; value: unknown; updated_at: string };

const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
/** The same kind of session that Supabase gives to somebody who signs in. */
function sessionOf(uid: string): string {
  const words = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${words}.${createHmac('sha256', JWT_SECRET).update(words).digest('base64url')}`;
}
const realFetch = globalThis.fetch;
const RealChannel = globalThis.BroadcastChannel;
const network = { losesAnswers: false };
const signOut: (() => void)[] = [];
let answers: number[] = [];

/** One request, written like those of the app. */
const ask = (query: string, init: { method?: string; prefer?: string; body?: unknown; uid?: string } = {}) =>
  realFetch(`${REAL_SERVER}/playground_kv?${query}`, {
    method: init.method,
    headers: {
      'Content-Type': 'application/json',
      ...(init.prefer && { Prefer: init.prefer }),
      ...(init.uid !== '' && { Authorization: `Bearer ${sessionOf(init.uid ?? ANN)}` })
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body)
  });
const rowsOf = async (uid = ANN) => (await (await ask(`user_id=eq.${uid}&select=key,value,updated_at`, { uid })).json()) as Row[];
const notesThere = async () => ((await rowsOf()).find(({ key }) => key === K.NOTES)?.value ?? []) as Note[];

const note = (id: string, updatedAt: number, html = `<p>${id}</p>`): Note => ({ id, title: id, html, updatedAt });

/** A browser of its own: it loads the app's storage code again, and hears of the other one only through the server. */
async function open(name: string) {
  vi.stubGlobal('BroadcastChannel', class extends RealChannel {
    constructor(channel: string) { super(name + channel); }
  });
  vi.resetModules();
  const [store, scope] = await Promise.all([import('../../src/core/storage/localStore'), import('../../src/core/storage/scope')]);
  scope.setActiveUserScopeId(ANN);
  signOut.push(() => scope.setActiveUserScopeId(null));
  await store.syncUserWorkspaceNow(ANN, { fullRefresh: true });
  const notes = () => store.localStore.get<Note[]>(K.NOTES, []);
  return {
    notes,
    async change(update: (shown: Note[]) => Note[]) {
      const items = await notes();
      await store.localStore.change(K.NOTES, { items, bin: [] }, { items: update(items), bin: [] });
    },
    send: () => store.flushPendingUserSync(),
    look: () => store.syncUserWorkspaceNow(ANN)
  };
}
const add = (id: string, updatedAt: number) => (items: Note[]) => [note(id, updatedAt), ...items];
const write = (id: string, html: string, updatedAt: number) => (items: Note[]) =>
  items.map((item) => (item.id === id ? { ...item, html, updatedAt } : item));

beforeEach(async () => {
  expect(REAL_SERVER, 'Start this with run-real-server.sh').toMatch(/^http:\/\/127\.0\.0\.1:/);
  for (const uid of [ANN, BEN]) expect((await ask(`user_id=eq.${uid}`, { method: 'DELETE', uid })).status).toBeLessThan(300);
  localStorage.clear();
  network.losesAnswers = false;
  answers = [];
  localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
    access_token: sessionOf(ANN), refresh_token: 'made-up', expires_at: Date.now() / 1000 + 3600, user: { id: ANN, email: 'test@example.invalid' }
  }));
  const held: { name: string }[] = [];
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: {
    request: async (name: string) => { held.push({ name }); }, query: async () => ({ held })
  } }));
  vi.stubEnv('VITE_SUPABASE_URL', APP_SERVER);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
  const deviceKey = Buffer.alloc(32, 7).toString('base64');
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).endsWith('/rpc/account_device_key')) return Response.json(deviceKey);
    const path = String(url).replace(`${APP_SERVER}/rest/v1`, '');
    expect(path, 'The app asks only for its own rows here').toMatch(/^\/playground_kv\?/);
    const answer = await realFetch(REAL_SERVER + path, init);
    answers.push(answer.status);
    if (network.losesAnswers && init?.method) throw new TypeError('no answer');
    return answer;
  });
});
afterEach(() => {
  // Not one request of the app was a mistake for the real server.
  expect(answers.filter((status) => status >= 400)).toEqual([]);
  signOut.splice(0).forEach((leave) => leave());
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('keeps everything that two devices add, one after the other and in the same moment', async () => {
  const [phone, computer] = [await open('phone'), await open('computer')];
  for (let i = 0; i < 12; i += 1) {
    const [device, name] = i % 2 ? [computer, 'computer'] : [phone, 'phone'];
    await device.change(add(`${name} ${i}`, 100 + i));
    expect(await device.send()).toBe(true);
  }
  for (let i = 12; i < 24; i += 1) {
    await Promise.all([phone.change(add(`phone ${i}`, 100 + i)), computer.change(add(`computer ${i}`, 100 + i))]);
    expect(await Promise.all([phone.send(), computer.send()])).toEqual([true, true]);
  }
  for (const device of [phone, computer, phone]) await device.look();
  expect(new Set((await notesThere()).map(({ id }) => id)).size).toBe(36);
  expect(await phone.notes()).toEqual(await notesThere());
  expect(await computer.notes()).toEqual(await notesThere());
});

it('has the words of both when both wrote in one note', async () => {
  await ask('on_conflict=user_id,key', { method: 'POST', body: { user_id: ANN, key: K.NOTES, value: [note('list', 1, '<p>Bread</p><p>Milk</p>')] } });
  const [phone, computer] = [await open('phone'), await open('computer')];
  await phone.change(write('list', '<p>Bread and cheese</p><p>Milk</p>', 200));
  await computer.change(write('list', '<p>Bread</p><p>Milk, 2 l</p>', 300));
  expect(await Promise.all([phone.send(), computer.send()])).toEqual([true, true]);
  for (const device of [phone, computer, phone]) await device.look();
  expect((await notesThere()).map(({ html }) => html)).toEqual(['<p>Bread and cheese</p><p>Milk, 2 l</p>']);
  expect(await phone.notes()).toEqual(await computer.notes());
});

it('has everything when the server saves but its answers get lost', async () => {
  const [phone, computer] = [await open('phone'), await open('computer')];
  for (let i = 0; i < 8; i += 1) {
    await phone.change(add(`phone ${i}`, 100 + i));
    network.losesAnswers = i % 2 === 0;
    expect(await phone.send()).toBe(!network.losesAnswers);
    network.losesAnswers = false;
    await computer.change(add(`computer ${i}`, 100 + i));
    expect(await computer.send()).toBe(true);
  }
  await phone.send();
  for (const device of [phone, computer, phone]) await device.look();
  expect((await notesThere()).map(({ id }) => id).sort()).toEqual([...await phone.notes()].map(({ id }) => id).sort());
  expect(await notesThere()).toHaveLength(16);
});

it('takes only one of two saves over the same version, and every version is later than the one before', async () => {
  const save = (version: string, value: unknown) => ask(
    `user_id=eq.${ANN}&key=eq.${K.NOTES}&updated_at=eq.${encodeURIComponent(version)}&select=key,updated_at`,
    { method: 'PATCH', prefer: 'return=representation', body: { value, updated_at: new Date().toISOString() } }
  ).then((answer) => answer.json() as Promise<Row[]>);
  await ask('on_conflict=user_id,key', { method: 'POST', body: { user_id: ANN, key: K.NOTES, value: [] } });
  let [{ updated_at: version }] = await rowsOf() as [Row];
  for (let i = 0; i < 150; i += 1) {
    const saved = (await Promise.all([save(version, [`a${i}`]), save(version, [`b${i}`])])).flat();
    expect(saved).toHaveLength(1);
    // The app compares versions as text.
    expect(saved[0]!.updated_at > version, `${saved[0]!.updated_at} after ${version}`).toBe(true);
    version = saved[0]!.updated_at;
  }
});

it('gives nothing to somebody else, and takes nothing from them', async () => {
  await ask('on_conflict=user_id,key', { method: 'POST', body: { user_id: ANN, key: K.NOTES, value: ['Only for Ann'] } });
  const [mine] = await rowsOf() as [Row];
  const over = `user_id=eq.${ANN}&key=eq.${K.NOTES}`;
  for (const uid of [BEN, '']) {
    const read = await ask(`${over}&select=key,value`, { uid });
    if (uid) expect(await read.json()).toEqual([]); else expect(read.status).toBe(401);
    for (const query of [over, `${over}&updated_at=eq.${encodeURIComponent(mine.updated_at)}`]) {
      const change = await ask(`${query}&select=key`, { method: 'PATCH', prefer: 'return=representation', body: { value: ['Taken'] }, uid });
      if (uid) expect(await change.json()).toEqual([]); else expect(change.status).toBe(401);
      await ask(query, { method: 'DELETE', uid });
    }
    for (const prefer of ['resolution=ignore-duplicates', 'resolution=merge-duplicates']) {
      const added = await ask('on_conflict=user_id,key', { method: 'POST', prefer, body: { user_id: ANN, key: K.REMINDERS, value: ['From somebody else'] }, uid });
      expect(added.status).toBe(uid ? 403 : 401);
    }
  }
  expect(await rowsOf()).toEqual([mine]);
});

it('answers like the pretend server that all other tests use', async () => {
  const pretend = new ServerRows();
  const names = new Map<string, string>();
  const same = async (what: string, query: (version: (key: string) => string) => string, init: { method?: string; prefer?: string; body?: unknown } = {}) => {
    const known = await rowsOf();
    const real = await ask(query((key) => encodeURIComponent(known.find((row) => row.key === key)?.updated_at ?? 'gone')), init);
    const other = pretend.answer(`${APP_SERVER}/rest/v1/playground_kv?${query((key) => encodeURIComponent(pretend.versionOf(key) ?? 'gone'))}`,
      { method: init.method, headers: { Prefer: init.prefer ?? '' }, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    // Times differ, so they get names: the first one that comes up is "1".
    const plain = async (answer: Response, who: string) => {
      const text = await answer.text();
      const rows = answer.ok && text ? (JSON.parse(text) as Row[]).sort((a, b) => (a.key < b.key ? -1 : 1)) : [];
      return { ok: answer.ok, rows: rows.map((row) => {
        const name = `${who} ${row.updated_at}`;
        if (!names.has(name)) names.set(name, String([...names.keys()].filter((one) => one.startsWith(who)).length + 1));
        return { ...row, updated_at: names.get(name) };
      }) };
    };
    expect(await plain(real, 'real'), what).toEqual(await plain(other, 'pretend'));
  };
  const add = (key: string, value: unknown) => ({ user_id: ANN, key, value, updated_at: new Date().toISOString() });
  const back = 'return=representation';
  const all = `user_id=eq.${ANN}&key=in.(${K.NOTES},${K.REMINDERS})&select=key,value,updated_at`;
  await same('nothing there yet', () => all);
  await same('a new row', () => 'on_conflict=user_id,key&select=key,updated_at', { method: 'POST', prefer: `resolution=ignore-duplicates,${back}`, body: add(K.NOTES, ['a']) });
  await same('a row that is there already', () => 'on_conflict=user_id,key&select=key,updated_at', { method: 'POST', prefer: `resolution=ignore-duplicates,${back}`, body: add(K.NOTES, ['b']) });
  await same('all rows', () => all);
  await same('a save over the version that is there', (version) => `user_id=eq.${ANN}&key=eq.${K.NOTES}&updated_at=eq.${version(K.NOTES)}&select=key,updated_at`,
    { method: 'PATCH', prefer: back, body: { value: ['c'] } });
  await same('a save over another version', () => `user_id=eq.${ANN}&key=eq.${K.NOTES}&updated_at=eq.2020-01-01T00:00:00.123456%2B00:00&select=key,updated_at`,
    { method: 'PATCH', prefer: back, body: { value: ['lost'] } });
  await same('a save of a row that is not there', () => `user_id=eq.${ANN}&key=eq.${K.REMINDERS}&select=key,updated_at`, { method: 'PATCH', prefer: back, body: { value: ['lost'] } });
  await same('the way the version before saves', () => 'on_conflict=user_id,key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [add(K.NOTES, ['d']), add(K.REMINDERS, ['e'])] });
  await same('without the rows that are known', (version) => `user_id=eq.${ANN}&updated_at=not.in.("${version(K.NOTES)}")&key=in.(${K.NOTES},${K.REMINDERS})&select=key,value,updated_at`);
  await same('without any row', (version) => `user_id=eq.${ANN}&updated_at=not.in.("${version(K.NOTES)}","${version(K.REMINDERS)}")&key=in.(${K.NOTES},${K.REMINDERS})&select=key,value,updated_at`);
  await same('only newer rows', (version) => `user_id=eq.${ANN}&updated_at=gt.${version(K.NOTES)}&key=in.(${K.NOTES},${K.REMINDERS})&select=key,value,updated_at`);
  await same('letters that the database does not take', () => `user_id=eq.${ANN}&key=eq.${K.NOTES}&select=key,updated_at`, { method: 'PATCH', prefer: back, body: { value: ['\0'] } });
  await same('all rows in the end', () => all);
});
