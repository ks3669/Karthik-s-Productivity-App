// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askToOpenNote, setPendingHighlightTarget, startNote } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { setActiveUserScopeId } from '../../core/storage/scope';
import {
  all, button, field, goElsewhere, hidePage, note, noteTitle, open, openBin, press, row, said, setUp, showPage, stored, tearDown, titles, type, wait
} from './testPage';

vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const storedTitles = () => stored().map(({ title }) => title);

beforeEach(() => setUp());
afterEach(tearDown);

describe('the list', () => {
  it('shows a note with its text, when it was made and how long it is, and opens it with a press', async () => {
    const lastYear = new Date().getFullYear() - 1;
    await open([note('1', 'Trip', { createdAt: new Date(lastYear, 4, 3).getTime() }), note('2', ' ')]);
    expect(row('Trip').querySelector('.note-library-summary')?.textContent).toBe('Text of Trip');
    expect(row('Trip').querySelector('.note-facts')?.textContent).toBe(`Created May 3, ${lastYear} · 3\u00a0words`);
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
    expect(storedTitles()).toEqual(['Call the landlord', 'Trip']);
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
    expect(storedTitles()).toEqual(['Trip']);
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
    await openBin();
    await press(button('Put it back: Soup'));
    await wait();
    expect(said()).toContain('Put back: Soup');
    await press(button('Show it'));
    await wait(300);
    expect(row('Soup').classList).toContain('just-found');
  });

  it('reaches the bin from the menu, also while a note is open, and leads back into that note', async () => {
    const binInMenu = async () => {
      await press(button('More'));
      return all('.menu-item').find((item) => item.textContent?.startsWith('Recycle Bin'));
    };
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(button('Delete note: Soup'));
    const fromList = await binInMenu();
    expect(fromList?.textContent).toBe('Recycle Bin1');
    await press(fromList);
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Trip']);

    await press(row('Trip'));
    await press(await binInMenu());
    expect(button('Put it back: Soup')).toBeTruthy();
    await press(button('Back to Notes'));
    expect(button('Edit note')).toBeTruthy();

    // Whoever was writing goes on writing.
    await press(button('Edit note'));
    await press(await binInMenu());
    await press(button('Back to Notes'));
    expect(noteTitle()?.value).toBe('Trip');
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
    expect(document.activeElement).toBe(button('Pin note: Trip'));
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

    await openBin();
    await find('1');
    expect(row('Trip').classList).toContain('just-found');

    await press(row('Trip'));
    await find('2');
    expect(row('Soup').classList).toContain('just-found');
  });

  it('opens the month it is folded into, and no month for a note that is not', async () => {
    const day = 86_400_000;
    await open(Array.from({ length: 20 }, (_, at) => note(`${at}`, `Note ${at}.`, { updatedAt: Date.now() - at * 40 * day })));
    const opened = () => all('.note-fold-line[aria-expanded=true]').length;
    await find('3');
    expect(row('Note 3.').classList).toContain('just-found');
    expect(opened()).toBe(0);
    expect(row('Note 18.')).toBeUndefined();
    await find('18');
    expect(row('Note 18.').classList).toContain('just-found');
    expect(opened()).toBe(1);
  });

  it('is the only one that is lit when another note was open', async () => {
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(row('Trip'));
    await act(async () => setPendingHighlightTarget('notes', '2'));
    expect(row('Trip').classList).not.toContain('just-found');
    await wait(300);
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
    await openBin();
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

describe('a note that Home asks for', () => {
  const isOpen = () => Boolean(document.querySelector('.note-sheet'));

  it('opens to read, and the way back leads to it in the list', async () => {
    askToOpenNote('2');
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    expect(document.querySelector('.note-title')?.textContent).toBe('Soup');
    expect(button('Edit note')).toBeTruthy();
    await press(button('Back to Notes'));
    expect(row('Soup').classList).toContain('just-found');
  });

  it('is brought into sight on the way back, because nobody has seen the list yet', async () => {
    document.querySelector('body > div')!.className = 'ws-stage-body';
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.matches('.note-library-title') ? new DOMRect(0, 900, 200, 20) : new DOMRect(0, 0, 800, 600);
    });
    const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
    const isBroughtIn = () => shown.mock.contexts.includes(row('Soup').querySelector('.note-library-title')!);

    askToOpenNote('2');
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await press(button('Back to Notes'));
    expect(isBroughtIn()).toBe(true);

    // Opened from the list, it leaves the list where it was.
    shown.mockClear();
    await press(row('Soup'));
    await press(button('Back to Notes'));
    expect(isBroughtIn()).toBe(false);
  });

  it('opens nothing when it was deleted meanwhile or belongs to somebody else, also when it comes back later', async () => {
    askToOpenNote('2');
    await open([note('1', 'Trip')]);
    expect(isOpen()).toBe(false);
    expect(titles()).toEqual(['Trip']);

    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 16_000);
    await localStore.set(STORAGE_KEYS.NOTES, [note('1', 'Trip'), note('2', 'Soup')]);
    await act(async () => window.dispatchEvent(new CustomEvent('playground:notes-updated', { detail: { external: true } })));
    await wait();
    expect(titles()).toEqual(['Trip', 'Soup']);
    expect(isOpen()).toBe(false);
  });

  it('is the only one that opens: a search or a link shows a note in the list, as before', async () => {
    setPendingHighlightTarget('notes', '2');
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await wait(300);
    expect(isOpen()).toBe(false);
    expect(row('Soup').classList).toContain('just-found');
  });
});

describe('a note that was started on Home', () => {
  it('opens with its title, ready to write in, and stands in the list after that', async () => {
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify([note('1', 'Trip')]));
    await startNote('call the plumber');
    await open(stored());
    expect(noteTitle()?.value).toBe('Call the plumber');
    expect(document.activeElement).toBe(document.querySelector('.ProseMirror'));
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Call the plumber', 'Trip']);
  });

  it('opens also when Notes is on the screen already, and only once', async () => {
    await open([note('1', 'Trip')]);
    await openBin();
    await act(async () => void (await startNote('call the plumber')));
    await wait();
    expect(noteTitle()?.value).toBe('Call the plumber');
    await press(button('Back to Notes'));
    await press(button('Pin note: Trip'));
    expect(titles()).toEqual(['Trip', 'Call the plumber']);
  });
});

describe('words in the white line, when somebody leaves', () => {
  const line = () => field('Write a note');
  const isOpen = () => Boolean(document.querySelector('.note-sheet'));
  const closePage = () => void window.dispatchEvent(new Event('pagehide'));
  /** Where the next letter goes. */
  const cursor = () => {
    const at = document.activeElement as HTMLTextAreaElement;
    return { isInTitle: at === noteTitle(), before: at.value?.slice(0, at.selectionStart), after: at.value?.slice(at.selectionEnd) };
  };
  const everything = () => JSON.stringify({ ...localStorage });

  it('are a note, and whoever comes back to Notes goes on where they were', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'call the ');
    await goElsewhere();
    expect(storedTitles()).toEqual(['Call the ', 'Trip']);

    await open(stored());
    expect(noteTitle()?.value).toBe('Call the ');
    expect(cursor()).toEqual({ isInTitle: true, before: 'Call the ', after: '' });
    await type(noteTitle()!, 'Call the landlord');
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Call the landlord', 'Trip']);
    expect(line().value).toBe('');

    // That was once. The next time there is the list.
    await goElsewhere();
    await open(stored());
    expect(isOpen()).toBe(false);
    expect(storedTitles()).toEqual(['Call the landlord', 'Trip']);
  });

  it.each([
    ['another tab is in front', () => hidePage()],
    ['the page is closed', () => closePage()],
    ['a phone closes the page right after hiding it', () => { hidePage(); closePage(); }],
    ['the page is hidden twice', () => { hidePage(); showPage(); hidePage(); }]
  ])('are a note at once and only once when %s, and it is open', async (_, leave) => {
    // The storage sends what is new in the same moment. It listens since the app has started.
    const send = vi.fn(storedTitles);
    document.addEventListener('visibilitychange', send, { once: true });
    window.addEventListener('pagehide', send, { once: true });
    await open([note('1', 'Trip'), note('2', 'Soup')]);
    await type(field('Search notes'), 'trip');
    await type(line(), 'half a tho');
    await act(async () => {
      leave();
      // The browser may stop this page right after its goodbye.
      expect(storedTitles()).toEqual(['Half a tho', 'Trip', 'Soup']);
    });
    expect(send).toHaveNthReturnedWith(1, ['Half a tho', 'Trip', 'Soup']);
    await act(async () => showPage());
    await wait();
    expect(cursor()).toEqual({ isInTitle: true, before: 'Half a tho', after: '' });
    await act(async () => hidePage());
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Half a tho', 'Trip', 'Soup']);
    expect(line().value).toBe('');
  });

  it('are kept in the moment in which a vault locks, and are open after it was opened again', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await act(async () => {
      window.dispatchEvent(new Event('playground:before-vault-lock'));
      expect(storedTitles()).toEqual(['Half a tho', 'Trip']);
      // In the same moment the page that asks for the passphrase takes its place.
      void goElsewhere();
    });
    await open(stored());
    expect(noteTitle()?.value).toBe('Half a tho');
    expect(storedTitles()).toEqual(['Half a tho', 'Trip']);
  });

  it.each([
    ['Enter comes first', (enter: () => void) => { enter(); hidePage(); }],
    ['Enter comes second', (enter: () => void) => { hidePage(); enter(); }],
    ['Enter is pressed twice', (enter: () => void) => { enter(); enter(); hidePage(); }]
  ])('are one note when Enter and leaving are one moment and %s', async (_, both) => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await act(async () => both(() => line().form!.requestSubmit()));
    await wait();
    expect(noteTitle()?.value).toBe('Half a tho');
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Half a tho', 'Trip']);
    expect(line().value).toBe('');
  });

  it('are not written once more by a keyboard that ends its word after that', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'かばん');
    const old = line();
    await act(async () => {
      hidePage();
      void type(old, 'かばんを');
    });
    await press(button('Back to Notes'));
    expect(line().value).toBe('');
    await goElsewhere();
    expect(storedTitles()).toEqual(['かばん', 'Trip']);
  });

  it('stay in the line while somebody only presses beside it or looks at another window', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    line().focus();
    await act(async () => {
      line().blur();
      window.dispatchEvent(new Event('blur'));
      showPage();
    });
    expect(line().value).toBe('half a tho');
    expect(storedTitles()).toEqual(['Trip']);
  });

  it('make no note when there are only spaces', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), '   ');
    await act(async () => hidePage());
    await goElsewhere();
    await open(stored());
    expect(isOpen()).toBe(false);
    expect(storedTitles()).toEqual(['Trip']);
  });

  it('stay in the line after Escape, and are a note when somebody leaves', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await act(async () => void line().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(line().value).toBe('half a tho');
    await goElsewhere();
    expect(storedTitles()).toEqual(['Half a tho', 'Trip']);
  });

  it('go into the list, and what is open stays open', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await press(row('Trip'));
    await act(async () => hidePage());
    await act(async () => showPage());
    expect(document.querySelector('.note-title')?.textContent).toBe('Trip');
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['Half a tho', 'Trip']);
    expect(line().value).toBe('');

    await type(line(), 'more');
    await openBin();
    await act(async () => hidePage());
    expect(isOpen()).toBe(false);
    await press(button('Back to Notes'));
    expect(titles()).toEqual(['More', 'Half a tho', 'Trip']);
  });

  it('do not take the keyboard away from a window in front', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-modal="true"><input aria-label="Password" /></div>');
    field('Password').focus();
    await act(async () => hidePage());
    await wait();
    expect(document.activeElement).toBe(field('Password'));
    expect(titles()).toEqual(['Half a tho', 'Trip']);
    expect(line().value).toBe('');
  });

  it('leave the keyboard in a window on top when the note comes late', async () => {
    document.body.insertAdjacentHTML('beforeend', '<dialog open><input aria-label="Password" /></dialog>');
    field('Password').focus();
    askToOpenNote('1', true);
    await open([note('1', 'Trip')]);
    await wait(300);
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(field('Password'));
  });

  it.each([
    ['a note that Home asks for', () => askToOpenNote('1'), () => document.querySelector('.note-title')?.textContent === 'Trip'],
    ['a note that a search leads to', () => setPendingHighlightTarget('notes', '1'), () => row('Trip')?.classList.contains('just-found')]
  ])('do not stand in the way of %s', async (_, ask, isShown) => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await goElsewhere();
    ask();
    await open(stored());
    await wait(300);
    expect(isShown()).toBe(true);
    // And they open nothing later either.
    if (isOpen()) await press(button('Back to Notes'));
    await press(button('Pin note: Trip'));
    expect(isOpen()).toBe(false);
    expect(titles()).toEqual(['Trip', 'Half a tho']);
  });

  it('are gone on with where they end, also through the door on Home', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await goElsewhere();
    askToOpenNote(stored()[0].id, true);
    await open(stored());
    expect(cursor()).toEqual({ isInTitle: true, before: 'Half a tho', after: '' });
  });

  it('go to whoever typed them, before an account is left', async () => {
    setActiveUserScopeId('alice');
    await open([]);
    await type(line(), 'only for alice');
    // Signing out is on the page Settings.
    await goElsewhere();
    expect(storedTitles()).toEqual(['Only for alice']);
    setActiveUserScopeId(null);
    expect(storedTitles()).toEqual([]);
    await open([]);
    expect(isOpen()).toBe(false);
    expect(line().value).toBe('');
  });

  it('wait only for whoever typed them, also when the next account took over all notes of a guest', async () => {
    await open([note('1', 'Trip')]);
    await type(line(), 'half a tho');
    await goElsewhere();
    const work = stored();
    setActiveUserScopeId('alice');
    await localStore.set(STORAGE_KEYS.NOTES, work);
    await open(work);
    expect(titles()).toEqual(['Half a tho', 'Trip']);
    expect(isOpen()).toBe(false);
  });

  it.each([
    ['the page starts anew', goElsewhere],
    ['the page is hidden', () => act(async () => hidePage())],
    ['the page is closed', () => act(async () => closePage())]
  ])('never go to the next person when %s after the account has changed', async (_, leave) => {
    for (const [typedBy, next] of [['alice', null], [null, 'bob'], ['alice', 'bob']]) {
      setActiveUserScopeId(typedBy);
      await open([]);
      await type(line(), 'only for me');
      await act(async () => setActiveUserScopeId(next));
      await leave();
      await wait();
      await goElsewhere();
      expect(everything()).not.toMatch(/only for me/i);
      await open([]);
      expect(isOpen()).toBe(false);
      expect(line().value).toBe('');
      await goElsewhere();
    }
  });
});
