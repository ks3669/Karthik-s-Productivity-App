// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeNoteToOpen, consumePendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { announceWorkspace, getScopedStorageKey, setActiveUserScopeId } from '../../../core/storage/scope';
import { Ideas } from './Ideas';

const onSelect = vi.fn();
const prefetchService = vi.fn();
let root: Root | null = null;

async function show(focusMinutes = 25) {
  root ??= createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () =>
    root!.render(<Ideas focusMinutes={focusMinutes} prefetchService={prefetchService} onSelect={onSelect} />)
  );
}
const way = (page: string) => document.querySelector<HTMLButtonElement>(`button[data-target="${page}"]`)!;
const says = (page: string) => way(page).textContent;
const saveNotes = (notes: unknown) => window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
const note = (id: string, title: string, updatedAt = 1, html = '<p>Words</p>') => ({ id, title, html, updatedAt, createdAt: 1 });
/** What the page for notes does now, once: open a note, or show one in its list. */
const asked = () => ({ open: consumeNoteToOpen(() => true), show: consumePendingHighlightTarget('notes') });
const tell = (news: string) =>
  act(async () => {
    window.dispatchEvent(new CustomEvent(news));
    await new Promise((done) => setTimeout(done, 20));
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  setActiveUserScopeId(null);
  asked();
  [onSelect, prefetchService].forEach((spy) => spy.mockClear());
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('three ways to begin, when nothing is planned', () => {
  it('lead to their pages, and fetch the page as soon as somebody is about to press', async () => {
    await show();
    expect([...document.querySelectorAll('[aria-label="Ways to begin"] button')].map((one) => one.getAttribute('data-target'))).toEqual(['notes', 'reminder', 'pomodoro']);
    for (const page of ['notes', 'reminder', 'pomodoro']) {
      act(() => way(page).focus());
      expect(prefetchService).toHaveBeenLastCalledWith(page);
      act(() => way(page).click());
      expect(onSelect).toHaveBeenLastCalledWith(page);
    }
  });

  it('says how long a round of the timer is, as it was set', async () => {
    await show();
    expect([says('reminder'), says('pomodoro')]).toEqual(['Plan my week', 'Just focus, 25 minutes']);
    await show(50);
    expect(says('pomodoro')).toBe('Just focus, 50 minutes');
  });

  it('names the last note and opens exactly that one, to read and to tick when something is left in it', async () => {
    saveNotes([note('a', 'Garden', 9), note('trip', 'Weekend trip', 7, '<ul><li data-type="taskItem"><p>Charger</p></li></ul>')]);
    await show();
    expect(says('notes')).toBe('Go on with “Weekend trip”');
    act(() => way('notes').click());
    expect(onSelect).toHaveBeenLastCalledWith('notes');
    expect(asked()).toEqual({ open: { id: 'trip', isWriting: false }, show: null });
  });

  it('opens one with nothing left to tick ready to write in', async () => {
    saveNotes([note('a', 'Garden')]);
    await show();
    expect(says('notes')).toBe('Go on with “Garden”');
    act(() => way('notes').click());
    expect(asked()).toEqual({ open: { id: 'a', isWriting: true }, show: null });
  });

  it('shows a note that others got too in the list, where one chooses the version', async () => {
    saveNotes([{ ...note('a', 'Garden'), shareIds: ['share'] }]);
    await show();
    expect(says('notes')).toBe('Go on with “Garden”');
    act(() => way('notes').click());
    expect(onSelect).toHaveBeenLastCalledWith('notes');
    expect(asked()).toEqual({ open: null, show: { id: 'a' } });
  });

  it('invites to write when there is no note, and then asks for none', async () => {
    await show();
    expect(says('notes')).toBe('Write something down');
    act(() => way('notes').click());
    expect(asked()).toEqual({ open: null, show: null });
  });

  it('hears of a copy that was found out about meanwhile, and then lets one choose the version', async () => {
    setActiveUserScopeId('mia');
    const save = (key: string, value: unknown) => window.localStorage.setItem(getScopedStorageKey(key), JSON.stringify(value));
    save(STORAGE_KEYS.NOTES, [note('trip', 'Weekend trip', 7, '<ul><li data-type="taskItem"><p>Charger</p></li></ul>')]);
    await show();
    act(() => way('notes').click());
    expect(asked()).toEqual({ open: { id: 'trip', isWriting: false }, show: null });
    save(STORAGE_KEYS.SHARED_SEARCH_CACHE, [{ id: 'share', title: 'Weekend trip', owner: true, state: 'accepted', bodyText: '', updatedAt: 1 }]);
    await tell('playground:shared-notes-updated');
    act(() => way('notes').click());
    expect(asked()).toEqual({ open: null, show: { id: 'trip' } });
    // The next time Home opens it knows that at once.
    act(() => root?.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() => root!.render(<Ideas focusMinutes={25} prefetchService={prefetchService} onSelect={onSelect} />));
    act(() => way('notes').click());
    expect(asked()).toEqual({ open: null, show: { id: 'trip' } });
  });

  it('hears of a note that was changed or loaded meanwhile, and no longer after it is gone', async () => {
    await show();
    saveNotes([note('a', 'Garden', 9)]);
    await tell('playground:notes-updated');
    expect(says('notes')).toBe('Go on with “Garden”');
    saveNotes([note('b', 'Books', 10)]);
    // What a download from the cloud says: the same account, read again.
    await act(async () => {
      announceWorkspace(null);
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(says('notes')).toBe('Go on with “Books”');
    await act(async () => root?.unmount());
    root = null;
    const complaints = vi.spyOn(console, 'error');
    await tell('playground:notes-updated');
    expect(complaints).not.toHaveBeenCalled();
  });
});
