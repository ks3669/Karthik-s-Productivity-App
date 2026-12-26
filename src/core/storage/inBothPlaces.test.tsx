// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteItem } from '../../domain/notes/types';
import type { useNotes } from '../../features/notes/hooks/useNotes';
import type { useReminders } from '../../features/reminders/hooks/useReminders';
import { STORAGE_KEYS as K } from './keys';
import { ServerRows } from './pretendServer';

/**
 * One item is in the list and in the Recycle Bin at once. An older version of the app makes this
 * with two open tabs, and two devices or an import still can. The newer words in the list must
 * survive everything somebody does with that item. The pages are the real ones, and every tab or
 * device loads the app's code again. The server and the browser's database are only simulated.
 */
const disk = vi.hoisted(() => {
  const values = new Map<string, unknown>();
  const state = { works: true };
  let last: Promise<unknown> = Promise.resolve();
  const get = async (name: string) => structuredClone(values.get(name));
  const put = async (value: unknown, name: string) => void values.set(name, structuredClone(value));
  // Like the real one, it runs one writing transaction after another, for all tabs.
  const transaction = () => {
    const turn = last;
    let finish!: () => void;
    last = new Promise<void>((resolve) => { finish = resolve; });
    const work: Promise<unknown>[] = [];
    const inTurn = <T,>(job: () => Promise<T>) => {
      const result = turn.then(job);
      work.push(result);
      return result;
    };
    return {
      store: { get: (name: string) => inTurn(() => get(name)), put: (value: unknown, name: string) => inTurn(() => put(value, name)) },
      get done() { return Promise.all(work).then(finish); }
    };
  };
  const open = async () => {
    if (!state.works) throw new Error('no database');
    return { get: (_: string, name: string) => get(name), put: (_: string, value: unknown, name: string) => put(value, name),
      delete: async (_: string, name: string) => void values.delete(name), getAllKeys: async () => [...values.keys()], transaction };
  };
  return { values, state, open };
});
vi.mock('./database', () => ({ STORE_NAME: 'kv', getDb: disk.open }));
vi.mock('../bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const cloud = new ServerRows();
const closers: (() => Promise<void>)[] = [];
/** In small steps, so that a busy computer still delivers every message meanwhile. */
const wait = () => act(async () => {
  for (let step = 0; step < 4; step += 1) await new Promise((resolve) => setTimeout(resolve, 15));
});
const RealChannel = globalThis.BroadcastChannel;

/** Opens the pages. Tabs on one `device` hear each other. */
async function open(uid: string | null, device: string) {
  const channels: BroadcastChannel[] = [];
  vi.stubGlobal('BroadcastChannel', class extends RealChannel {
    constructor(name: string) {
      super(device + name);
      channels.push(this);
    }
  });
  vi.resetModules();
  const [notesPage, remindersPage, store, scope] = await Promise.all([
    import('../../features/notes/hooks/useNotes'), import('../../features/reminders/hooks/useReminders'), import('./localStore'), import('./scope')
  ]);
  scope.setActiveUserScopeId(uid);
  if (uid) await store.syncUserWorkspaceNow(uid, { fullRefresh: true });
  const page = {} as { notes: ReturnType<typeof useNotes>; reminders: ReturnType<typeof useReminders> };
  const Page = () => {
    page.notes = notesPage.useNotes();
    page.reminders = remindersPage.useReminders();
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Page />));
  await wait();
  const close = async () => {
    await act(async () => root.unmount());
    channels.splice(0).forEach((channel) => channel.close());
    scope.setActiveUserScopeId(null);
  };
  closers.push(close);
  return {
    page, store, close,
    async do(job: () => void) {
      act(job);
      await wait();
      if (uid) await act(async () => { await store.flushPendingUserSync(); });
    },
    /** What the app does when somebody comes back to it. */
    download: async () => {
      await act(async () => { await store.syncUserWorkspaceNow(uid!, { forceDispatch: true }); });
      await wait();
    }
  };
}

const note = (id: string, html: string, more: Partial<NoteItem> = {}): NoteItem => ({ id, title: id, html, createdAt: 1, updatedAt: 1, ...more });
const [NEW, OLD] = ['<p>The new words</p>', '<p>Old words</p>'];
const listed = note('n1', NEW, { updatedAt: 50 });
const binned = { ...note('n1', OLD), deletedAt: 60 };
const other = note('n2', '<p>Other</p>');
/** As the app leaves them: without the database both lists are in localStorage, with a mark. */
function saveOnDevice(lists: Record<string, unknown>) {
  for (const [name, list] of Object.entries(lists)) {
    if (disk.state.works) disk.values.set(name, list);
    else localStorage.setItem(name, JSON.stringify(list));
  }
  if (!disk.state.works) localStorage.setItem('karthik_pg_pending_idb_v1', JSON.stringify(Object.fromEntries(Object.keys(lists).map((name) => [name, 5]))));
}
const textsIn = (list: { id: string; html?: string }[]) => list.map(({ id, html }) => [id, html]);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  disk.values.clear();
  disk.state.works = true;
  cloud.clear();
  localStorage.setItem('karthik_playground_seed10_v1', 'done');
});
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each([['with the database', true], ['when the database does not work', false]])('without an account, %s', (_name, works) => {
  beforeEach(() => { disk.state.works = works; });

  it.each<[string, (notes: ReturnType<typeof useNotes>) => void, Partial<NoteItem>]>([
    ['pinned', (notes) => notes.togglePinNote('n1'), { pinned: true }],
    ['renamed', (notes) => notes.updateNote('n1', { title: 'Better title' }), { title: 'Better title' }],
    ['shared', (notes) => notes.linkShare('n1', 'share'), { shareIds: ['share'] }]
  ])('keeps the words of a note that is %s', async (_what, change, changed) => {
    saveOnDevice({ [K.NOTES]: [listed, other], [K.NOTES_TRASH]: [binned] });
    const tab = await open(null, 'mac');
    expect(textsIn(tab.page.notes.notes)).toEqual([['n1', NEW], ['n2', other.html]]);
    await tab.do(() => change(tab.page.notes));
    // Again, as after a reload.
    for (const { page } of [tab, await open(null, 'mac')]) {
      expect(page.notes.notes).toMatchObject([{ id: 'n1', html: NEW, ...changed }, { id: 'n2' }]);
      expect(page.notes.trashedNotes.map(({ html }) => html)).toEqual([OLD]);
    }
  });

  it.each<[string, (notes: ReturnType<typeof useNotes>, id: string) => void, string[]]>([
    ['put back', (notes, id) => { void notes.restoreNoteFromTrash(id); }, [OLD, NEW, other.html]],
    ['deleted for good', (notes, id) => { void notes.deleteNotePermanently(id); }, [NEW, other.html]]
  ])('leaves the note in the list alone when the old version is %s', async (_what, job, texts) => {
    saveOnDevice({ [K.NOTES]: [listed, other], [K.NOTES_TRASH]: [binned] });
    const tab = await open(null, 'mac');
    await tab.do(() => job(tab.page.notes, tab.page.notes.trashedNotes[0].id));
    for (const { page } of [tab, await open(null, 'mac')]) {
      expect(page.notes.notes.map(({ html }) => html)).toEqual(texts);
      expect(page.notes.trashedNotes).toEqual([]);
    }
  });

  it('keeps both versions when the note is thrown away, and each can be put back or deleted by itself', async () => {
    saveOnDevice({ [K.NOTES]: [listed, other], [K.NOTES_TRASH]: [binned] });
    const tab = await open(null, 'mac');
    await tab.do(() => tab.page.notes.moveNoteToTrash('n1'));
    expect(tab.page.notes.trashedNotes.map(({ html }) => html)).toEqual([NEW, OLD]);
    await tab.do(() => { void tab.page.notes.restoreNoteFromTrash('n1'); });
    await tab.do(() => { void tab.page.notes.deleteNotePermanently(tab.page.notes.trashedNotes[0].id); });
    const { page } = await open(null, 'mac');
    expect(textsIn(page.notes.notes)).toEqual([['n1', NEW], ['n2', other.html]]);
    expect(page.notes.trashedNotes).toEqual([]);
  });

  it('keeps the title, the date and the steps of a reminder that is ticked', async () => {
    const reminder = {
      id: 'r1', title: 'Call Mia at the new number', tag: 'General', completed: false, createdAt: 1, updatedAt: 50,
      schedule: { date: '2027-02-01', time: '09:00', repeat: 'none' }, subReminders: [{ id: 's1', title: 'New step', completed: false }]
    };
    const old = { ...reminder, title: 'Call Mia', schedule: null, subReminders: [], updatedAt: 1, deletedAt: 60 };
    saveOnDevice({ [K.REMINDERS]: [reminder], [K.REMINDERS_TRASH]: [old] });
    const tab = await open(null, 'mac');
    await tab.do(() => tab.page.reminders.toggleReminder('r1'));
    const { page } = await open(null, 'mac');
    const { title, schedule, subReminders } = reminder;
    expect(page.reminders.reminders).toMatchObject([{ id: 'r1', completed: true, title, schedule, subReminders }]);
  });
});

describe('with an account', () => {
  const online = (key: string) => (cloud.get(key) ?? []) as NoteItem[];
  const saveOnline = (lists: Record<string, unknown>) => Object.entries(lists).forEach(([key, value]) => cloud.set(key, value));

  beforeEach(() => {
    const accountKey = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
    localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
      access_token: 'synthetic', refresh_token: 'mock', expires_at: Date.now() / 1000 + 3600, user: { id: ANN, email: 'ann@example.invalid' }
    }));
    vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).endsWith('/rpc/account_device_key')) return Response.json(accountKey);
      return cloud.answer(String(url), init);
    });
  });

  it('keeps the newest words of a note that is in both places, when somebody pins it on a second device', async () => {
    saveOnline({ [K.NOTES]: [listed, other], [K.NOTES_TRASH]: [binned] });
    const [phone, laptop] = [await open(ANN, 'phone'), await open(ANN, 'laptop')];
    await phone.do(() => phone.page.notes.updateNote('n2', { title: 'Renamed' }));
    await laptop.do(() => laptop.page.notes.togglePinNote('n1'));
    for (const list of [laptop.page.notes.notes, online(K.NOTES)]) expect(list.find(({ id }) => id === 'n1')).toMatchObject({ html: NEW, pinned: true });
    expect(online(K.NOTES_TRASH).map(({ html }) => html)).toEqual([OLD]);
  });

  it('never puts a note into both places when two devices do not know of each other, and keeps the newest words', async () => {
    saveOnline({ [K.NOTES]: [note('n1', OLD), other], [K.NOTES_TRASH]: [] });
    const [phone, laptop] = [await open(ANN, 'phone'), await open(ANN, 'laptop')];
    const placesOnline = () => [online(K.NOTES), online(K.NOTES_TRASH)].map((list) => list.filter(({ id }) => id === 'n1').map(({ html }) => html));
    // Neither of them has heard of what the other one does.
    await laptop.do(() => laptop.page.notes.updateNote('n1', { html: NEW }));
    await phone.do(() => phone.page.notes.moveNoteToTrash('n1'));
    expect(placesOnline()).toEqual([[], [NEW]]);
    await laptop.do(() => laptop.page.notes.updateNote('n2', { title: 'Renamed' }));
    expect(placesOnline()).toEqual([[], [NEW]]);
    expect(online(K.NOTES).map(({ title }) => title)).toEqual(['Renamed']);
    await laptop.do(() => { void laptop.page.notes.restoreNoteFromTrash('n1'); });
    expect(placesOnline()).toEqual([[NEW], []]);
    expect(laptop.page.notes.notes.map(({ id }) => id).sort()).toEqual(['n1', 'n2']);
  });

  it('keeps them in both tabs when somebody only changes another note', async () => {
    saveOnline({ [K.NOTES]: [listed, other], [K.NOTES_TRASH]: [binned] });
    const [one, two] = [await open(ANN, 'mac'), await open(ANN, 'mac')];
    await one.do(() => one.page.notes.updateNote('n2', { title: 'Renamed' }));
    await two.download();
    expect(textsIn(two.page.notes.notes)).toContainEqual(['n1', NEW]);
    await one.close();
    await two.do(() => two.page.notes.updateNote('n2', { title: 'Renamed again' }));
    expect(textsIn(online(K.NOTES))).toEqual([['n1', NEW], ['n2', other.html]]);
  });

  it('keeps them when work done without the account is brought in, with an old copy in its bin', async () => {
    saveOnline({ [K.NOTES]: [listed, other], [K.NOTES_TRASH]: [] });
    saveOnDevice({ [K.NOTES]: [other], [K.NOTES_TRASH]: [binned] });
    const mac = await open(ANN, 'mac');
    await act(async () => { await mac.store.migrateGuestWorkspaceToUser(ANN, { mergeExisting: true }); });
    await wait();
    await mac.do(() => mac.page.notes.togglePinNote('n1'));
    for (const list of [mac.page.notes.notes, online(K.NOTES)]) expect(list.find(({ id }) => id === 'n1')).toMatchObject({ html: NEW, pinned: true });
  });
});
