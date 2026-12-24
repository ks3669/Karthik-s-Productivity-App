// @vitest-environment jsdom
import type { Editor } from '@tiptap/react';
import { act, type ContextType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPendingHighlightTarget } from '../../core/bridge/playgroundBridge';
import { SharedWorkspace } from '../../core/contributions/workspace';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson, setActiveUserScopeId } from '../../core/storage/scope';
import { Said } from '../../core/ui/Said';
import type { NoteItem } from '../../domain/notes/types';
import { NotesPage } from './NotesPage';

vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const note = (id: string, title: string, more: Partial<NoteItem> = {}): NoteItem => ({
  id, title, html: `<p>Text of ${title}</p>`, createdAt: Date.now(), updatedAt: Date.now(), ...more
});
let host: HTMLElement;
let root: Root;

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const titles = () => all('.note-library-title').map((el) => el.textContent);
const row = (title: string) => all('.note-library-card').find((el) => el.textContent?.includes(title))!;
const button = (name: string) =>
  all('button').find((el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name)!;
const press = (el: Element | undefined) => act(async () => (el as HTMLElement).click());
const wait = (ms = 20) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const said = () => document.querySelector('.said')?.textContent ?? '';
const stored = () => getLocalStorageJson<NoteItem[]>(STORAGE_KEYS.NOTES, []).map(({ title }) => title);
const noteTitle = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note title"]');

async function open(notes: NoteItem[], workspace: ContextType<typeof SharedWorkspace> = null) {
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={workspace}>
        <NotesPage onOpenReminders={vi.fn()} />
        <Said />
      </SharedWorkspace.Provider>
    )
  );
  await wait();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  localStorage.setItem('karthik_playground_seed10_v1', 'done');
  setActiveUserScopeId(null);
  // Nothing has a size here, so whatever is asked for gets scrolled to first.
  Element.prototype.scrollIntoView = () => void window.dispatchEvent(new Event('scrollend'));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the list', () => {
  it('shows a note with its text, when it was made and how long it is, and opens it with a press', async () => {
    const lastYear = new Date().getFullYear() - 1;
    await open([note('1', 'Trip', { createdAt: new Date(lastYear, 4, 3).getTime() }), note('2', ' ')]);
    expect(row('Trip').querySelector('.note-library-summary')?.textContent).toBe('Text of Trip');
    expect(row('Trip').querySelector('.note-facts')?.textContent).toBe(`Created May 3, ${lastYear} · 3 words`);
    expect(titles()).toEqual(['Trip', 'Untitled Note']);
    await press(button('Pin note: Trip'));
    expect(row('Trip').querySelector('[aria-label="Pinned"]')).toBeTruthy();
    expect(button('Edit note')).toBeUndefined();
    await press(row('Trip'));
    expect(button('Edit note')).toBeTruthy();
  });

  it('says how many notes there are, and of a search how many it found', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup'), note('3', 'Garden')]);
    expect(document.querySelector('.note-count')?.textContent).toBe('3 notes');
    await type(field('Search notes'), 'soup');
    expect(document.querySelector('.note-count')?.textContent).toBe('1 note');
  });

  it('starts a note from the white line, and shows it in the list whatever was searched for', async () => {
    await open([note('1', 'Trip')]);
    await type(field('Search notes'), 'trip');
    await type(field('Write a note'), 'call   the landlord ');
    await act(async () => field('Write a note').form!.requestSubmit());
    expect(noteTitle()?.value).toBe('Call the landlord');
    expect(stored()).toEqual(['Call the landlord', 'Trip']);
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Call the landlord', 'Trip']);
    expect(field('Write a note').value).toBe('');
  });

  it('starts an empty note without words, and forgets it when nothing was written', async () => {
    await open([note('1', 'Trip')]);
    await press(button('New note'));
    expect(noteTitle()?.value).toBe('');
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Trip']);
    expect(stored()).toEqual(['Trip']);
  });

  it('keeps what is typed in the white line while another note is read', async () => {
    await open([note('1', 'Trip')]);
    await type(field('Write a note'), 'half a tho');
    await press(row('Trip'));
    expect(field('Write a note')).toBeNull();
    await press(button('Back to Notes'));
    expect(field('Write a note').value).toBe('half a tho');
  });

  it('never shows one account what another one typed', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    const account = (uid: string) => ({ uid, openNote: vi.fn(), refresh: 0 });
    await open([note('1', 'Trip')], account('alice'));
    await type(field('Write a note'), 'private words');
    await open([note('1', 'Trip')], account('bob'));
    expect(field('Write a note').value).toBe('');
  });

  it('offers to write what a search did not find', async () => {
    await open([note('1', 'Trip')]);
    await type(field('Search notes'), 'xylophone lessons');
    expect(document.querySelector('.note-none')?.textContent).toContain('No note with “xylophone lessons” yet.');
    await press(button('Write it'));
    expect(noteTitle()?.value).toBe('Xylophone lessons');
  });

  it('says what to do on an empty page', async () => {
    await open([]);
    expect(document.querySelector('.empty')?.textContent).toBe('No notes yet. Write the first one or import a document.');
    expect(field('Search notes')).toBeNull();
    await press(button('Write the first one'));
    expect(noteTitle()?.value).toBe('');
  });
});

describe('deleting and putting back', () => {
  it('deletes at once, says so, and Undo brings the note back lit', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup'), note('3', 'Garden')]);
    await press(button('Delete note: Soup'));
    expect(titles()).toEqual(['Trip', 'Garden']);
    expect(said()).toContain('Moved to the Recycle Bin: Soup');
    await press(button('Undo'));
    await wait(300);
    expect(titles()).toContain('Soup');
    expect(row('Soup').classList).toContain('just-found');
    expect(stored()).toHaveLength(3);
  });

  it('leaves whoever reads another note by then where they are', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(button('Delete note: Soup'));
    await press(row('Trip'));
    await press(button('Undo'));
    await wait(300);
    expect(button('Edit note')).toBeTruthy();
    expect(document.querySelector('.note-library-card')).toBeNull();
    expect(said()).toContain('Put back: Soup');
    await press(button('Show it'));
    await wait(300);
    expect(row('Soup').classList).toContain('just-found');
  });

  it('says so when a note cannot come back', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(button('Delete note: Soup'));
    // Another device deleted it for good in the meantime.
    await act(() => localStore.set(STORAGE_KEYS.NOTES_TRASH, []));
    await press(button('Undo'));
    await wait();
    expect(said()).toBe('It was deleted for good on another device');
    expect(titles()).toEqual(['Trip']);
  });

  it('puts back from the Recycle Bin, says so and shows it', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(button('Delete note: Soup'));
    await press(document.querySelector('.bin-open-btn')!);
    await press(button('Put it back: Soup'));
    await wait();
    expect(said()).toContain('Put back: Soup');
    await press(button('Show it'));
    await wait(300);
    expect(row('Soup').classList).toContain('just-found');
  });

  it('keeps the keyboard in the list', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup'), note('3', 'Garden')]);
    const remove = button('Delete note: Soup');
    remove.focus();
    await press(remove);
    // The next note, not a button of it: Space would press that.
    expect(document.activeElement).toBe(row('Garden'));
    const last = button('Delete note: Garden');
    last.focus();
    await press(last);
    expect(document.activeElement).toBe(row('Trip'));
  });

  it('keeps the keyboard on a note that moves', async () => {
    await open([note('1', 'Trip', { pinned: true }), note('2', 'Soup', { pinned: true })]);
    const pin = button('Unpin note: Trip');
    pin.focus();
    await press(pin);
    expect(titles()).toEqual(['Soup', 'Trip']);
    expect(document.activeElement).toBe(row('Trip'));
  });
});

describe('a note that was asked for elsewhere', () => {
  const find = async (id: string) => {
    await act(async () => setPendingHighlightTarget('notes', id));
    await wait(300);
  };

  it('is shown and lit, whatever is open or searched for', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await type(field('Search notes'), 'trip');
    expect(titles()).toEqual(['Trip']);
    await find('2');
    expect(row('Soup').classList).toContain('just-found');
    expect(field('Search notes').value).toBe('');

    await press(document.querySelector('.bin-open-btn')!);
    await find('1');
    expect(row('Trip').classList).toContain('just-found');

    await press(row('Trip'));
    await find('2');
    expect(row('Soup').classList).toContain('just-found');
  });

  it('leaves a search alone that shows it already', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await type(field('Search notes'), 'soup');
    await find('2');
    expect(field('Search notes').value).toBe('soup');
    expect(row('Soup').classList).toContain('just-found');
  });

  it('is led to once, and what is opened after that stays open', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(button('Delete note: Soup'));
    await press(button('Undo'));
    await wait(1);
    // Deleted again before it was lit, and put back from the bin.
    await press(button('Delete note: Soup'));
    await press(document.querySelector('.bin-open-btn')!);
    await press(button('Put it back: Soup'));
    await wait(300);
    expect(button('Back to Notes')).toBeTruthy();
  });

  it('is shown instead of a note that somebody shared', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    const openNote = vi.fn();
    const share = { id: 's', title: 'Plan', owner: false, name: 'Sam', state: 'accepted', access: 'read', unread: false } as const;
    await open([note('1', 'Trip')], { uid: 'alice', page: share, openNote, refresh: 0 });
    await find('gone');
    expect(openNote).not.toHaveBeenCalled();
    await find('1');
    expect(openNote).toHaveBeenCalledExactlyOnceWith();
  });

  it('changes nothing when there is no such note', async () => {
    await open([note('1', 'Trip')]);
    await press(row('Trip'));
    await find('gone');
    expect(button('Edit note')).toBeTruthy();
  });
});

describe('writing', () => {
  it('saves words that are typed before the editor says that it is ready, and nothing when a note is only opened', async () => {
    const before = [note('1', 'Trip', { html: '<p>First</p><ul><li><p>One</p></li></ul>', updatedAt: 5 })];
    await open(before);
    await press(row('Trip').querySelector('.note-library-title')!);
    // The clock stands still, so the editor's own "I am ready" does not come.
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await press(button('Edit note'));
    const saved = () => getLocalStorageJson<NoteItem[]>(STORAGE_KEYS.NOTES, []);
    expect(saved()).toEqual(before);
    const { editor } = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    await act(async () => void editor.commands.insertContentAt(1, 'Tea '));
    expect(saved()[0].html).toContain('<p>Tea First</p>');
  });
});
