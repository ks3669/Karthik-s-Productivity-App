// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeNoteToOpen, consumePendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { announceWorkspace, getScopedStorageKey, setActiveUserScopeId } from '../../../core/storage/scope';
import { Doors, type HomeTimer } from './Doors';

const TIMER: HomeTimer = { minutesToday: 0, task: '', rounds: 0, minutes: 25 };
const onSelect = vi.fn();
const prefetchService = vi.fn();
let root: Root | null = null;

async function show(more: Partial<ComponentProps<typeof Doors>> = {}) {
  root ??= createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () =>
    root!.render(<Doors open={0} toReview={0} timer={TIMER} prefetchService={prefetchService} onSelect={onSelect} {...more} />)
  );
}
const door = (page: string) => document.querySelector<HTMLButtonElement>(`.door[data-target="${page}"]`)!;
/** What a door says, in the words a screen reader gets. */
const says = (page: string) => door(page).textContent;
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

describe('the three doors on Home', () => {
  it('lead to their pages, and fetch the page as soon as somebody is about to press', async () => {
    await show();
    expect([...document.querySelectorAll('.door')].map((one) => one.getAttribute('data-target'))).toEqual(['reminder', 'notes', 'pomodoro']);
    for (const page of ['reminder', 'notes', 'pomodoro']) {
      act(() => door(page).focus());
      expect(prefetchService).toHaveBeenLastCalledWith(page);
      act(() => door(page).click());
      expect(onSelect).toHaveBeenLastCalledWith(page);
    }
  });

  it('says how many reminders are open, and first of all how many wait for a yes or no', async () => {
    await show();
    expect(says('reminder')).toBe('All reminders Tasks with alerts');
    await show({ open: 12 });
    expect(says('reminder')).toBe('All reminders 12 open');
    await show({ open: 12, toReview: 2 });
    expect(says('reminder')).toBe('All reminders 2 to review');
  });

  it('names the last note, what is next in it, and opens exactly that one, to read and to tick', async () => {
    saveNotes([note('a', 'Garden', 9), note('trip', 'Weekend trip', 7, '<ul><li data-type="taskItem"><p>Charger</p></li></ul>')]);
    await show();
    expect(says('notes')).toBe('Notes: Weekend trip Next: Charger');
    act(() => door('notes').click());
    expect(onSelect).toHaveBeenLastCalledWith('notes');
    expect(asked()).toEqual({ open: { id: 'trip', isWriting: false }, show: null });
  });

  it('opens one with nothing left to tick ready to write in, as it says', async () => {
    saveNotes([note('a', 'Garden')]);
    await show();
    expect(says('notes')).toBe('Notes: Garden Carry on writing');
    act(() => door('notes').click());
    expect(asked()).toEqual({ open: { id: 'a', isWriting: true }, show: null });
  });

  it('shows a note that others got too in the list, where one chooses the version', async () => {
    saveNotes([{ ...note('a', 'Garden'), shareIds: ['share'] }]);
    await show();
    expect(says('notes')).toBe('Notes: Garden Carry on writing');
    act(() => door('notes').click());
    expect(onSelect).toHaveBeenLastCalledWith('notes');
    expect(asked()).toEqual({ open: null, show: { id: 'a' } });
  });

  it('invites to write when there is no note, and then asks for none', async () => {
    await show();
    expect(says('notes')).toBe('Notes Write and find');
    act(() => door('notes').click());
    expect(asked()).toEqual({ open: null, show: null });
  });

  it('hears of a copy that was found out about meanwhile', async () => {
    setActiveUserScopeId('mia');
    const save = (key: string, value: unknown) => window.localStorage.setItem(getScopedStorageKey(key), JSON.stringify(value));
    save(STORAGE_KEYS.NOTES, [note('trip', 'Weekend trip', 7, '<ul><li data-type="taskItem"><p>Charger</p></li></ul>')]);
    await show();
    expect(says('notes')).toBe('Notes: Weekend trip Next: Charger');
    save(STORAGE_KEYS.SHARED_SEARCH_CACHE, [{ id: 'share', title: 'Weekend trip', owner: true, state: 'accepted', bodyText: '', updatedAt: 1 }]);
    await tell('playground:shared-notes-updated');
    expect(says('notes')).toBe('Notes: Weekend trip Carry on writing');
    // The next time Home opens it knows that at once, and never says the other thing first.
    act(() => root?.unmount());
    root = createRoot(document.body.appendChild(document.createElement('div')));
    act(() => root!.render(<Doors open={0} toReview={0} timer={TIMER} prefetchService={prefetchService} onSelect={onSelect} />));
    expect([...document.querySelectorAll('.door-words')][1].textContent).toBe('Carry on writing');
  });

  it('hears of a note that was changed or loaded meanwhile, and no longer after it is gone', async () => {
    await show();
    saveNotes([note('a', 'Garden', 9)]);
    await tell('playground:notes-updated');
    expect(says('notes')).toBe('Notes: Garden Carry on writing');
    saveNotes([note('b', 'Books', 10)]);
    // What a download from the cloud says: the same account, read again.
    await act(async () => {
      announceWorkspace(null);
      await new Promise((done) => setTimeout(done, 20));
    });
    expect(says('notes')).toBe('Notes: Books Carry on writing');
    await act(async () => root?.unmount());
    root = null;
    const complaints = vi.spyOn(console, 'error');
    await tell('playground:notes-updated');
    expect(complaints).not.toHaveBeenCalled();
  });

  it('says of the timer only what is true now: what is left, the minutes of today, the task, or how long a round is', async () => {
    const of = async (timer: Partial<HomeTimer>) => {
      await show({ timer: { ...TIMER, ...timer } });
      return says('pomodoro');
    };
    expect(await of({})).toBe('Focus Timer 25 quiet minutes');
    expect(await of({ minutes: 50 })).toBe('Focus Timer 50 quiet minutes');
    expect(await of({ rounds: 1 })).toBe('Focus Timer 1 round so far');
    expect(await of({ rounds: 37 })).toBe('Focus Timer 37 rounds so far');
    expect(await of({ rounds: 37, task: ' Write the report ' })).toBe('Focus Timer Write the report');
    expect(await of({ rounds: 37, task: 'Write the report', minutesToday: 50 })).toBe('Focus Timer 50 minutes today');
    expect(await of({ minutesToday: 1 })).toBe('Focus Timer 1 minute today');
    expect(await of({ minutesToday: 50, timeLeft: '12:34' })).toBe('Focus Timer 12:34 left');
  });
});
