// @vitest-environment jsdom
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BIN_OF, STORAGE_KEYS as K, type ListKey } from './keys';

/**
 * The database of this browser. All tabs share it, and like the real one it runs one writing
 * transaction after another.
 */
const disk = vi.hoisted(() => {
  const values = new Map<string, unknown>();
  const state = { works: true, answers: true };
  let last: Promise<unknown> = Promise.resolve();
  const soon = () => new Promise((resolve) => setTimeout(resolve));
  const get = async (name: string) => soon().then(() => structuredClone(values.get(name)));
  const put = async (value: unknown, name: string) => soon().then(() => void values.set(name, structuredClone(value)));
  const remove = async (name: string) => soon().then(() => void values.delete(name));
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
    if (!state.answers) await new Promise(() => {});
    if (!state.works) throw new Error('no database');
    return { get: (_: string, name: string) => get(name), put: (_: string, value: unknown, name: string) => put(value, name),
      delete: (_: string, name: string) => remove(name), transaction };
  };
  return { values, state, open };
});
vi.mock('./database', () => ({ STORE_NAME: 'kv', getDb: () => disk.open() }));

interface Item { id: string; title: string; html?: string; completed?: boolean; pinned?: boolean; updatedAt?: number; deletedAt?: number }
interface Lists { items: Item[]; bin: Item[] }
const item = (id: string, more: Partial<Item> = {}): Item => ({ id, title: id, updatedAt: 1, ...more });
const ids = (list: Item[]) => list.map(({ id }) => id);
const add = (id: string) => ({ items }: Lists) => ({ items: [item(id, { updatedAt: 10 }), ...items] });
const edit = (id: string, change: Partial<Item>) => ({ items }: Lists) =>
  ({ items: items.map((one) => one.id === id ? { ...one, ...change } : one) });
const discard = (id: string, deletedAt = 20) => ({ items, bin }: Lists) =>
  ({ items: items.filter((one) => one.id !== id), bin: [{ ...items.find((one) => one.id === id)!, deletedAt }, ...bin] });
const putBack = (id: string, updatedAt = 30) => ({ items, bin }: Lists) =>
  ({ items: [{ ...bin.find((one) => one.id === id)!, deletedAt: undefined, updatedAt }, ...items], bin: bin.filter((one) => one.id !== id) });
const deleteForGood = (id: string) => ({ bin }: Lists) => ({ bin: bin.filter((one) => one.id !== id) });

const channels: BroadcastChannel[] = [];
const closeTabs = () => channels.splice(0).forEach((channel) => channel.close());
const MARKS = 'karthik_pg_pending_idb_v1';
const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page in a new tab. It goes on showing what it read, until it reads again. */
async function openPage(key: ListKey = K.REMINDERS) {
  vi.resetModules();
  const { localStore } = await import('./localStore');
  const page = {
    localStore,
    shown: { items: [], bin: [] } as Lists,
    async read(): Promise<Lists> {
      const { shown } = page;
      const [items, bin] = await Promise.all([localStore.get<Item[]>(key, [], shown), localStore.get<Item[]>(BIN_OF[key], [], shown)]);
      return page.shown = { items, bin };
    },
    change(update: (now: Lists) => Partial<Lists>): Promise<void> {
      const before = page.shown;
      page.shown = { ...before, ...update(before) };
      return localStore.change(key, before, page.shown);
    }
  };
  await page.read();
  return page;
}
const saved = async (key?: ListKey) => (await openPage(key)).shown;

/** Closes a tab right after a change. The database never gets it. */
async function closeDuring(change: Promise<void>) {
  disk.state.answers = false;
  let saved = false;
  void change.then(() => { saved = true; });
  await wait();
  disk.state.answers = true;
  expect(saved).toBe(false);
}

/** No room in localStorage for a longer value than the one that is there. */
function fillUp(full: string) {
  const save = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, name, value) {
    if (name === full && value.length > (this.getItem(name) ?? '').length) throw new DOMException('full', 'QuotaExceededError');
    save.call(this, name, value);
  });
}

it('can fill up the storage that the app uses, on every version of Node', () => {
  expect(Object.getPrototypeOf(localStorage)).toBe(Storage.prototype);
  expect(Object.getPrototypeOf(sessionStorage)).toBe(Storage.prototype);
});

/** How often an open page is told to read a list again. */
function countNews(key: ListKey = K.REMINDERS) {
  const heard = vi.fn();
  const listen = (event: Event) => { if ((event as CustomEvent).detail?.external) heard(); };
  window.addEventListener(key === K.NOTES ? 'playground:notes-updated' : 'playground:reminders-updated', listen);
  return heard;
}

beforeEach(() => {
  localStorage.clear();
  disk.values.clear();
  Object.assign(disk.state, { works: true, answers: true });
  const Channel = globalThis.BroadcastChannel;
  vi.stubGlobal('BroadcastChannel', class extends Channel {
    constructor(name: string) {
      super(name);
      channels.push(this);
    }
  });
});

afterEach(() => {
  closeTabs();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([['with the database', true], ['when the database does not work', false]])('%s', (_name, works) => {
  beforeEach(async () => {
    disk.state.works = works;
    for (const key of [K.REMINDERS, K.NOTES] as const) {
      await (await openPage(key)).change(() => ({ items: [item('one'), item('two'), item('three')] }));
    }
    closeTabs();
  });

  it.each([K.REMINDERS, K.NOTES] as const)('keeps what one tab added when an older tab changes something else (%s)', async (key) => {
    const [a, b] = [await openPage(key), await openPage(key)];
    await b.change(add('new'));
    await a.change(edit('two', { completed: true, updatedAt: 11 }));
    const { items } = await saved(key);
    expect(ids(items)).toEqual(['new', 'one', 'two', 'three']);
    expect(items[2]).toMatchObject({ completed: true });
  });

  it('keeps changes made in three tabs at the same moment', async () => {
    const [a, b, c] = [await openPage(), await openPage(), await openPage()];
    await Promise.all([a.change(add('new')), b.change(edit('one', { completed: true })), c.change(discard('two'))]);
    const { items, bin } = await saved();
    expect(ids(items)).toEqual(['new', 'one', 'three']);
    expect(items[1]).toMatchObject({ completed: true });
    expect(ids(bin)).toEqual(['two']);
  });

  it.each([K.REMINDERS, K.NOTES] as const)('keeps the Recycle Bin right when older tabs use it too (%s)', async (key) => {
    const [a, b, c] = [await openPage(key), await openPage(key), await openPage(key)];
    await a.change(discard('one'));
    await b.change(discard('two'));
    expect(ids((await saved(key)).items)).toEqual(['three']);
    expect(ids((await saved(key)).bin).sort()).toEqual(['one', 'two']);
    // Deleted for good stays deleted, whatever an older tab does next.
    await a.read();
    await b.read();
    await a.change(deleteForGood('one'));
    await b.change(putBack('two'));
    await c.change(edit('three', { title: 'Renamed' }));
    const { items, bin } = await saved(key);
    expect(items.map(({ title }) => title)).toEqual(['two', 'Renamed']);
    expect(bin).toEqual([]);
  });

  it('does not undo what the other tab has saved since this one found its copy', async () => {
    const [a, b] = [await openPage(), await openPage()];
    const changes = [
      b.change(edit('three', { title: 'Renamed', updatedAt: 11 })),
      a.change(edit('one', { title: 'O', updatedAt: 12 })),
      b.change(edit('three', { title: 'Renamed again', updatedAt: 13 })),
      // This tab finds the copy of the other one now, and saves only after the pin is in the database.
      a.change(edit('one', { title: 'On', updatedAt: 14 })),
      b.change(edit('two', { pinned: true }))
    ];
    await Promise.all(changes);
    const { items } = await saved();
    expect(items.find(({ id }) => id === 'two')).toMatchObject({ pinned: true });
    expect(items.find(({ id }) => id === 'one')).toMatchObject({ title: 'On' });
    expect(items.find(({ id }) => id === 'three')).toMatchObject({ title: 'Renamed again' });
  });

  it('keeps both texts of one note, the later one in the note', async () => {
    const [a, b] = [await openPage(K.NOTES), await openPage(K.NOTES)];
    await a.change(edit('one', { html: 'Later words', updatedAt: 12 }));
    await b.change(edit('one', { html: 'Earlier words', updatedAt: 11 }));
    const { items } = await saved(K.NOTES);
    expect(items.map(({ title, html }) => [title, html])).toEqual([
      ['one', 'Later words'], ['one (other version)', 'Earlier words'], ['two', undefined], ['three', undefined]
    ]);
  });

  it('has a short word twice when it was written in two tabs', async () => {
    await (await openPage(K.NOTES)).change(edit('one', { html: '<p>Tent</p>', updatedAt: 10 }));
    closeTabs();
    const [a, b] = [await openPage(K.NOTES), await openPage(K.NOTES)];
    await a.change(edit('one', { html: '<p>Tent and the lamp</p>', updatedAt: 11 }));
    await b.change(edit('one', { html: '<p>Tent the</p>', updatedAt: 12 }));
    expect((await saved(K.NOTES)).items[0].html).toBe('<p>Tent the and the lamp</p>');
    // The same when a change comes while the page is reading.
    const read = b.localStore.get<Item[]>(K.NOTES, []);
    const change = b.change(edit('one', { html: '<p>Tent the lamp</p>', updatedAt: 13 }));
    expect((await read)[0].html).toBe('<p>Tent the lamp and the lamp</p>');
    await change;
    expect((await saved(K.NOTES)).items[0].html).toBe('<p>Tent the lamp and the lamp</p>');
  });

  it('keeps a change when its tab is closed before the database has it', async () => {
    const [a, b] = [await openPage(), await openPage()];
    await closeDuring(a.change(add('typed last')));
    await b.change(edit('one', { completed: true }));
    const { items } = await saved();
    expect(ids(items)).toEqual(['typed last', 'one', 'two', 'three']);
    expect(items[1]).toMatchObject({ completed: true });
  });

  it('tells the other tab once, and only what it does not show yet', async () => {
    const [a, b] = [await openPage(), await openPage()];
    void b;
    const heard = countNews();
    await a.change(add('new'));
    await wait();
    expect(heard).toHaveBeenCalledTimes(1);
    // The older tab saves, and has to read as well. The first tab hears of that.
    await b.change(edit('one', { completed: true }));
    await wait();
    expect(heard).toHaveBeenCalledTimes(3);
    await a.change((now) => now);
    await wait();
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it('does not bring back lists that were cleared', async () => {
    const [a, b] = [await openPage(), await openPage()];
    await a.change(discard('one'));
    const heard = countNews();
    for (const key of [K.REMINDERS_TRASH, K.REMINDERS]) await b.localStore.remove(key);
    expect(await saved()).toEqual({ items: [], bin: [] });
    await wait();
    expect(heard).toHaveBeenCalled();
    // The older tab showed them until now.
    expect(await a.read()).toEqual({ items: [], bin: [] });
    await a.change(add('new'));
    expect(await saved()).toEqual({ items: [item('new', { updatedAt: 10 })], bin: [] });
  });

  it.each(['goes on', 'is closed at once'])('does not bring back what was deleted for good while a tab slept, when that tab %s', async (then) => {
    const [slept, other] = [await openPage(), await openPage()];
    await other.change(edit('one', { title: 'Newest', updatedAt: 15 }));
    await other.change(discard('one'));
    await other.change(deleteForGood('one'));
    const change = slept.change(edit('two', { title: 'Renamed', updatedAt: 30 }));
    await (then === 'goes on' ? change : closeDuring(change));
    const { items, bin } = await saved();
    expect(items.map(({ title }) => title)).toEqual(['Renamed', 'three']);
    expect(bin).toEqual([]);
  });

  it('keeps an item that is in the list and in the bin at once as two versions', async () => {
    const [inList, inBin] = [item('n', { html: 'New words', updatedAt: 50 }), item('n', { html: 'Old words', deletedAt: 60 })];
    for (const [key, list] of [[K.NOTES, [inList, item('m')]], [K.NOTES_TRASH, [inBin]]] as const) {
      disk.values.set(key, list);
      if (!works || key === K.NOTES) localStorage.setItem(key, JSON.stringify(list));
    }
    const [a, b] = [await openPage(K.NOTES), await openPage(K.NOTES)];
    await a.change(edit('n', { pinned: true }));
    await b.change(edit('n', { title: 'Renamed', updatedAt: 70 }));
    const { items, bin } = await saved(K.NOTES);
    expect(items).toMatchObject([{ id: 'n', title: 'Renamed', html: 'New words', pinned: true }, { id: 'm' }]);
    expect(bin).toEqual([{ ...inBin, id: 'n-60' }]);
  });

  it('keeps every note of a damaged list', async () => {
    const lists = {
      [K.NOTES]: [{ title: 'No id', updatedAt: 1 }, { id: 7, title: 'A number', updatedAt: 1 }, null, item('fine')],
      [K.NOTES_TRASH]: [null, item('deleted', { deletedAt: 5 })]
    };
    for (const [key, list] of Object.entries(lists)) {
      disk.values.set(key, list);
      localStorage.setItem(key, JSON.stringify(list));
    }
    const page = await openPage(K.NOTES);
    await page.change(add('new'));
    await page.change(discard('fine'));
    const { items, bin } = await saved(K.NOTES);
    expect(items.map(({ title }) => title)).toEqual(['new', 'No id', 'A number']);
    expect(ids(bin)).toEqual(['fine', 'deleted']);
  });
});

it('tells the other tabs about the very first save', async () => {
  const [a, b] = [await openPage(), await openPage()];
  void b;
  const heard = countNews();
  await a.change(add('first'));
  await wait();
  expect(heard).toHaveBeenCalledTimes(1);
});

it('saves the same plain lists as before, and leaves nothing else behind', async () => {
  disk.values.set(K.NOTES, [item('from the older version')]);
  localStorage.setItem(K.NOTES, JSON.stringify([item('from the older version')]));
  const page = await openPage(K.NOTES);
  const write = vi.spyOn(Storage.prototype, 'setItem');
  await page.change(add('new'));
  await page.change(discard('from the older version'));
  expect(disk.values.get(K.NOTES)).toEqual([item('new', { updatedAt: 10 })]);
  expect(disk.values.get(K.NOTES_TRASH)).toEqual([item('from the older version', { deletedAt: 20 })]);
  expect(JSON.parse(localStorage.getItem(K.NOTES)!)).toEqual(disk.values.get(K.NOTES));
  // Bins can be large, so they are only in the database.
  expect(Object.keys(localStorage)).toEqual([K.NOTES]);
  expect(write.mock.calls.map(([name]) => name)).not.toContain(K.NOTES_TRASH);
});

it('takes over the save of a tab that still runs the version before this one', async () => {
  const page = await openPage();
  await page.change(() => ({ items: [item('one'), item('two'), item('deleted')] }));
  await page.change(discard('deleted'));
  // That version writes its whole list to localStorage first, with a mark, and was closed then.
  const older = [item('three', { updatedAt: 5 }), item('one'), item('two'), item('deleted')];
  localStorage.setItem(K.REMINDERS, JSON.stringify(older));
  localStorage.setItem(MARKS, JSON.stringify({ [K.REMINDERS]: 7 }));
  const isRight = async () => {
    const { items, bin } = await saved();
    expect([ids(items), ids(bin)]).toEqual([['three', 'one', 'two'], ['deleted']]);
  };
  await isRight();
  await page.change(edit('one', { completed: true }));
  await isRight();
  expect(localStorage.getItem(MARKS)).toBeNull();
});

it('goes on from a list that only localStorage has', async () => {
  const page = await openPage();
  // From a time without a database, or the browser threw that away.
  localStorage.setItem(K.REMINDERS, JSON.stringify([item('one')]));
  expect(ids((await saved()).items)).toEqual(['one']);
  // This page has not seen it yet.
  await page.change(add('new'));
  expect(ids(disk.values.get(K.REMINDERS) as Item[])).toEqual(['new', 'one']);
});

it('keeps a list empty that somebody emptied while the database failed', async () => {
  disk.state.works = false;
  const page = await openPage();
  await page.change(add('one'));
  await page.change(discard('one'));
  disk.state.works = true;
  // Without any list, the page would show the examples everybody starts with.
  const { localStore } = await openPage();
  expect(await localStore.get(K.REMINDERS, 'examples')).toEqual([]);
  await page.change(deleteForGood('one'));
  expect(disk.values.get(K.REMINDERS)).toEqual([]);
});

it('reads back a new value that only fits into the database, although a closed tab left an older copy', async () => {
  localStorage.setItem(K.POMODORO_HISTORY, JSON.stringify({ monday: 1 }));
  localStorage.setItem(MARKS, JSON.stringify({ [K.POMODORO_HISTORY]: 7 }));
  await openPage();
  const { localStore } = await import('./localStore');
  expect(await localStore.get(K.POMODORO_HISTORY, {})).toEqual({ monday: 1 });
  fillUp(K.POMODORO_HISTORY);
  await localStore.set(K.POMODORO_HISTORY, { monday: 1, tuesday: 2 });
  expect(await localStore.get(K.POMODORO_HISTORY, {})).toEqual({ monday: 1, tuesday: 2 });
});

it('moves everything into the database once that works again', async () => {
  disk.state.works = false;
  const page = await openPage();
  await page.change(() => ({ items: [item('one'), item('two')] }));
  await page.change(discard('one'));
  expect(disk.values.size).toBe(0);
  disk.state.works = true;
  expect(ids((await saved()).bin)).toEqual(['one']);
  await page.change(add('new'));
  expect(ids(disk.values.get(K.REMINDERS) as Item[])).toEqual(['new', 'two']);
  expect(ids(disk.values.get(K.REMINDERS_TRASH) as Item[])).toEqual(['one']);
  expect(Object.keys(localStorage)).toEqual([K.REMINDERS]);
});

// The database can have only one of the two lists: nothing was ever deleted, or "Clear Data" took the notes.
it.each([
  { moved: 'deleted', had: K.NOTES, saved: [item('one'), item('two')], move: discard('one'), items: ['two'], bin: ['one'] },
  { moved: 'put back', had: K.NOTES_TRASH, saved: [item('one', { deletedAt: 5 })], move: putBack('one'), items: ['one'], bin: [] }
])('has an item only once that was $moved while the database failed', async ({ had, saved: before, move, items, bin }) => {
  disk.values.set(had, before);
  const [a, b] = [await openPage(K.NOTES), await openPage(K.NOTES)];
  disk.state.works = false;
  await a.change(move);
  disk.state.works = true;
  const names = (lists: Lists) => [ids(lists.items), ids(lists.bin)];
  for (const page of [a, b]) expect(names(await page.read())).toEqual([items, bin]);
  await b.change(add('new'));
  expect(names(await saved(K.NOTES))).toEqual([['new', ...items], bin]);
  // One tab goes on alone, and moves something else at the same time.
  await a.read();
  await a.change(discard('new'));
  expect(names(await saved(K.NOTES))).toEqual([items, ['new', ...bin]]);
});

it('has every item only once when a tab deletes two while the database fails and one after that', async () => {
  disk.values.set(K.NOTES, [item('one'), item('two'), item('three')]);
  const page = await openPage(K.NOTES);
  disk.state.works = false;
  await page.change(discard('one'));
  await page.change(discard('two', 21));
  disk.state.works = true;
  await page.change(discard('three', 22));
  const { items, bin } = await saved(K.NOTES);
  expect([ids(items), ids(bin)]).toEqual([[], ['three', 'two', 'one']]);
});

it.each([
  { list: 'is saved', marks: {} },
  { list: 'has a change that the database does not have yet', marks: { [K.NOTES]: 7 } }
])('keeps both versions of a note that the version before this one left in the list and in the bin, when the list $list', async ({ marks }) => {
  const list = [item('one', { html: 'New words', updatedAt: 30 })];
  disk.values.set(K.NOTES, list);
  localStorage.setItem(K.NOTES, JSON.stringify(list));
  localStorage.setItem(MARKS, JSON.stringify(marks));
  // That version had no database for a moment. It wrote the bin to localStorage, without a mark.
  localStorage.setItem(K.NOTES_TRASH, JSON.stringify([item('one', { html: 'Old words', deletedAt: 20 })]));
  const page = await openPage(K.NOTES);
  expect(page.shown).toMatchObject({ items: [{ html: 'New words' }], bin: [{ html: 'Old words' }] });
  await page.change(add('new'));
  const { items, bin } = await saved(K.NOTES);
  expect(items).toMatchObject([{ id: 'new' }, { id: 'one', html: 'New words' }]);
  expect(bin).toMatchObject([{ id: 'one-20', html: 'Old words' }]);
});

it('keeps what other tabs saved when an older tab goes on without the database', async () => {
  const [a, b] = [await openPage(), await openPage()];
  await a.change(() => ({ items: [item('one'), item('two')] }));
  await b.read();
  await a.change(edit('one', { title: 'Renamed', updatedAt: 11 }));
  await a.change(discard('two', 12));
  disk.state.works = false;
  // This tab was in the background. It still has the old name, and the deleted one.
  await b.change(edit('one', { completed: true, updatedAt: 13 }));
  await b.change(edit('two', { title: 'Still needed', updatedAt: 14 }));
  const isRight = ({ items, bin }: Lists) => {
    expect(items).toMatchObject([{ title: 'Renamed', completed: true }, { title: 'Still needed' }]);
    expect(bin).toEqual([]);
  };
  isRight(await a.read());
  disk.state.works = true;
  isRight(await saved());
});

it('reports a save that failed everywhere, and saves that work with the next change', async () => {
  const page = await openPage();
  await page.change(() => ({ items: [item('one')] }));
  disk.state.works = false;
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
  await expect(page.change(add('while full'))).rejects.toThrow('Device storage is full.');
  full.mockRestore();
  disk.state.works = true;
  await page.change(edit('one', { completed: true }));
  const { items } = await saved();
  expect(ids(items)).toEqual(['while full', 'one']);
  expect(items[1]).toMatchObject({ completed: true });
});

// Without a database, that version kept both lists in localStorage, and left no marks.
describe.each(['works again', 'works again, but the tab is closed at once', 'still fails'])('lists from the version before this one, when the database %s', (when) => {
  const names = (lists: Lists) => [ids(lists.items), ids(lists.bin)];
  it.each([
    { what: 'put back', move: putBack('three'), after: [['three', 'one', 'two'], []] },
    { what: 'deleted', move: discard('one'), after: [['two'], ['one', 'three']] },
    { what: 'deleted for good', move: deleteForGood('three'), after: [['one', 'two'], []] }
  ])('have an item that was $what in the right place, and nowhere else', async ({ move, after }) => {
    localStorage.setItem(K.NOTES, JSON.stringify([item('one'), item('two')]));
    localStorage.setItem(K.NOTES_TRASH, JSON.stringify([item('three', { deletedAt: 5 })]));
    disk.state.works = when !== 'still fails';
    const change = (await openPage(K.NOTES)).change(move);
    await (when.endsWith('at once') ? closeDuring(change) : change);
    expect(names(await saved(K.NOTES))).toEqual(after);
    disk.state.works = true;
    await (await openPage(K.NOTES)).change(add('new'));
    expect(names(await saved(K.NOTES))).toEqual([['new', ...after[0]], after[1]]);
  });
});

it('follows what other tabs delete and put back while the database fails', async () => {
  const [a, b] = [await openPage(), await openPage()];
  await a.change(() => ({ items: [item('newest', { updatedAt: 10 }), item('one')], bin: [item('two', { deletedAt: 2 })] }));
  await b.read();
  await a.change(({ items }) => ({ items: [...items, item('two', { updatedAt: 11 })], bin: [] }));
  disk.state.works = false;
  const seen = async () => {
    const { items, bin } = await b.read();
    return [ids(items), ids(bin)];
  };
  // The bin of the last change is only in the database.
  expect(await seen()).toEqual([['newest', 'one', 'two'], []]);
  await a.change(discard('two'));
  expect(await seen()).toEqual([['newest', 'one'], ['two']]);
  await a.change(discard('newest', 21));
  await a.change(deleteForGood('newest'));
  expect(await seen()).toEqual([['one'], ['two']]);
});

describe.each([
  ['', 1], [' (another note has a time in the future)', Date.now() + 1e10]
])('a list that was too large for localStorage%s', (_name, otherTime) => {
  const other = item('other', { updatedAt: otherTime });
  const words = `<p>${'Everything I wrote this week. '.repeat(9)}</p>`;
  /** The database has the words, and the copy in localStorage is still the one from before. */
  async function writeALot() {
    const page = await openPage(K.NOTES);
    await page.change(() => ({ items: [item('one', { html: '<p>Old</p>' }), item('two'), other], bin: [item('three', { deletedAt: 2 })] }));
    const full = fillUp(K.NOTES);
    await page.change(edit('one', { html: words, updatedAt: 11 }));
    await page.change(discard('two', 12));
    await page.change(deleteForGood('two'));
    full.mockRestore();
    expect(localStorage.getItem(K.NOTES)).toContain('Old');
    return page;
  }
  const textAndTitle = ({ items }: Lists) => items.map(({ html, title }) => [html, title]);
  const rest = [undefined, 'other'];

  it('keeps the words when a small change fits again and its tab is closed at once', async () => {
    const page = await writeALot();
    await closeDuring(page.change(edit('one', { title: 'New name', updatedAt: 13 })));
    const next = await saved(K.NOTES);
    expect(textAndTitle(next)).toEqual([[words, 'New name'], rest]);
    expect(ids(next.bin)).toEqual(['three']);
  });

  it('keeps the words when the database fails for a while', async () => {
    const page = await writeALot();
    disk.state.works = false;
    // An open page goes on showing what it shows, also when it looks again.
    const { shown } = page;
    expect(await page.read()).toEqual(shown);
    await page.change(edit('one', { title: 'New name', updatedAt: 13 }));
    expect(textAndTitle(await page.read())).toEqual([[words, 'New name'], rest]);
    disk.state.works = true;
    const next = await saved(K.NOTES);
    expect(textAndTitle(next)).toEqual([[words, 'New name'], rest]);
    expect(ids(next.bin)).toEqual(['three']);
  });

  it('can still change the Recycle Bin when the list does not fit and the database fails', async () => {
    const page = await writeALot();
    disk.state.works = false;
    fillUp(K.NOTES);
    await page.change(deleteForGood('three'));
    expect(textAndTitle(await page.read())).toEqual([[words, 'one'], rest]);
    // The old copy has nothing new, so nobody may take it for the newest one.
    expect(Object.keys(JSON.parse(localStorage.getItem(MARKS)!))).toEqual([K.NOTES_TRASH]);
  });

  it('shows what another tab could save meanwhile, and nothing older', async () => {
    const page = await writeALot();
    const other = await openPage(K.NOTES);
    disk.state.works = false;
    await other.change(add('from the other tab'));
    expect(textAndTitle(await page.read())).toEqual([[undefined, 'from the other tab'], [words, 'one'], rest]);
    await page.change(edit('one', { pinned: true }));
    disk.state.works = true;
    expect(textAndTitle(await saved(K.NOTES))).toEqual([[undefined, 'from the other tab'], [words, 'one'], rest]);
  });
});

/** The tab that is doing something, for the tests that close one in the middle of it. */
const at = new AsyncLocalStorage<string>();

/** The browser says which tabs are open. Each one holds a lock for as long as it is there. */
describe('while the tab that something comes from is still open', () => {
  const held: { name: string }[] = [];
  beforeEach(() => {
    held.length = 0;
    vi.stubGlobal('navigator', { locks: { request: async (name: string) => { held.push({ name }); }, query: async () => ({ held: [...held] }) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  const body = (page: { shown: Lists }) => page.shown.items.find(({ id }) => id === 'one')!.html!;
  const inDatabase = () => (disk.values.get(K.NOTES) as Item[]).map(({ id, html, pinned }) => ({ id, html, pinned: pinned ?? false }));
  const start = async () => {
    await (await openPage(K.NOTES)).change(() => ({ items: ['one', 'two', 'three'].map((id) => item(id, { html: '<p>Frost.</p>', updatedAt: 10 })) }));
    held.length = 0;
    return [await openPage(K.NOTES), await openPage(K.NOTES)] as const;
  };

  it('has every letter once when two tabs type in one note at the same time', async () => {
    const wrong: string[] = [];
    for (let run = 0; run < 15; run += 1) {
      disk.values.clear();
      localStorage.clear();
      const pages = await start();
      let time = 100;
      const type = async (page: typeof pages[number], words: string, pause: (letter: number) => number) => {
        for (const [i, letter] of [...words].entries()) {
          void page.change(edit('one', { html: body(page).replace('</p>', `${letter}</p>`), updatedAt: time += 1 }));
          await wait(pause(i));
        }
      };
      // Faster than anybody types. Other pauses each time, and the same ones whenever this runs.
      await Promise.all([type(pages[0], ' Ask Anna.', (i) => 8 + (i * 7 + run) % 4), type(pages[1], ' Buy soil.', (i) => 8 + (i * 5 + run * 3) % 4)]);
      await wait();
      const { html = '' } = inDatabase()[0]!;
      if (!['<p>Frost. Ask Anna. Buy soil.</p>', '<p>Frost. Buy soil. Ask Anna.</p>'].includes(html)) wrong.push(html);
    }
    expect(wrong).toEqual([]);
  });

  it('does not lose a letter that the other tab has not seen yet', async () => {
    const [a, b] = await start();
    const type = (page: typeof a, words: string, updatedAt: number) =>
      page.change(edit('one', { html: body(page).replace('</p>', `${words}</p>`), updatedAt }));
    await type(a, ' Ask Ann', 20);
    // A browser can tell a tab a moment late what another one has put into localStorage. So it goes on from this.
    const seen = localStorage.getItem(K.NOTES)!;
    await type(a, 'a', 21);
    localStorage.setItem(K.NOTES, seen);
    await Promise.all([type(b, ' Buy soil.', 22), type(a, '.', 23)]);
    expect(['<p>Frost. Ask Anna. Buy soil.</p>', '<p>Frost. Buy soil. Ask Anna.</p>']).toContain(inDatabase()[0]!.html);
    expect(localStorage.getItem(MARKS)).toBeNull();
  });

  it('keeps the work of a tab that is closed before it could save, although another one saves right then', async () => {
    const [a, b] = await start();
    disk.state.answers = false;
    void b.change(edit('two', { pinned: true, updatedAt: 20 }));
    await wait();
    disk.state.answers = true;
    const news = vi.fn();
    window.addEventListener('playground:notes-updated', news, { once: true });
    await a.change(edit('one', { html: '<p>Frost. Ask Anna.</p>', updatedAt: 21 }));
    expect(inDatabase().find(({ id }) => id === 'two')).toMatchObject({ pinned: false });
    // The page hears that there is more to show, or somebody would take it for lost.
    expect(news).toHaveBeenCalledOnce();
    expect((await a.read()).items.find(({ id }) => id === 'two')).toMatchObject({ pinned: true });
    // It is closed now. What it left counts from here on, and the next change brings it into the database.
    held.pop();
    const c = await openPage(K.NOTES);
    expect(c.shown.items.find(({ id }) => id === 'two')).toMatchObject({ pinned: true });
    await c.change(edit('three', { title: 'Renamed', updatedAt: 30 }));
    expect(inDatabase()).toEqual([
      { id: 'one', html: '<p>Frost. Ask Anna.</p>', pinned: false }, { id: 'two', html: '<p>Frost.</p>', pinned: true }, { id: 'three', html: '<p>Frost.</p>', pinned: false }
    ]);
    expect(localStorage.getItem(MARKS)).toBeNull();
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 8, 12])('keeps what a tab could never save while another one goes on, a key every %i ms', async (pause) => {
    const [a, b] = await start();
    disk.state.answers = false;
    void b.change(edit('two', { html: '<p>Frost. Call Ben.</p>', updatedAt: 20 }));
    await wait(1);
    disk.state.answers = true;
    const saves: Promise<void>[] = [];
    for (const [i, words] of [' Ask', ' Ask Anna', ' Ask Anna.'].entries()) {
      saves.push(a.change(edit('one', { html: `<p>Frost.${words}</p>`, updatedAt: 21 + i })));
      await wait(pause);
    }
    await Promise.all(saves);
    held.pop();
    await a.change(edit('three', { title: 'Renamed', updatedAt: 30 }));
    expect(inDatabase().map(({ html }) => html)).toEqual(['<p>Frost. Ask Anna.</p>', '<p>Frost. Call Ben.</p>', '<p>Frost.</p>']);
    expect(localStorage.getItem(MARKS)).toBeNull();
  });

  /**
   * People type words into one note in two or three tabs, and tabs are closed right after a key. From then on
   * nothing of that tab gets any further. Every story can be told again by its number: `FIRST_RUN` and `RUNS`.
   * In about one of a hundred a word is there twice: nobody can say any more what the closed tab began with,
   * so both texts stay. A word that is missing is never right.
   */
  describe.each([2, 3])('stories with %i tabs that are closed right after a key', (count) => {
    const RUNS = Array.from({ length: Number(process.env.RUNS) || 10 }, (_, i) => (Number(process.env.FIRST_RUN) || 1) + i);
    it.each(RUNS)('has every word, story %i', async (seed) => {
      let state = seed * 7919 + count;
      const chance = () => (state = (state * 48271) % 2147483647) / 2147483647;
      await start();
      const gone = new Set<string>();
      const real = disk.open;
      disk.open = async () => {
        const who = at.getStore() ?? '';
        const stop = async () => { if (gone.has(who)) await new Promise(() => {}); };
        await stop();
        const db = await real();
        return { ...db, transaction: () => {
          const tx = db.transaction();
          const [{ get, put }, over] = [tx.store, () => { if (gone.has(who)) void tx.done; }];
          return {
            store: {
              get: async (name: string) => { const value = await get(name); over(); await stop(); return value; },
              put: async (value: unknown, name: string) => { if (gone.has(who)) { over(); await stop(); } await put(value, name); over(); await stop(); }
            },
            get done() { return tx.done.then(stop); }
          };
        } } as unknown as Awaited<ReturnType<typeof real>>;
      };
      try {
        const written: string[] = [];
        let time = 100;
        // Loading the app's code takes long, so that is done before anybody types.
        const pages: { who: string; page: Awaited<ReturnType<typeof openPage>>; lock: { name: string } }[] = [];
        for (let i = 0; i < count * 3; i += 1) {
          const [who, locks] = [`tab ${i}`, held.length];
          const page = await at.run(who, () => openPage(K.NOTES));
          pages.push({ who, page, lock: held[locks]! });
        }
        const type = async (tab: number) => {
          for (let visit = 0; visit < 3; visit += 1) {
            const { who, page, lock } = pages[tab * 3 + visit]!;
            await at.run(who, () => page.read());
            for (let i = 0; i < 4; i += 1) {
              const word = `w${tab}${visit}${i}`;
              written.push(word);
              void at.run(who, () => page.change(edit('one', { html: body(page).replace('</p>', ` ${word}</p>`), updatedAt: time += 1 })));
              if (i < 3) await wait(chance() * 9);
            }
            gone.add(who);
            held.splice(held.indexOf(lock), 1);
            await wait(chance() * 9);
          }
        };
        await Promise.all(Array.from({ length: count }, (_, tab) => type(tab)));
        await wait();
        const last = await at.run('last', () => openPage(K.NOTES));
        await at.run('last', () => last.change(edit('two', { title: 'Renamed', updatedAt: 999 })));
        const texts = inDatabase().map(({ html }) => html).join(' ');
        expect(written.filter((word) => !texts.includes(word))).toEqual([]);
      } finally {
        disk.open = real;
      }
    });
  });
});
