// @vitest-environment jsdom
import type { Editor } from '@tiptap/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askToOpenNote } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson } from '../../core/storage/scope';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem } from '../../domain/reminders/types';
import { all, button, note, noteTitle, open, press, row, said, setUp, stored, tearDown, titles, type, wait } from './testPage';

vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const text = () => document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
const isWriting = () => text().getAttribute('contenteditable') === 'true';
const reminders = () => getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
const edit = (run: (editor: Editor) => void) => act(async () => run(text().editor));
/** Puts the cursor behind these words. */
const cursorBehind = (words: string) =>
  edit((editor) => {
    editor.state.doc.descendants((part, at) => {
      if (part.isText && part.text!.includes(words)) editor.commands.setTextSelection(at + part.text!.indexOf(words) + words.length);
    });
  });
/** Another tab saved these notes. */
async function changedElsewhere(notes: NoteItem[], signal = 'playground:notes-updated') {
  await act(() => localStore.change(STORAGE_KEYS.NOTES, { items: stored() }, { items: notes }));
  await act(async () => void window.dispatchEvent(new CustomEvent(signal, { detail: { external: true } })));
  await wait();
}

beforeEach(() => setUp());
afterEach(tearDown);

describe('one open note', () => {
  it('is one sheet to read and to write: the same text, title and facts', async () => {
    const changed = new Date(2026, 0, 5).getTime();
    await open([note('1', 'Trip', { html: '<p>Two words</p>', createdAt: changed, updatedAt: changed })]);
    await press(row('Trip'));
    const sheet = text();
    const facts = document.querySelector('.note-meta')?.textContent;
    expect(document.querySelector('h1.note-title')?.textContent).toBe('Trip');
    expect(facts).toMatch(/^Changed .+ · Created .+ · 2\u00a0words$/);
    expect([isWriting(), sheet.getAttribute('aria-label')]).toEqual([false, 'Note contents']);

    await press(button('Edit note'));
    expect(text()).toBe(sheet);
    expect([isWriting(), sheet.getAttribute('aria-label')]).toEqual([true, 'Note body']);
    expect([noteTitle()?.value, document.querySelector('.note-meta')?.textContent]).toEqual(['Trip', facts]);

    await press(button('Done'));
    expect(text()).toBe(sheet);
    expect(isWriting()).toBe(false);
  });

  it('has the keyboard on its title, and its line in the list has it again on the way back', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    askToOpenNote('1');
    await open([note('1', 'Trip'), note('2', 'Garden')]);
    // Another page opened this one, and the keyboard is still where it was there.
    expect([document.querySelector('h1.note-title')?.textContent, document.activeElement]).toEqual(['Trip', document.body]);
    await press(button('Back to Notes'));
    expect(document.activeElement).toBe(row('Trip').querySelector('.note-library-title'));
    await press(row('Garden'));
    expect(document.activeElement).toBe(document.querySelector('h1.note-title'));
    await press(button('Back to Notes'));
    expect(document.activeElement).toBe(row('Garden').querySelector('.note-library-title'));
    // Nothing scrolls because of it.
    expect(focus.mock.calls).toEqual(Array(3).fill([{ preventScroll: true }]));
  });

  it('saves words that are typed before the editor says that it is ready, and nothing when a note is only opened', async () => {
    const before = [note('1', 'Trip', { html: '<p>First</p><ul><li><p>One</p></li></ul>', updatedAt: 5 })];
    await open(before);
    // The clock stands still, so the editor's own "I am ready" does not come.
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await press(row('Trip'));
    await press(button('Edit note'));
    expect(stored()).toEqual(before);
    await edit((editor) => editor.commands.insertContentAt(1, 'Tea '));
    expect(stored()[0].html).toContain('<p>Tea First</p>');
  });

  it('never takes away a letter that comes right after the one before was saved, not even for a moment', async () => {
    await open([note('1', 'Trip', { html: '<p>Te</p>', updatedAt: 5 })]);
    await press(row('Trip'));
    await press(button('Edit note'));
    // From here on nothing waits for the page, just like when somebody types.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
    const { editor } = text();
    const seen: string[] = [];
    editor.on('transaction', () => seen.push(editor.getText()));
    const next = new Promise<void>((done) => {
      new MutationObserver((_changes, observer) => {
        observer.disconnect();
        editor.commands.insertContent('!');
        done();
      }).observe(document.querySelector('.note-meta')!, { subtree: true, characterData: true, childList: true });
    });
    editor.commands.insertContent('a');
    await next;
    await new Promise((done) => setTimeout(done, 50));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    expect(stored()[0].html).toBe('<p>Tea!</p>');
    expect(seen.filter((now, at) => now !== seen[at - 1])).toEqual(['Tea', 'Tea!']);
  });

  it('keeps the keyboard in the title when an existing note is renamed while editing', async () => {
    await open([note('1', 'Trip')]);
    await press(row('Trip'));
    await press(button('Edit note'));
    const title = noteTitle()!;
    await act(async () => title.focus());
    await type(title, 'Family trip');
    expect(document.activeElement).toBe(title);
    expect(stored()[0]?.title).toBe('Family trip');
  });

  it('goes from the title into the text at once with Enter, so the next letter stands there', async () => {
    await open([note('1', 'Trip')]);
    await press(button('New note'));
    await type(noteTitle()!, 'Tea');
    const enter = (how: KeyboardEventInit = {}) =>
      noteTitle()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...how }));
    // It only ends a word that is put together, as in Japanese.
    await act(async () => void enter({ isComposing: true }));
    expect(document.activeElement).toBe(noteTitle());
    await act(async () => {
      enter();
      expect(document.activeElement).toBe(text());
    });
  });

  it('says that a note is empty, and lets somebody write in it at once', async () => {
    await open([note('1', ' ', { html: '' })]);
    await press(row('Untitled Note'));
    expect(document.querySelector('h1.note-title')?.textContent).toBe('Untitled Note');
    expect(document.querySelector('.note-blank')?.textContent).toContain('This note is empty.');
    await press(button('Write in this note'));
    expect(isWriting()).toBe(true);
    expect(document.activeElement).toBe(noteTitle());
  });

  it('has nothing to pin or delete before a first word is written', async () => {
    await open([]);
    await press(button('New note'));
    expect(button('More')).toBeUndefined();
    await press(button('Done'));
    expect([stored(), titles()]).toEqual([[], []]);

    await press(button('New note'));
    await type(noteTitle()!, 'Tea');
    expect(button('More')).toBeTruthy();
    // Without a title it can be called by its text later on, but it is kept.
    await type(noteTitle()!, '');
    await press(button('Back to Notes'));
    expect(stored()).toHaveLength(1);
  });

  it('is ticked while it is read', async () => {
    const box = (words: string, isDone: boolean) => `<li data-checked="${isDone}" data-type="taskItem"><p>${words}</p></li>`;
    await open([note('1', 'Packing', { html: `<ul data-type="taskList">${box('Tent', false)}${box('Map', true)}</ul>` })]);
    await press(row('Packing'));
    const ticks = () => stored()[0].html.match(/data-checked="\w+"/g)!.map((tick) => tick.includes('true'));
    const [tent, map] = all('.ProseMirror input');
    await press(tent);
    expect(ticks()).toEqual([true, true]);
    await press(map);
    expect(ticks()).toEqual([true, false]);
    expect(isWriting()).toBe(false);
  });

  it('shows the first level of a list only, and all of it again', async () => {
    await open([note('1', 'Plan', { html: '<ul><li><p>One</p><ul><li><p>Two</p></li></ul></li></ul>' }), note('2', 'Trip')]);
    await press(row('Plan'));
    await press(button('More'));
    await press(button('Show first level only'));
    expect(document.querySelector('.outline-collapsed .ProseMirror')).toBeTruthy();
    await press(button('More'));
    await press(button('Show all levels'));
    expect(document.querySelector('.outline-collapsed')).toBeNull();
    await press(button('Back to Notes'));
    await press(row('Trip'));
    await press(button('More'));
    expect(button('Show first level only')).toBeUndefined();
  });

  it('is pinned and deleted from its menu, and Undo takes both back', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(row('Soup'));
    await press(button('More'));
    await press(button('Pin to top'));
    expect([said(), stored()[1].pinned]).toEqual(['Pinned to the top of your notesUndo', true]);
    await press(button('Undo'));
    expect(stored()[1].pinned).toBe(false);

    await press(button('More'));
    await press(button('Delete note: Soup'));
    expect(titles()).toEqual(['Trip']);
    await press(button('Undo'));
    await wait(300);
    expect(row('Soup').classList).toContain('just-found');
  });
});

describe('a note that changes somewhere else', () => {
  const other = note('2', 'Soup');

  it('shows the new words, and the cursor stays where somebody writes', async () => {
    const trip = note('1', 'Trip', { html: '<p>First</p><p>Second line</p>' });
    await open([trip, other]);
    await press(row('Trip'));
    await press(button('Edit note'));
    await cursorBehind('Second');
    await changedElsewhere([{ ...trip, html: '<p>First, longer</p><p>Second line, too</p>' }, other]);
    expect(text().textContent).toBe('First, longerSecond line, too');
    await edit((editor) => editor.commands.insertContent('!'));
    expect(stored()[0].html).toBe('<p>First, longer</p><p>Second! line, too</p>');
    expect(stored()[1]).toEqual(other);
  });

  it('does not touch what stands there when only other notes change', async () => {
    const trip = note('1', 'Trip');
    await open([trip, other]);
    await press(row('Trip'));
    const line = text().querySelector('p');
    await changedElsewhere([note('3', 'Garden'), trip, { ...other, title: 'Lentil soup' }]);
    expect(text().querySelector('p')).toBe(line);
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Garden', 'Trip', 'Lentil soup']);
  });

  it('leads back to the list when the note is gone, and never to another note', async () => {
    await open([note('1', 'Trip'), other]);
    await press(row('Trip'));
    await press(button('Edit note'));
    await changedElsewhere([other], 'playground:storage-scope-changed');
    expect(text()).toBeNull();
    expect(titles()).toEqual(['Soup']);
  });
});

describe('what belongs to a note', () => {
  it('makes a reminder of the line with the cursor, and leads to it', async () => {
    const openReminders = vi.fn();
    await open([note('1', 'Garden', { html: '<ul><li><p>Buy soil tomorrow</p></li></ul><p></p>' })], null, openReminders);
    await press(row('Garden'));
    await press(button('Edit note'));
    await cursorBehind('Buy');
    await press(button('Remind'));
    await wait();
    expect(reminders()).toMatchObject([{ title: 'Buy soil', sourceNoteId: '1', sourceNoteTitle: 'Garden' }]);
    expect(reminders()[0].schedule?.date).toBeTruthy();
    expect(said()).toBe('Added to RemindersOpen');
    await press(button('Open'));
    expect(openReminders).toHaveBeenCalledOnce();
    // Below the note it can be ticked right away.
    expect(all('.note-linked').map((line) => line.textContent)).toEqual(['Buy soilTomorrow']);

    await edit((editor) => editor.commands.focus('end'));
    await press(button('Remind'));
    expect(said()).toBe('Put the cursor on a line first');
    expect(reminders()).toHaveLength(1);
  });

  it('says it when the reminder of a line was not saved, and never that a line is missing', async () => {
    await open([note('1', 'Garden', { html: '<p>Buy soil</p>' })]);
    await press(row('Garden'));
    await press(button('Edit note'));
    await cursorBehind('Buy');
    const change = vi.spyOn(localStore, 'change');
    for (const fails of [() => change.mockRejectedValueOnce(new Error('no room')), () => change.mockResolvedValueOnce(undefined)]) {
      fails();
      await press(button('Remind'));
      await wait();
      expect(said()).toBe('That was not saved. Your words are still here');
    }
    expect(reminders()).toEqual([]);
    change.mockRestore();
  });

  it('shows related notes also while it is read, marks why, and opens one to read', async () => {
    await open([
      note('1', 'Garden plan', { html: '<p>Tomatoes and basil along the southern wall</p>' }),
      note('2', 'Tomatoes', { html: '<p>Basil keeps tomatoes healthy</p>' })
    ]);
    await press(row('Garden plan'));
    await wait(300);
    const related = all('.related-note');
    expect(related.map((one) => one.querySelector('.related-note-title')?.textContent)).toEqual(['Tomatoes']);
    await act(async () => related[0].focus());
    expect(all('.note-live-match-word').map((word) => word.textContent)).toEqual(['Tomatoes', 'basil']);
    expect(stored()[0].html).toBe('<p>Tomatoes and basil along the southern wall</p>');
    await press(related[0]);
    expect(document.querySelector('h1.note-title')?.textContent).toBe('Tomatoes');
    expect(isWriting()).toBe(false);
  });

  it('marks the shared words by itself where nobody can point, only while somebody writes, and saves none of it', async () => {
    const marked = () => all('.note-live-match-word').map((word) => word.textContent);
    const html = '<p>Tomatoes and basil along the southern wall</p>';
    const notes = [
      note('1', 'Garden', { html }),
      note('2', 'Tomatoes', { html: '<p>Basil keeps tomatoes healthy</p>' }),
      note('3', 'Paint', { html: '<p>The southern wall is dry</p>' })
    ];
    const whole = ['Tomatoes', 'basil', 'southern', 'wall'];
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query !== '(hover: hover)' }));
    await open(notes);
    await press(row('Garden'));
    await wait(300);
    const related = all('.related-note');
    expect([related.length, marked()]).toEqual([2, []]);

    await press(button('Edit note'));
    const cursor = text().editor.state.selection.toJSON();
    expect(marked()).toEqual(whole);
    // A finger on one of the notes shows its words. Then all of them come back.
    await act(async () => related[0].dispatchEvent(new Event('pointerover', { bubbles: true })));
    expect(marked()).toEqual(['Tomatoes', 'basil']);
    await act(async () => related[0].dispatchEvent(new Event('pointerout', { bubbles: true })));
    expect(marked()).toEqual(whole);
    expect([text().editor.state.selection.toJSON(), stored()[0].html]).toEqual([cursor, html]);

    await edit((editor) => editor.commands.insertContent(', and more basil'));
    expect(marked()).toEqual([...whole, 'basil']);
    expect(stored()[0].html).toBe('<p>Tomatoes and basil along the southern wall, and more basil</p>');
    await press(button('Done'));
    expect(marked()).toEqual([]);

    // With a mouse, one has to point.
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    await press(button('Edit note'));
    expect(marked()).toEqual([]);
  });

  it('comes below the empty paper when it is found while somebody writes, and moves nothing when it is there before', async () => {
    const found = () => ({ related: all('.related-note').length, hasRoom: all('.note-leaf.has-room').length === 1 });
    await open([
      note('1', 'Garden', { html: '<p>Something else</p>' }),
      note('2', 'Tomatoes', { html: '<p>Basil keeps tomatoes healthy</p>' })
    ]);
    await press(row('Garden'));
    expect(found()).toEqual({ related: 0, hasRoom: false });
    await press(button('Edit note'));
    expect(found()).toEqual({ related: 0, hasRoom: true });
    await edit((editor) => editor.commands.insertContent(' about tomatoes and basil'));
    await wait(400);
    expect(found()).toEqual({ related: 1, hasRoom: true });
    await press(button('Done'));
    expect(found()).toEqual({ related: 1, hasRoom: false });
    await press(button('Edit note'));
    expect(found()).toEqual({ related: 1, hasRoom: false });
  });

  it('writes what is said where the cursor is, and stops listening with Done', async () => {
    let speech!: Speech;
    class Speech {
      onstart?: () => void;
      onresult?: (event: object) => void;
      stop = vi.fn();
      constructor() { speech = this; }
      get processLocally() { return true; }
      set processLocally(_on: boolean) { /* It always does. */ }
      start() { this.onstart?.(); }
      abort() { /* Nothing runs. */ }
      hear(transcript: string, isFinal: boolean) {
        this.onresult?.({ resultIndex: 0, results: [{ isFinal, length: 1, 0: { transcript } }] });
      }
    }
    vi.stubGlobal('SpeechRecognition', Speech);
    await open([note('1', 'Trip', { html: '<p>Pack the tent</p><p>Last</p>' })]);
    await press(row('Trip'));
    await press(button('Edit note'));
    await cursorBehind('tent');
    await press(button('Dictate'));
    expect(document.querySelector('.note-voice')?.textContent).toContain('Listening…');
    await act(async () => speech.hear('and the', false));
    expect(document.querySelector('.note-voice')?.textContent).toBe('and the');
    await act(async () => speech.hear('and the map', true));
    expect(stored()[0].html).toBe('<p>Pack the tent And the map</p><p>Last</p>');
    expect(button('Stop').getAttribute('aria-pressed')).toBe('true');
    await press(button('Done'));
    expect(speech.stop).toHaveBeenCalled();
    expect(document.querySelector('.note-voice')).toBeNull();
  });

  it('says why it cannot listen, and only until somebody is done', async () => {
    await open([note('1', 'Trip')]);
    await press(row('Trip'));
    await press(button('Edit note'));
    await press(button('Dictate'));
    expect(document.querySelector('.note-voice')?.textContent).toContain('On-device dictation is unavailable here.');
    await press(button('Done'));
    expect(document.querySelector('.note-voice')).toBeNull();
  });
});
