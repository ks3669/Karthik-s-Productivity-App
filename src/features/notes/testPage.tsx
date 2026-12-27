import { act, type ContextType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { vi } from 'vitest';
import { SharedWorkspace } from '../../core/contributions/workspace';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { getLocalStorageJson, setActiveUserScopeId } from '../../core/storage/scope';
import { Said } from '../../core/ui/Said';
import type { NoteItem } from '../../domain/notes/types';
import { loadEditor } from './hooks/useEditorFile';
import { NotesPage } from './NotesPage';

// What the tests of this page share: the page with made-up notes, and short ways to press and to read.
// Each test file says for itself what it replaces with `vi.mock`.

export const note = (id: string, title: string, more: Partial<NoteItem> = {}): NoteItem => ({
  id, title, html: `<p>Text of ${title}</p>`, createdAt: Date.now(), updatedAt: Date.now(), ...more
});
let root: Root;

export const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
export const titles = () => all('.note-library-title').map((el) => el.textContent);
export const row = (title: string) => all('.note-library-card').find((el) => el.textContent?.includes(title))!;
export const button = (name: string) =>
  all('button').find((el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name)!;
export const press = (el: Element | undefined) => act(async () => (el as HTMLElement).click());
export const wait = (ms = 20) => act(async () => { await new Promise<void>((done) => { setTimeout(done, ms); }); });
export const field = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
export const noteTitle = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note title"]');
export const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
export async function openBin() {
  await press(button('More'));
  await press(all('.menu-item').find((el) => el.textContent?.startsWith('Recycle Bin')));
}
export const said = () => document.querySelector('.said')?.textContent ?? '';
export const stored = () => getLocalStorageJson<NoteItem[]>(STORAGE_KEYS.NOTES, []);

export async function open(
  notes: NoteItem[],
  workspace: ContextType<typeof SharedWorkspace> = null,
  onOpenReminders: () => void = vi.fn()
) {
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={workspace}>
        <NotesPage onOpenReminders={onOpenReminders} />
        <Said />
      </SharedWorkspace.Provider>
    )
  );
  await wait();
}

/** Another page of the app takes its place. Come back with `open(stored())`. */
export const goElsewhere = () => act(async () => root.render(null));

/** Another tab is in front, or the phone shows something else. Runs in the same moment, as in a browser. */
export function hidePage() {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
}
export function showPage() {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
}

/** The editor has arrived before a test begins. `earlyNote.test.tsx` has what happens until then: it passes `false`. */
export async function setUp({ withEditor = true } = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  localStorage.setItem('karthik_playground_seed10_v1', 'done');
  setActiveUserScopeId(null);
  // Nothing has a size here, so whatever is asked for gets scrolled to first.
  Element.prototype.scrollIntoView = () => void window.dispatchEvent(new Event('scrollend'));
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  if (withEditor) await loadEditor();
}

export async function tearDown() {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}
