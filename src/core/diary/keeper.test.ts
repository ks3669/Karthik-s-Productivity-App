// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { fromBase64, toBase64 } from '../crypto/sealedBox';
import { STORAGE_KEYS } from '../storage/keys';
import { unpackDiary } from './pack';
import type { PackInfo, PackRow } from './server';

/*
 * The whole way of a line: from the press, over this browser, to the database and back. Only the
 * database is made up. It decides like supabase/action-diary.sql, which has its own tests.
 */
vi.mock('../auth/supabaseAuthAdapter', () => ({
  getValidSupabaseAccessToken: async () => 'token', refreshSupabaseSession: async () => 'new-token'
}));

const START = Date.UTC(2027, 0, 5, 20);
const DAY = 86_400_000;
let db: {
  state: string; packs: Map<string, PackRow>; forgottenAt: number; vault: boolean; offline: boolean; missing: boolean;
  clockAhead: number; broken: string | null; calls: string[];
};
const row = ([visit, part]: readonly unknown[]) => `${visit} ${part}`;
const list = () => [...db.packs.values()].sort((a, b) => a[2] - b[2] || a[1] - b[1]);
const lineCount = () => list().reduce((sum, pack) => sum + pack[4], 0);

const database: Record<string, (body: never) => unknown> = {
  state: () => ({ state: db.state, now: Date.now() + db.clockAhead }),
  choose: ({ allow }: { allow: boolean }) => (db.state = allow ? 'on' : 'off'),
  save: ({ packs }: { packs: PackRow[] }) => {
    if (db.state !== 'on') return db.state;
    if (db.vault && packs.some((pack) => !pack[5])) return Response.json({ message: 'vault' }, { status: 400 });
    if (packs.some(([visit]) => visit === db.broken)) return Response.json({ message: 'violates check constraint' }, { status: 400 });
    for (const pack of packs) {
      const old = db.packs.get(row(pack));
      if (pack[2] >= db.forgottenAt && (!old || pack[4] > old[4] || (pack[4] === old[4] && pack[5] && !old[5]))) db.packs.set(row(pack), pack);
    }
    return packs.some((pack) => pack[2] < db.forgottenAt) ? 'forgotten' : db.state;
  },
  list: () => list().map((pack) => pack.slice(0, 6) as unknown as PackInfo),
  read: ({ wanted }: { wanted: unknown[][] }) => list().filter((pack) => wanted.some((one) => row(one) === row(pack))),
  tidy: ({ old, joined }: { old: unknown[][]; joined: PackRow }) => {
    const found = list().filter((pack) => old.some((one) => row(one) === row(pack)));
    const events = found.map((pack) => pack[4]);
    if (!found.length || found.length !== old.length || joined[4] < Math.max(...events)
      || joined[4] > events.reduce((a, b) => a + b, 0) || (db.vault && !joined[5])) return 'changed';
    old.forEach((one) => db.packs.delete(row(one)));
    db.packs.set(row(joined), joined);
    return 'done';
  },
  forget: () => { db.packs.clear(); db.forgottenAt = Date.now() + db.clockAhead; return new Response(null, { status: 204 }); }
};
const network = vi.fn(async (url: string, init: RequestInit) => {
  if (db.offline) throw new TypeError('Failed to fetch');
  const name = url.split('/').at(-1)!;
  if (name === 'account_device_key') return Response.json(toBase64(new Uint8Array(32).fill(7)));
  const call = name.replace('action_diary_', '');
  db.calls.push(call + (init.keepalive ? ' while leaving' : ''));
  if (db.missing) return new Response('{}', { status: 404 });
  const answer = database[call](JSON.parse(String(init.body)) as never);
  return answer instanceof Response ? answer : Response.json(answer);
});

/** Opens the app in a new tab. Tabs share what the browser stores, and nothing else. */
async function openTab(
  uid = 'ann', vault: 'none' | 'closed' = 'none', early: (write: typeof import('./record').record) => unknown = () => {}
) {
  vi.resetModules();
  const scope = await import('../storage/scope');
  const session = await import('../crypto/e2eeSession');
  const { loadAccountKey } = await import('../storage/accountKey');
  const { record, settleDiary } = await import('./record');
  const keeper = await import('./keeper');
  const book = await import('./book');
  const signIn = async (next: string) => {
    scope.setActiveUserScopeId(next);
    const offline = db.offline;
    db.offline = false; // The key is there already when someone goes offline.
    await loadAccountKey(next, 'https://mock.supabase.co', {});
    db.offline = offline;
    if (vault === 'none') session.markUserUnencrypted(next);
  };
  await signIn(uid);
  await early(record);
  keeper.startDiary();
  return { ...scope, ...session, ...keeper, ...book, record, settleDiary, signIn };
}
type Tab = Awaited<ReturnType<typeof openTab>>;
const done = (tab: Tab, ...tasks: string[]) => tasks.forEach((task) => tab.record('task.done', task, { from: 'list' }));
const stored = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((name) => name.startsWith('karthik_pg_diary_v1::'));
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
/** The whole diary: for each visit the items, in order. */
const read = async (tab: Tab, uid = 'ann') =>
  (await tab.readDiary(uid)).parts.map(({ entries }) => entries.map(({ item, action }) => item ?? action));
const look = (state: 'visible' | 'hidden') => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);

let listeners: MockInstance<typeof window.addEventListener>;
beforeEach(() => {
  vi.useFakeTimers({ now: START });
  listeners = vi.spyOn(window, 'addEventListener');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.stubGlobal('fetch', network);
  localStorage.clear();
  db = { state: 'on', packs: new Map(), forgottenAt: -Infinity, vault: false, offline: false, missing: false, clockAhead: 0, broken: null, calls: [] };
});
afterEach(() => {
  listeners.mock.calls.forEach(([type, listener]) => window.removeEventListener(type, listener)); // The tabs close.
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the way of a line', () => {
  it('is in the browser within a second, encrypted, and in the database a minute later', async () => {
    const tab = await openTab();
    done(tab, 't1');
    expect(stored()).toHaveLength(0);
    await wait(1);
    expect(stored()).toHaveLength(1);
    // The visit has a long id. It would be in there if anyone could read it.
    const visit = stored()[0].split('::')[2];
    const text = localStorage.getItem(stored()[0])!;
    expect(text + atob(text)).not.toContain(visit);
    expect(db.calls).toEqual([]);
    await wait(59);
    expect(db.calls).toEqual(['state', 'save']);
    expect(list()[0][0]).toBe(visit);
    expect(await read(tab)).toEqual([['t1']]);
    expect(stored()).toHaveLength(0);
  });

  it('can come before the keeper is there, and still gets the guess of the category', async () => {
    const title = 'Call the dentist';
    const tab = await openTab('ann', 'none', async (write) => {
      const { localStore } = await import('../storage/localStore');
      await localStore.set(STORAGE_KEYS.REMINDERS, [{ id: 't1', title }, { id: 't2', title, category: 'work' }, { id: 't3', title: 'Zebra' }]);
      for (const id of ['t1', 't2', 't3', 't4']) write('seen.alert', id, { category: id === 't2' ? 'work' : 'none', open: 3 });
      write('command.open');
    });
    await tab.openDiary('ann');
    const { entries } = (await tab.readDiary('ann')).parts[0];
    expect(entries.map(({ item, details }) => [item, details])).toEqual([
      ['t1', { category: 'none', open: 3, guess: 'health', sure: 80 }], ['t2', { category: 'work', open: 3 }],
      ['t3', { category: 'none', open: 3 }], ['t4', { category: 'none', open: 3 }], [undefined, undefined]
    ]);
  });

  it('comes again with the lines after it, and the database keeps the fullest pack', async () => {
    const tab = await openTab();
    done(tab, 't1');
    await wait(61);
    done(tab, 't2', 't3');
    await wait(30);
    done(tab, 't4');
    await wait(31);
    expect(db.calls).toEqual(['state', 'save', 'save']);
    expect(db.packs.size).toBe(1);
    expect(await read(tab)).toEqual([['t1', 't2', 't3', 't4']]);
    // Nobody does anything, so nothing is sent.
    await wait(3600);
    expect(db.calls.filter((call) => call === 'save')).toHaveLength(2);
  });

  it('keeps its place whatever the clock does, and the database corrects a wrong clock', async () => {
    db.clockAhead = 3 * DAY;
    const tab = await openTab();
    done(tab, 't1');
    vi.setSystemTime(START - 60_000);
    done(tab, 't2');
    vi.setSystemTime(START + 5000);
    done(tab, 't3');
    await tab.openDiary('ann');
    expect(await read(tab)).toEqual([['t1', 't2', 't3']]);
    expect(list()[0].slice(2, 5)).toEqual([START + 3 * DAY, START + 3 * DAY + 5000, 3]);
    expect(JSON.parse(await tab.exportDiary('ann')).visits[0].lines[0].time).toMatch(/^2027-01-0[89]T/);
    // Without that, a diary that starts anew would look older than its own deletion.
    await tab.forgetDiary('ann');
    await wait(1);
    done(tab, 't4');
    await wait(61);
    expect(await read(tab)).toEqual([['t4']]);
  });

  it('is cut into parts in a long visit, and stays one story', async () => {
    const tab = await openTab();
    const tasks = Array.from({ length: 1203 }, (_, i) => `t${i}`);
    done(tab, ...tasks);
    await wait(61);
    expect(list().map((pack) => [pack[1], pack[4]])).toEqual([[0, 500], [1, 500], [2, 203]]);
    expect(await read(tab)).toEqual([tasks]);
    expect(stored()).toHaveLength(0);
  });
});

describe('without a connection', () => {
  it('waits in this browser, also when the app is closed, and nothing is lost or doubled', async () => {
    const first = await openTab();
    await first.openDiary('ann');
    db.offline = true;
    done(first, 't1', 't2');
    await wait(3600);
    expect(stored()).toHaveLength(1);

    const second = await openTab();
    await second.openDiary('ann');
    done(second, 't3');
    await wait(1);
    expect(stored()).toHaveLength(2);
    expect(lineCount()).toBe(0);
    db.offline = false;
    window.dispatchEvent(new Event('online'));
    await wait(1);
    expect(await read(second)).toEqual([['t1', 't2'], ['t3']]);
    expect(lineCount()).toBe(3);
    expect(stored()).toHaveLength(0);
  });

  it('tries again, but less and less often', async () => {
    const tab = await openTab();
    await tab.openDiary('ann');
    db.offline = true;
    const before = network.mock.calls.length;
    done(tab, 't1');
    await wait(3600);
    const tries = network.mock.calls.length - before;
    expect(tries).toBeGreaterThan(4);
    expect(tries).toBeLessThan(10);
    db.offline = false;
    await wait(15 * 60);
    expect(await read(tab)).toEqual([['t1']]);
  });

  it('does not take the room that notes need', async () => {
    const tab = await openTab();
    db.offline = true;
    localStorage.setItem('karthik_pg_diary_v1::ann::old::0', 'x'.repeat(1_000_001));
    done(tab, 't1');
    await wait(5);
    expect(stored()).toHaveLength(1);
  });
});

describe('two tabs, two devices', () => {
  it('each write their own visit, and either one sends what the other left', async () => {
    const one = await openTab();
    const two = await openTab();
    done(one, 'a1');
    await wait(0.5);
    done(two, 'b1');
    await wait(2);
    await two.openDiary('ann');
    done(one, 'a2');
    await wait(120);
    expect(await read(two)).toEqual([['a1', 'a2'], ['b1']]);
    expect(lineCount()).toBe(3);
    expect(stored()).toHaveLength(0);
  });

  it('never mix two accounts', async () => {
    const tab = await openTab();
    done(tab, 'a1');
    await wait(1);
    await tab.signIn('bob');
    done(tab, 'b1');
    await tab.openDiary('bob');
    expect(await read(tab, 'bob')).toEqual([['b1']]);
    // What Ann did is still here, and only her key opens it.
    expect(stored()).toEqual([expect.stringContaining('::ann::')]);
    await tab.signIn('ann');
    await tab.openDiary('ann');
    expect(await read(tab)).toEqual([['a1'], ['b1']]);
  });
});

describe('when the app is left', () => {
  it('sends the last lines at once, in a request that outlives the page', async () => {
    const tab = await openTab();
    await tab.openDiary('ann');
    done(tab, 't1');
    look('hidden');
    done(tab, 't2', 't3');
    await wait(0);
    expect(db.calls).toEqual(['state', 'list', 'save while leaving']);
    expect(await read(tab)).toEqual([['t1', 't2', 't3']]);

    look('visible');
    done(tab, 't4');
    window.dispatchEvent(new Event('pagehide'));
    expect(stored()).toHaveLength(1); // Before anything else, because this may be the last moment.
    await wait(0);
    expect(await read(tab)).toEqual([['t1', 't2', 't3', 't4']]);
  });

  it('saves everything before someone signs out', async () => {
    const tab = await openTab();
    done(tab, 't1');
    await tab.settleDiary();
    expect(await read(tab)).toEqual([['t1']]);
    expect(stored()).toHaveLength(0);
  });
});

describe('the choice of the person', () => {
  it('stops at once with a no, and throws away what was not sent', async () => {
    const tab = await openTab();
    await tab.openDiary('ann');
    const heard = vi.fn();
    tab.subscribeDiary(heard);
    expect(tab.diaryStateNow()).toBe('on');
    done(tab, 't1');
    await wait(1);
    await tab.chooseDiary('ann', false);
    expect(tab.diaryStateNow()).toBe('off');
    expect(heard).toHaveBeenCalledOnce();
    expect(stored()).toHaveLength(0);
    done(tab, 't2');
    await wait(3600);
    expect(lineCount()).toBe(0);

    // The next visit remembers it, before the database has answered.
    db.offline = true;
    const next = await openTab();
    done(next, 't3');
    await wait(5);
    expect(stored()).toHaveLength(0);
    db.offline = false;
    await next.chooseDiary('ann', true);
    done(next, 't4');
    await wait(61);
    expect(await read(next)).toEqual([['t4']]);
  });

  it('hears about a no from another device with the next lines', async () => {
    const tab = await openTab();
    await tab.openDiary('ann');
    done(tab, 't1');
    db.state = 'off';
    await wait(61);
    expect(tab.diaryStateNow()).toBe('off');
    expect([lineCount(), stored().length]).toEqual([0, 0]);
  });

  it('says so when the choice could not be saved', async () => {
    const tab = await openTab();
    await tab.openDiary('ann');
    db.offline = true;
    await expect(tab.chooseDiary('ann', false)).rejects.toThrow();
    expect(tab.diaryStateNow()).toBe('on');
  });

  it('deletes everything, here and there, and older lines never come back', async () => {
    const tab = await openTab();
    const other = await openTab();
    done(other, 'old1');
    done(tab, 't1');
    await tab.openDiary('ann');
    done(tab, 't2');
    done(other, 'old2');
    await wait(5);
    await tab.forgetDiary('ann');
    expect([lineCount(), stored().length]).toEqual([0, 0]);
    await wait(5);
    done(tab, 'new1');
    done(other, 'old3');
    await wait(61);
    expect(await read(tab)).toEqual([['new1']]);
    await wait(5);
    done(other, 'new2');
    await wait(61);
    expect(await read(tab)).toEqual([['new1'], ['new2']]);
  });

  it.each(['none', 'closed', 'full', 'something new'])('writes nothing when the database says "%s"', async (answer) => {
    db.state = answer;
    const tab = await openTab();
    done(tab, 't1');
    await tab.openDiary('ann');
    expect(tab.diaryStateNow()).toBe(answer === 'something new' ? 'none' : answer);
    done(tab, 't2');
    await wait(3600);
    // A full diary can still be made smaller.
    expect(db.calls).toEqual(answer === 'full' ? ['state', 'list'] : ['state']);
    expect(stored()).toHaveLength(0);
  });

  it('changes nothing in the app while the database has no diary yet', async () => {
    db.missing = true;
    const tab = await openTab();
    done(tab, 't1');
    await tab.openDiary('ann');
    expect(tab.diaryStateNow()).toBe('none');
    await wait(3600);
    window.dispatchEvent(new Event('pagehide'));
    expect(db.calls).toEqual(['state']);
    expect(stored()).toHaveLength(0);
  });
});

it('does not let one damaged pack hold up the others', async () => {
  const tab = await openTab();
  db.offline = true;
  done(tab, 't1');
  await wait(1);
  db.broken = stored()[0].split('::')[2];
  localStorage.setItem('karthik_pg_diary_v1::ann::rubbish::0', 'rubbish');
  db.offline = false;
  const next = await openTab();
  done(next, 't2');
  await next.openDiary('ann');
  expect(await read(next)).toEqual([['t2']]);
  expect(stored()).toHaveLength(0);
});

describe('with a vault', () => {
  async function unlock(tab: Tab) {
    const { createVaultKeyring } = await import('../crypto/e2eeVault');
    const { keyring, dek } = await createVaultKeyring('correct horse battery');
    await tab.storeUnlockedDek('ann', keyring, dek);
    return { keyring, dek };
  }

  it('sends only what the database cannot read', async () => {
    db.vault = true;
    const tab = await openTab('ann', 'closed');
    await unlock(tab);
    done(tab, 't1');
    await tab.openDiary('ann');
    const [pack] = list();
    expect(pack[5]).toBe(true);
    const { box } = JSON.parse(atob(pack[6]));
    expect(() => unpackDiary(fromBase64(box))).toThrow();
    expect(await read(tab)).toEqual([['t1']]);
  });

  it('waits while it is locked, and says how much could not be opened', async () => {
    const tab = await openTab('ann', 'closed');
    const { keyring, dek } = await unlock(tab);
    done(tab, 't1');
    await tab.openDiary('ann');
    done(tab, 't2');
    const locked = tab.lockVaultForUser('ann');
    await wait(1);
    await locked;
    expect(stored()).toHaveLength(1);
    db.calls = [];
    await wait(3600);
    expect(db.calls).toEqual([]);
    expect(await tab.readDiary('ann')).toEqual({ parts: [], closed: 1 });
    await tab.storeUnlockedDek('ann', keyring, dek);
    await tab.openDiary('ann');
    expect(await read(tab)).toEqual([['t1', 't2']]);
  });

  it('encrypts what waited from before the vault, and later also what was saved before it', async () => {
    const tab = await openTab();
    done(tab, 't1');
    await tab.openDiary('ann');
    db.offline = true;
    done(tab, 't2');
    await wait(5);
    db.offline = false;
    db.vault = true; // Turned on from another device. This one does not know yet, and the database says no.
    await wait(600);
    expect(list().map((pack) => [pack[4], pack[5]])).toEqual([[1, false]]);
    expect(stored()).toHaveLength(1);

    const next = await openTab('ann', 'closed');
    await unlock(next);
    await next.openDiary('ann');
    expect(list().map((pack) => [pack[4], pack[5]])).toEqual([[2, true]]);
    expect(await read(next)).toEqual([['t1', 't2']]);
  });

  it('encrypts everything at once when it is turned on here', async () => {
    const earlier = await openTab();
    done(earlier, 'a1');
    await earlier.send('ann');
    await wait(60);
    const tab = await openTab();
    done(tab, 'b1');
    await tab.openDiary('ann');
    expect(list().map((pack) => pack[5])).toEqual([false, false]);
    db.vault = true;
    await unlock(tab);
    await tab.openDiary('ann'); // useDiary.ts does this as soon as the vault is there.
    expect(list().map((pack) => [pack[4], pack[5]])).toEqual([[2, true]]);
    done(tab, 'b2');
    await wait(61);
    expect(list().every((pack) => pack[5])).toBe(true);
    expect(await read(tab)).toEqual([['a1'], ['b1', 'b2']]);
    // Nothing is left to do.
    db.calls = [];
    await tab.openDiary('ann');
    expect(db.calls).toEqual(['list']);
  });

  it('encrypts a diary that was turned off, too', async () => {
    const tab = await openTab();
    done(tab, 'a1');
    await tab.openDiary('ann');
    await tab.chooseDiary('ann', false);
    db.vault = true;
    await unlock(tab);
    await tab.openDiary('ann');
    expect(list().map((pack) => [pack[4], pack[5]])).toEqual([[1, true]]);
  });
});

describe('a diary that grew', () => {
  /** Some visits on each of these days, counted from the start. */
  async function visits(days: number[], perDay = 3) {
    for (const day of days) {
      for (let i = 0; i < perDay; i++) {
        vi.setSystemTime(START + day * DAY + i * 60_000);
        const tab = await openTab();
        done(tab, `d${day}v${i}a1`, `d${day}v${i}a2`);
        await tab.send('ann');
      }
    }
  }

  it('gets smaller, month by month, without losing a line or the order', async () => {
    await visits([0, 1, 2, 27, 28]); // January 5 to 7, then February 1 and 2.
    const tab = await openTab();
    const before = await read(tab);
    expect([db.packs.size, before.length]).toEqual([15, 15]);
    await tab.tidyDiary('ann');
    // January is one pack now. The visits of February are too young, because they could still go on.
    expect(list().map((pack) => pack[4])).toEqual([18, 2, 2, 2, 2, 2, 2]);
    expect(await read(tab)).toEqual(before);
    vi.setSystemTime(START + 60 * DAY);
    await tab.tidyDiary('ann');
    expect(list().map((pack) => pack[4])).toEqual([18, 12]);
    expect(await read(tab)).toEqual(before);
    db.calls = [];
    await tab.tidyDiary('ann');
    expect(db.calls).toEqual(['list']);
  });

  it('leaves the running month alone until it is worth it', async () => {
    await visits([0, 1]);
    vi.setSystemTime(START + 10 * DAY);
    const tab = await openTab();
    await tab.tidyDiary('ann');
    expect(db.packs.size).toBe(6);
    await visits([11, 12]);
    vi.setSystemTime(START + 20 * DAY);
    await tab.tidyDiary('ann');
    expect(list().map((pack) => pack[4])).toEqual([24]);
  });

  it('keeps what it cannot read, and joins the rest', async () => {
    await visits([0]);
    const [first] = list();
    db.packs.set(row(first), [...first.slice(0, 6), btoa('rubbish')] as unknown as PackRow);
    vi.setSystemTime(START + 60 * DAY);
    const tab = await openTab();
    await tab.tidyDiary('ann');
    expect(list().map((pack) => pack[4]).sort()).toEqual([2, 4]);
    expect(db.packs.has(row(first))).toBe(true);
    expect((await tab.readDiary('ann')).closed).toBe(2);
  });

  it('can be taken home as a file that explains itself', async () => {
    const tab = await openTab();
    tab.record('app.open', null, { screen: 'home', open: 3 });
    tab.record('task.plan', 't1', { change: 'later', due_was: '2027-01-05', due: '2027-01-08', moves: 4 });
    await tab.openDiary('ann');
    const file = JSON.parse(await tab.exportDiary('ann'));
    expect(Object.keys(file.actions)).toEqual(['app.open', 'task.plan']);
    expect(file.actions['task.plan']).toMatch(/looks like avoiding/);
    expect(file.visits).toHaveLength(1);
    expect(file.visits[0].lines).toEqual([
      { time: expect.any(String), action: 'app.open', screen: 'home', open: 3 },
      { time: expect.any(String), action: 'task.plan', item: 't1', change: 'later', due_was: '2027-01-05', due: '2027-01-08', moves: 4 }
    ]);
    // The person's own clock, and how far it was from UTC.
    const { time } = file.visits[0].lines[0];
    expect(time).toMatch(/^2027-01-0[56]T\d\d:\d\d:00\.000[+-]\d\d:\d\d$/);
    expect(new Date(time).getTime()).toBe(START);
  });
});
