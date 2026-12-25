// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { getLocalStorageJson, setActiveUserScopeId } from '../../../core/storage/scope';
import { localStore } from '../../../core/storage/localStore';
import type { NoteItem } from '../../../domain/notes/types';
import { useNotes } from './useNotes';

vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));

const note = (id: string, title: string, updatedAt: number): NoteItem => ({ id, title, html: `<p>${title}</p>`, createdAt: 1, updatedAt });
const stored = () => getLocalStorageJson<NoteItem[]>(STORAGE_KEYS.NOTES, []).map(({ title }) => title).sort();
let page: ReturnType<typeof useNotes>;
let root: ReturnType<typeof createRoot>;
function Page() {
  page = useNotes();
  return null;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  localStorage.setItem('karthik_playground_seed10_v1', 'done');
  setActiveUserScopeId('synthetic');
  await localStore.set(STORAGE_KEYS.NOTES, [note('1', 'One', 1), note('2', 'Two', 1)]);
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Page />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 320)); });

it('saves each change at once, so a crash right after typing cannot lose it', () => {
  act(() => page.updateNote('1', { title: 'Typing' }));
  expect(stored()).toEqual(['Two', 'Typing']);
});

it('shows a change that arrives from another tab and keeps it on the next edit', async () => {
  await localStore.set(STORAGE_KEYS.NOTES, [note('1', 'One', 1), note('2', 'From elsewhere', 5)]);
  await act(async () => { window.dispatchEvent(new Event('playground:storage-scope-changed')); });
  act(() => page.updateNote('1', { title: 'Typing' }));
  expect(stored()).toEqual(['From elsewhere', 'Typing']);
});

it('keeps what is typed while the page is still reading', async () => {
  const get = localStore.get.bind(localStore);
  let answer!: () => void;
  const late = new Promise<void>((resolve) => { answer = resolve; });
  const slow = vi.spyOn(localStore, 'get').mockImplementation(async (key, fallback) => {
    const value = await get(key, fallback);
    await late;
    return value;
  });
  await act(async () => { window.dispatchEvent(new Event('playground:storage-scope-changed')); });
  act(() => page.updateNote('1', { title: 'Typed meanwhile' }));
  await act(async () => answer());
  slow.mockRestore();
  await settle();
  expect(page.notes.map(({ title }) => title)).toEqual(['Typed meanwhile', 'Two']);
  // The next letter is saved together with the title, so the page must not have gone back.
  act(() => page.updateNote('1', { html: '<p>And on</p>' }));
  expect(stored()).toEqual(['Two', 'Typed meanwhile']);
});

it('stays in a note that is still empty when another tab saves something', async () => {
  let draft = '';
  act(() => { draft = page.createBlankNote(); });
  await localStore.change(STORAGE_KEYS.NOTES, { items: [] }, { items: [note('3', 'From elsewhere', 5)] });
  await act(async () => { window.dispatchEvent(new CustomEvent('playground:notes-updated', { detail: { external: true } })); });
  await settle();
  expect(page.notes.map(({ title }) => title)).toContain('From elsewhere');
  expect(page.activeNote?.id).toBe(draft);
  act(() => page.updateNote(draft, { title: 'First words' }));
  expect(page.activeNote).toMatchObject({ id: draft, title: 'First words' });
  expect(stored()).toEqual(['First words', 'From elsewhere', 'One', 'Two']);
});

it('never saves an account\'s last words into the guest workspace', async () => {
  act(() => page.updateNote('1', { title: 'Private words' }));
  await act(async () => { setActiveUserScopeId(null); });
  await settle();
  expect(localStorage.getItem(STORAGE_KEYS.NOTES) ?? '').not.toContain('Private words');
});

it('keeps the open note open, whatever arrives from elsewhere', async () => {
  expect(page.activeNote).toBeUndefined();
  act(() => page.setActiveNoteId('1'));
  const arrives = async (notes: NoteItem[]) => {
    await localStore.set(STORAGE_KEYS.NOTES, notes);
    await act(async () => { window.dispatchEvent(new Event('playground:storage-scope-changed')); });
  };
  await arrives([note('3', 'Three', 9), note('2', 'Two', 1), note('1', 'One, changed elsewhere', 5)]);
  expect(page.activeNote?.title).toBe('One, changed elsewhere');
  // Deleted on another device: no other note may take its place under the cursor.
  await arrives([note('3', 'Three', 9), note('2', 'Two', 1)]);
  expect(page.activeNote).toBeUndefined();
});
