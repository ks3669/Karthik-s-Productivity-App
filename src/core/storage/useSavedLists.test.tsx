// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from './keys';
import { localStore } from './localStore';
import { announceList, setActiveUserScopeId } from './scope';
import type { SyncIdItem } from './syncMerge';
import { useSavedLists } from './useSavedLists';

type Note = SyncIdItem & { title: string; html?: string; pinned?: boolean };
const KEY = STORAGE_KEYS.NOTES;
const EXAMPLES: Note[] = [{ id: 'example', title: 'Example', updatedAt: 1 }];
const one: Note = { id: '1', title: 'One', html: '<p>One</p>', updatedAt: 1 };
const two: Note = { id: '2', title: 'Two', html: '<p>Two</p>', updatedAt: 1 };

let page: ReturnType<typeof useSavedLists<Note, Note>>;
let root: ReturnType<typeof createRoot>;
function Page() {
  page = useSavedLists<Note, Note>(KEY, EXAMPLES);
  return null;
}
const titles = () => page.items.map(({ title }) => title);
const edit = (id: string, change: Partial<Note>) => ({ items }: { items: Note[] }) =>
  ({ items: items.map((item) => item.id === id ? { ...item, ...change } : item) });
const read = async () => (await localStore.get<Note[]>(KEY, [])).map(({ title }) => title);
const wait = (ms = 0) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** Loads the storage code a second time, exactly as another open tab has it. */
async function otherTab() {
  vi.resetModules();
  return (await import('./localStore')).localStore;
}

async function open() {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Page />));
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  localStorage.clear();
  setActiveUserScopeId(null);
  await localStore.change(KEY, { items: [] }, { items: [one, two] });
  await open();
});

afterEach(async () => {
  await act(async () => root.unmount());
  setActiveUserScopeId(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows what another tab saved without a reload, and keeps everything else as it is', async () => {
  const other = await otherTab();
  const [first, second] = page.items;
  await other.change(KEY, { items: [one, two] }, { items: [{ id: '3', title: 'From the other tab', updatedAt: 5 }, one, { ...two, pinned: true }] });
  await wait(30);
  expect(titles()).toEqual(['From the other tab', 'One', 'Two']);
  expect(page.items[1]).toBe(first);
  expect(page.items[2]).toEqual({ ...second, pinned: true });
  const { items } = page;
  await act(async () => announceList(KEY));
  await wait();
  expect(page.items).toBe(items);
});

it('shows a change at once, and keeps what another tab saved meanwhile', async () => {
  const other = await otherTab();
  const saving = other.change(KEY, { items: [one, two] }, { items: [one, { ...two, title: 'Two, from there', updatedAt: 5 }] });
  let mine!: Promise<void>;
  act(() => { mine = page.change(edit('1', { title: 'One, from here', updatedAt: 6 })); });
  expect(titles()).toEqual(['One, from here', 'Two']);
  await act(async () => { await Promise.all([saving, mine]); });
  await wait(30);
  expect(titles()).toEqual(['One, from here', 'Two, from there']);
  expect(await read()).toEqual(titles());
});

it.each([['', 0], [', also when the clock is set back an hour meanwhile', 3_600_000]])('leaves a note alone while somebody is typing in it, and catches up after a pause%s', async (_name, back) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  await act(async () => { await page.change(edit('1', { html: '<p>One more w</p>', updatedAt: 10 }), '1'); });
  const typedIn = page.items[0];
  // Another tab changes this note and the other one.
  const renamed = [one, two].map((item) => ({ ...item, title: `${item.title}, renamed`, updatedAt: 11 }));
  await localStore.change(KEY, { items: [one, two] }, { items: renamed });
  await act(async () => { announceList(KEY); await vi.advanceTimersByTimeAsync(100); });
  expect(titles()).toEqual(['One', 'Two, renamed']);
  expect(page.items[0]).toBe(typedIn);
  // The next word is saved on top of the new title, which this page does not show yet.
  await act(async () => { await page.change(edit('1', { html: '<p>One more word</p>', updatedAt: 12 }), '1'); });
  vi.setSystemTime(Date.now() - back);
  await act(async () => { announceList(KEY); await vi.advanceTimersByTimeAsync(1900); });
  expect(titles()).toEqual(['One', 'Two, renamed']);
  await act(async () => { await vi.advanceTimersByTimeAsync(200); });
  expect(page.items[0]).toMatchObject({ title: 'One, renamed', html: '<p>One more word</p>' });
  expect(page.items).toHaveLength(2);
});

it('does not take away a note that another tab deletes while somebody is typing in it', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  await act(async () => { await page.change(edit('1', { html: '<p>One m</p>', updatedAt: 10 }), '1'); });
  await localStore.change(KEY, { items: [one, two], bin: [] }, { items: [two], bin: [{ ...one, deletedAt: 11 }] });
  await act(async () => { announceList(KEY); await vi.advanceTimersByTimeAsync(100); });
  expect(titles()).toEqual(['One', 'Two']);
  expect(page.bin).toEqual([]);
  // The next key comes after the deletion, so it counts and the note is back in the list.
  await act(async () => { await page.change(edit('1', { html: '<p>One mo</p>', updatedAt: 20 }), '1'); await vi.advanceTimersByTimeAsync(2100); });
  expect(page.items[0]).toMatchObject({ title: 'One', html: '<p>One mo</p>' });
  expect(page.bin).toEqual([]);
});

it('leaves the storage alone while the tab is hidden, and is up to date once somebody looks at it', async () => {
  const other = await otherTab();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const read = vi.spyOn(localStore, 'get');
  await other.change(KEY, { items: [one, two] }, { items: [{ ...one, title: 'Written elsewhere', updatedAt: 5 }, two] });
  await act(async () => announceList(KEY));
  await wait(20);
  expect(read).not.toHaveBeenCalled();
  // What is done here meanwhile does not undo what the other tab did.
  await act(async () => { await page.change(edit('2', { pinned: true, updatedAt: 6 })); });
  hidden.mockReturnValue(false);
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await wait();
  expect(page.items).toMatchObject([{ title: 'Written elsewhere' }, { title: 'Two', pinned: true }]);
});

it('reads again when the tab comes to the front, in case it missed something', async () => {
  localStorage.setItem(KEY, JSON.stringify([{ ...one, title: 'Changed while asleep', updatedAt: 5 }, two]));
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await wait();
  expect(titles()).toEqual(['Changed while asleep', 'Two']);
});

it('goes on showing what it shows while the storage can only read something older', async () => {
  await act(async () => {
    await page.change(({ items }) => ({ items: [{ ...items[0], html: '<p>A long text</p>', updatedAt: 10 }], bin: [{ ...items[1], deletedAt: 11 }] }));
  });
  const { items, bin } = page;
  // As if the text was too long for localStorage, and the database, which has everything, failed.
  localStorage.clear();
  localStorage.setItem(KEY, JSON.stringify([one, two]));
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await wait();
  expect(page).toMatchObject({ items, bin });
  // But never in the workspace of somebody else.
  await act(async () => setActiveUserScopeId('somebody'));
  await wait();
  expect(page).toMatchObject({ items: EXAMPLES, bin: [] });
  await act(async () => { await page.change(() => ({ items: [{ id: 'private', title: 'Private', updatedAt: 99 }] })); });
  expect(titles()).toEqual(['Private']);
  await act(async () => setActiveUserScopeId(null));
  await wait();
  expect(titles()).toEqual(['One', 'Two']);
});

it('never puts the lists of one account into another workspace', async () => {
  await act(async () => {
    setActiveUserScopeId('somebody');
    // The page still shows the guest's notes at this moment.
    await page.change(edit('1', { title: 'Guest words' }));
  });
  expect(JSON.stringify(localStorage)).not.toContain('Guest words');
  await act(async () => setActiveUserScopeId(null));
  await wait();
  expect(titles()).toEqual(['One', 'Two']);
});

it('shows examples only until something is saved, and saves them with the first change', async () => {
  await act(async () => root.unmount());
  localStorage.clear();
  await open();
  expect(page).toMatchObject({ items: EXAMPLES, bin: [], loaded: true });
  await act(async () => { await page.change(({ items }) => ({ items: [one, ...items] })); });
  expect(await read()).toEqual(['One', 'Example']);
  await act(async () => { await page.change(() => ({ items: [] })); });
  await wait();
  expect(page.items).toEqual([]);
});

it('opens a damaged list, shows every entry that has something in it, and keeps them all', async () => {
  const damaged = [{ title: 'Without an id', updatedAt: 1 }, null, { id: 7, title: 'With a number', updatedAt: 1 }, one];
  await act(async () => root.unmount());
  localStorage.setItem(KEY, JSON.stringify(damaged));
  localStorage.setItem(STORAGE_KEYS.NOTES_TRASH, JSON.stringify([null]));
  await open();
  expect(titles()).toEqual(['Without an id', 'With a number', 'One']);
  await act(async () => { await page.change(edit('1', { title: 'Renamed', updatedAt: 5 })); });
  expect(await read()).toEqual(['Without an id', 'With a number', 'Renamed']);
});

it('shows a change in every part of the page that has the same list open', async () => {
  let beside: typeof page;
  function Beside() {
    beside = useSavedLists<Note, Note>(KEY, EXAMPLES);
    return null;
  }
  const second = createRoot(document.createElement('div'));
  await act(async () => second.render(<Beside />));
  await act(async () => page.change(edit('1', { title: 'One, changed' })));
  await wait();
  expect(beside!.items.map(({ title }) => title)).toEqual(['One, changed', 'Two']);
  await act(async () => beside.change(({ items }) => ({ items: items.slice(1), bin: [items[0]] })));
  await wait();
  expect([titles(), page.bin.map(({ title }) => title)]).toEqual([['Two'], ['One, changed']]);
  // One that has closed is not told any more, and nothing is lost by that.
  await act(async () => second.unmount());
  await act(async () => page.change(edit('2', { title: 'Two, changed' })));
  await wait();
  expect(await read()).toEqual(['Two, changed']);
});
