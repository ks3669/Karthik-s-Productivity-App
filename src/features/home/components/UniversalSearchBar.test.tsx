// @vitest-environment jsdom
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeNoteToOpen, consumePendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { setBgeOptIn } from '../../../core/ml/optIn';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import type { AppView } from '../../../core/theme/ThemeContext';
import { theWord } from '../../../core/ui/useSay';
import { homeLine, type HomeLine } from '../homeLine';
import { UniversalSearchBar } from './UniversalSearchBar';

const runtime = vi.hoisted(() => ({
  available: vi.fn<() => Promise<boolean>>(),
  warmup: vi.fn<() => Promise<void>>()
}));
vi.mock('../../../core/ml/embeddings', async (original) => ({
  ...(await original<typeof import('../../../core/ml/embeddings')>()),
  searchRuntimeAvailable: runtime.available,
  warmupBgeModel: runtime.warmup
}));

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The one behind "Yes, make 5,000". */
const onAddMany = vi.fn<(lines: readonly string[]) => Promise<boolean>>();

/** The notes of somebody who has deleted the starter ones. */
function noNotes() {
  window.localStorage.setItem(STORAGE_KEYS.NOTES, '[]');
  window.localStorage.setItem(STORAGE_KEYS.NOTES_SEED_VERSION, 'done');
}

describe('UniversalSearchBar', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    setActiveUserScopeId(null);
    document.body.innerHTML = '';
    runtime.available.mockReset().mockResolvedValue(false);
    runtime.warmup.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    setBgeOptIn(false);
    window.localStorage.clear();
    setActiveUserScopeId(null);
    document.body.innerHTML = '';
  });

  it('finds starter reminders & sub-tasks immediately before Reminders is modified, and navigates on click', async () => {
    const onNavigate = vi.fn<(view: AppView) => void>();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<UniversalSearchBar reminders={[]} onNavigate={onNavigate} onAdd={vi.fn()} onAddMany={onAddMany} />);
    });

    const input = host.querySelector<HTMLInputElement>('input[role="searchbox"]');
    expect(input).not.toBeNull();

    await act(async () => {
      setInputValue(input!, 'sprint');
    });

    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.universal-result-btn'));
    expect(buttons.some((b) => b.textContent?.includes('Plan your daily workflow'))).toBe(true);
    expect(buttons.some((b) => b.textContent?.includes('Step: Run a 25m sprint in Focus Timer'))).toBe(
      true
    );

    const remButton = buttons.find((b) => b.textContent?.includes('Plan your daily workflow'));
    expect(remButton).toBeDefined();

    await act(async () => {
      remButton!.click();
    });

    expect(onNavigate).toHaveBeenCalledWith('reminder');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'starter_rem_1' });

    act(() => {
      root.unmount();
    });
  });

  it('searches stored user reminders including partial substrings and respects empty saved lists', async () => {
    window.localStorage.setItem(
      STORAGE_KEYS.REMINDERS,
      JSON.stringify([
        {
          id: 'custom-rem-1',
          title: 'Pick up prescription refills',
          tag: 'Urgent',
          completed: false,
          schedule: null,
          subReminders: []
        }
      ])
    );

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<UniversalSearchBar reminders={[]} onNavigate={vi.fn()} onAdd={vi.fn()} onAddMany={onAddMany} />);
    });

    const input = host.querySelector<HTMLInputElement>('input[role="searchbox"]')!;

    await act(async () => {
      setInputValue(input, 'scrip');
    });

    expect(host.textContent).toContain('Pick up prescription refills');
    expect(host.textContent).not.toContain('Plan your daily workflow');

    // Explicitly clearing all saved reminders keeps them cleared (does not resurrect defaults)
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([]));
    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:reminders-updated'));
      await new Promise((r) => setTimeout(r, 20));
    });

    // The starter notes still match, so only the group of the reminders is empty.
    expect(host.querySelector('[aria-label="Reminders (0)"]')!.textContent).toBe('');
    expect(host.textContent).not.toContain('Plan your daily workflow');

    noNotes();
    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:notes-updated'));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(host.textContent).toContain('No matching notes or reminders for “scrip”');

    act(() => {
      root.unmount();
    });
  });

  it.each([
    { name: 'off', optedIn: false, runtime: async () => true, smart: false },
    { name: 'enabled but not downloaded', optedIn: true, runtime: async () => false, smart: false },
    { name: 'enabled but unreadable', optedIn: true, runtime: async () => { throw new Error('blocked'); }, smart: false },
    { name: 'ready', optedIn: true, runtime: async () => true, smart: true }
  ])('only advertises Smart search when the on-device model is usable: $name', async (example) => {
    setBgeOptIn(example.optedIn);
    runtime.available.mockImplementation(example.runtime);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<UniversalSearchBar reminders={[]} onNavigate={vi.fn()} onAdd={vi.fn()} onAddMany={onAddMany} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const input = host.querySelector<HTMLInputElement>('input[role="searchbox"]')!;
    const badge = host.querySelector('.universal-search-hint')!;
    // Without a usable model the badge is the way to turn it on, never a claim that it works.
    expect(badge.textContent).toBe(example.smart ? 'Smart search' : 'Turn on smart search');
    expect(badge.tagName).toBe(example.smart ? 'SPAN' : 'BUTTON');
    expect(input.placeholder.includes('by meaning')).toBe(example.smart);
    expect(input.getAttribute('aria-label')).toContain(example.smart ? 'Smart search' : 'Search notes');

    // Turning the feature off updates the open page.
    await act(async () => setBgeOptIn(false));
    expect(host.querySelector('.universal-search-hint')!.textContent).toBe('Turn on smart search');
    expect(runtime.warmup).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('turns smart search on from the results without leaving Home, and offers a retry after a failure', async () => {
    const onNavigate = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<UniversalSearchBar reminders={[]} onNavigate={onNavigate} onAdd={vi.fn()} onAddMany={onAddMany} />));
    await act(async () => setInputValue(host.querySelector('input')!, 'teeth'));
    const action = () => host.querySelector<HTMLButtonElement>('.smart-search-status-btn');
    expect(action()!.textContent).toBe('Turn on smart search');
    expect(host.querySelector('.smart-search-status')!.textContent).toContain('26 MB');
    expect(runtime.warmup).not.toHaveBeenCalled();

    runtime.warmup.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { action()!.click(); await new Promise((r) => setTimeout(r, 20)); });
    expect(action()!.textContent).toBe('Try again');

    runtime.available.mockResolvedValue(true);
    runtime.warmup.mockImplementationOnce(async () => setBgeOptIn(true));
    await act(async () => { action()!.click(); await new Promise((r) => setTimeout(r, 20)); });
    expect(action()).toBeNull();
    expect(host.querySelector('.smart-search-status')!.textContent).toContain('Still reading your notes');
    expect(host.querySelector('input')!.value).toBe('teeth');
    expect(onNavigate).not.toHaveBeenCalled();
    act(() => root.unmount());
  });
});

describe('the white line, with the keyboard and for adding', () => {
  const saved = (id: string, title: string) => ({ id, title, tag: 'General', completed: false, schedule: null, subReminders: [] });
  const onAdd = vi.fn<(words: string) => Promise<boolean>>();
  const onNavigate = vi.fn();
  let root: Root;
  let host: HTMLElement;

  const input = () => host.querySelector('input')!;
  const lines = () => [...host.querySelectorAll('.universal-result-btn .found-title')].map((line) => line.textContent);
  const lit = () => host.querySelector('.universal-result-btn.is-active .found-title')?.textContent;
  const isOpen = () => host.querySelector('.universal-search-results')!.classList.contains('is-on');
  const type = (words: string) => act(async () => setInputValue(input(), words));
  const key = (name: string, more: KeyboardEventInit = {}) =>
    act(async () => void input().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more })));

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 9, 40) });
    window.localStorage.clear();
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([saved('a', 'Call the plumber'), saved('b', 'Call mom')]));
    noNotes();
    runtime.available.mockResolvedValue(false);
    onAdd.mockReset().mockResolvedValue(true);
    onNavigate.mockReset();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(<UniversalSearchBar reminders={[]} onNavigate={onNavigate} onAdd={onAdd} onAddMany={onAddMany} />));
    await act(async () => input().focus());
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    consumePendingHighlightTarget('reminder');
    window.localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('goes through all lines with the arrow keys, round and round, and Enter opens the lit one', async () => {
    await type('call');
    expect(lines()).toHaveLength(4);
    expect(lines().slice(2)).toEqual(['Remind me: Call', 'Write it as a note']);
    const seen = [lit()];
    for (let i = 0; i < 4; i += 1) {
      await key('ArrowDown');
      seen.push(lit());
    }
    expect(seen).toEqual([...lines(), lines()[0]]);
    await key('ArrowUp');
    expect(lit()).toBe('Write it as a note');
    await key('ArrowUp');
    expect(lit()).toBe('Remind me: Call');
    // A screen reader hears which one it is, and when.
    expect(host.querySelector('.sr-only[role="status"]')!.textContent).toBe('Remind me: Call, Today');

    await key('ArrowUp');
    const id = lit() === 'Call mom' ? 'b' : 'a';
    await key('Enter');
    expect(onNavigate).toHaveBeenCalledWith('reminder');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id });
    expect(onAdd).not.toHaveBeenCalled();
    expect(input().value).toBe('');
  });

  it('starts at the top again with other words', async () => {
    await type('call');
    await key('ArrowDown');
    await key('ArrowDown');
    const list = host.querySelector('.universal-search-results')!;
    list.scrollTop = 90;
    await type('call m');
    expect(lit()).toBe(lines()[0]);
    expect(list.scrollTop, 'and it is in sight').toBe(0);
  });

  it('puts adding first when a day was typed, says what it understood, and adds it once', async () => {
    await type('Call Sam Friday 3pm');
    expect(lines()[0]).toBe('Remind me: Call Sam');
    expect(host.querySelector('.universal-result-btn.is-active')!.textContent).toContain('Friday, 3:00 PM');

    let done = (_: boolean) => {};
    onAdd.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await key('Enter', { repeat: true });
    expect(onAdd).not.toHaveBeenCalled();
    await key('Enter');
    await key('Enter');
    expect(onAdd.mock.calls).toEqual([['Call Sam Friday 3pm']]);
    expect(input().value).toBe('Call Sam Friday 3pm');
    await act(async () => done(true));
    expect(input().value).toBe('');
    expect(isOpen()).toBe(false);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('adds the first task of somebody new, whose examples have its words somewhere', async () => {
    await act(async () => root.unmount());
    window.localStorage.clear();
    root = createRoot(host);
    await act(async () => root.render(<UniversalSearchBar reminders={[]} onNavigate={onNavigate} onAdd={onAdd} onAddMany={onAddMany} />));
    for (const words of ['Buy milk', 'Pay rent', 'Water the plants', 'Practice guitar', 'Call mom']) {
      await type(words);
      expect(lines().length, words).toBeGreaterThan(2);
      expect(lit()).toBe(`Remind me: ${words}`);
      expect(lines()[0]).toBe(lit());
    }
    await key('Enter');
    expect(onAdd.mock.calls).toEqual([['Call mom']]);
    expect(onNavigate).not.toHaveBeenCalled();
    await type('jazz guitar');
    expect(lit()).toBe('Jazz Guitar Voicings & Modal Colors');
  });

  /** Somebody who has written a lot already. */
  const has = (reminders: object[], notes: Array<{ id: string; title: string; html: string }>) => act(async () => {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes.map((note) => ({ ...note, createdAt: 1, updatedAt: 1 }))));
    window.dispatchEvent(new CustomEvent('playground:reminders-updated'));
    window.dispatchEvent(new CustomEvent('playground:notes-updated'));
  });

  it.each([
    // Some of the words are in a reminder, and words like them in a note.
    'Book flights Friday', 'Feed the cat Friday',
    // Only a slip away from "Call Tom", which is for tomorrow.
    'Call Tim tomorrow',
    // It is ticked already, so this is a new one.
    'Buy milk',
    // Deep inside a note, as words of their own and inside of other words.
    'Clean the kitchen', 'Fix the light',
    'Jazz gitar'
  ])('adds "%s", because nothing is called that', async (words) => {
    await has([
      saved('a', 'Book train tickets home'), saved('b', 'Finish the slides for Monday'), { ...saved('d', 'Buy milk'), completed: true },
      { ...saved('c', 'Call Tom'), schedule: { date: '2026-12-24', time: '10:00', repeat: 'none' } }
    ], [
      { id: 'n1', title: 'Weekend trip', html: '<p>Two nights by the lake from Friday on. We can cook there, so we need only one evening out.</p>' },
      { id: 'n2', title: 'House', html: '<p>The roof was fixed before the sunlight came in. On Sundays we clean the kitchen.</p>' },
      { id: 'n3', title: 'Jazz Guitar Voicings', html: '<p>Chords</p>' }
    ]);
    await type(words);
    expect(lines().length, 'Something was found').toBeGreaterThan(2);
    expect(lines()[0]).toBe(`Remind me: ${words.replace(/ (Friday|tomorrow)$/, '')}`);
    expect(lit()).toBe(lines()[0]);
    await key('Enter');
    expect(onAdd.mock.calls).toEqual([[words]]);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('opens what is called that, also with one word', async () => {
    await has([saved('a', 'Call the dentist'), saved('b', 'Buy milk and bread')], [{ id: 'n', title: 'Tea', html: '<p>With milk</p>' }]);
    for (const words of ['milk', 'bre', 'buy milk']) {
      await type(words);
      expect([lines()[0], lit()], words).toEqual(['Buy milk and bread', 'Buy milk and bread']);
      expect(host.querySelector('.found-nothing'), 'It is not said that nothing was found').toBeNull();
    }
    await key('Enter');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'b' });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('puts a note that is called that above the reminders with some of the words', async () => {
    await has([saved('a', 'Call the plumber'), saved('b', 'Call mom')], [{ id: 'n', title: 'Mom’s soup recipe', html: '<p>Carrots</p>' }]);
    await type('soup recipe mom');
    expect(lines()).toEqual(['Mom’s soup recipe', 'Call mom', 'Remind me: Soup recipe mom', 'Write it as a note']);
    expect(lit()).toBe('Mom’s soup recipe');
    // The picture says what it is, but only to the eyes.
    expect(host.querySelector('.is-active')!.closest('[role="group"]')!.getAttribute('aria-label')).toBe('Note');
    // The arrow keys go on from there.
    await key('ArrowDown');
    expect(lit()).toBe('Call mom');
    await key('ArrowUp');
    await key('Enter');
    expect(consumePendingHighlightTarget('notes')).toEqual({ id: 'n' });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('still does the first line after a finger has moved the list. Only a mouse chooses by moving', async () => {
    const move = (pointerType: string, line: number) => act(async () => void host.querySelectorAll('.universal-result-btn')[line]
      .dispatchEvent(new window.PointerEvent('pointermove', { pointerType, bubbles: true })));
    await type('Call Sam');
    expect(lines()).toHaveLength(4);
    await move('mouse', 1);
    expect(lit()).toBe(lines()[1]);
    await move('mouse', 0);
    await move('touch', 1);
    expect(lit()).toBe('Remind me: Call Sam');
    await key('Enter');
    expect(onAdd.mock.calls).toEqual([['Call Sam']]);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('keeps the words when they could not be saved, and tries again', async () => {
    onAdd.mockResolvedValue(false);
    await type('Buy stamps tomorrow');
    await key('Enter');
    expect(input().value).toBe('Buy stamps tomorrow');
    expect(isOpen()).toBe(true);
    onAdd.mockResolvedValue(true);
    await key('Enter');
    expect(onAdd).toHaveBeenCalledTimes(2);
    expect(input().value).toBe('');
  });

  it('leaves alone what was typed while the words before were being saved', async () => {
    let done = (_: boolean) => {};
    onAdd.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await type('Buy stamps tomorrow');
    await key('Enter');
    await type('Wash windows');
    await act(async () => done(true));
    expect(input().value).toBe('Wash windows');
    onAdd.mockResolvedValue(true);
    await key('Enter');
    expect(onAdd).toHaveBeenLastCalledWith('Wash windows');
  });

  it('keeps only what was typed on while the words before were being saved', async () => {
    let done = (_: boolean) => {};
    onAdd.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await type('Buy stamps');
    await key('Enter');
    await type('Buy stampsWash win');
    await act(async () => done(true));
    expect(input().value).toBe('Wash win');
  });

  it('gives the words back when what was added is taken back', async () => {
    const show = (takenBack: { words: string } | null) => act(async () =>
      root.render(<UniversalSearchBar reminders={[]} onNavigate={onNavigate} onAdd={onAdd} onAddMany={onAddMany} takenBack={takenBack} />));
    await type('2 tickets for Mia tomorrow');
    await key('Enter');
    expect(input().value).toBe('');
    await show({ words: '2 tickets for Mia tomorrow' });
    expect(input().value).toBe('2 tickets for Mia tomorrow');
    // It can be added once more, and taken back once more.
    await key('Enter');
    expect(onAdd).toHaveBeenCalledTimes(2);
    expect(input().value).toBe('');
    await show({ words: '2 tickets for Mia tomorrow' });
    expect(input().value).toBe('2 tickets for Mia tomorrow');
    // The next words are not thrown away for the ones before.
    await type('Wash windows');
    await show({ words: 'Something else' });
    expect(input().value).toBe('Wash windows');
  });

  it('does not take the Enter that ends a word written with an input method', async () => {
    await type('Buy stamps tomorrow');
    await key('Enter', { isComposing: true });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('empties with Escape or the cross, and leaves the line with a second Escape', async () => {
    await type('call');
    await key('Escape');
    expect([input().value, isOpen(), document.activeElement]).toEqual(['', false, input()]);
    await type('call');
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!.click());
    expect([input().value, isOpen(), document.activeElement]).toEqual(['', false, input()]);
    await key('Escape');
    expect(document.activeElement).not.toBe(input());
  });

  it('closes when the keyboard goes somewhere else, and opens with the same words', async () => {
    const elsewhere = document.body.appendChild(document.createElement('button'));
    await type('call');
    await act(async () => elsewhere.focus());
    expect([isOpen(), input().value]).toEqual([false, 'call']);
    await act(async () => input().focus());
    expect([isOpen(), lines().length]).toEqual([true, 4]);
    elsewhere.remove();
  });

  describe('while another page is open', () => {
    let typed: HomeLine;
    const leave = () => act(async () => root.unmount());
    const comeBack = async () => {
      root = createRoot(host);
      await act(async () => root.render(<UniversalSearchBar reminders={[]} onNavigate={onNavigate} onAdd={onAdd} onAddMany={onAddMany} typed={typed} />));
    };
    beforeEach(async () => {
      typed = homeLine();
      await leave();
      await comeBack();
    });
    afterEach(() => setActiveUserScopeId(null));

    it('keeps the half-typed sentence, closed, and for nobody else', async () => {
      await type('Buy stamps and');
      await leave();
      await comeBack();
      expect([input().value, isOpen()]).toEqual(['Buy stamps and', false]);
      // The storage changes to the next account a little earlier than the page.
      await leave();
      setActiveUserScopeId('somebody-else');
      await comeBack();
      expect(input().value).toBe('');
      expect(typed.read()).toBe('');
      expect(document.documentElement.innerHTML + JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('stamps');
    });

    it('is empty again after a hit was opened, or the words were taken away', async () => {
      for (const use of ['Enter', 'Escape']) {
        await type('Call mom');
        expect(lit()).toBe('Call mom');
        await key(use);
        await leave();
        await comeBack();
        expect(input().value, use).toBe('');
      }
      expect(onNavigate.mock.calls).toEqual([['reminder']]);
    });

    it.each([['Buy stamps', '', true], ['Buy stamps', 'Buy stamps', false], ['Buy stamps and glue', 'and glue', true]])(
      'saves on while somebody is away, then "%s" leaves "%s"', async (there, rest, isSaved) => {
        let done = (_: boolean) => {};
        onAdd.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
        await type('Buy stamps');
        await key('Enter');
        await leave();
        await comeBack();
        if (there !== 'Buy stamps') await type(there);
        await act(async () => done(isSaved));
        expect(input().value).toBe(rest);
      });
  });

  describe('starting a note', () => {
    const savedNotes = () => localStore.get<Array<{ id: string; title: string }>>(STORAGE_KEYS.NOTES, []);
    /** The last line is one step up from the first. */
    const choose = async (words: string) => {
      await type(words);
      await key('ArrowUp');
      expect(lit()).toBe('Write it as a note');
    };
    const passTime = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });

    afterEach(() => {
      vi.restoreAllMocks();
      consumeNoteToOpen(() => true);
      theWord.clear();
    });

    it('saves one with the words as its title, once, and goes to Notes, where it opens', async () => {
      await choose('call the plumber');
      await key('Enter');
      await key('Enter');
      await passTime();
      const notes = await savedNotes();
      expect(notes.map(({ title }) => title)).toEqual(['Call the plumber']);
      expect(onNavigate.mock.calls).toEqual([['notes']]);
      expect(consumeNoteToOpen(() => true)).toEqual({ id: notes[0].id, isWriting: true });
      expect(onAdd).not.toHaveBeenCalled();
    });

    it.each([
      ['the storage refuses it', () => Promise.reject(new Error('The storage is full.'))],
      ['nothing was kept', () => Promise.resolve()]
    ])('keeps the words when %s, says so, and tries again', async (_, change) => {
      const storage = vi.spyOn(localStore, 'change').mockImplementation(change);
      await choose('call the plumber');
      await key('Enter');
      await passTime();
      expect([input().value, isOpen(), lit()]).toEqual(['call the plumber', true, 'Write it as a note']);
      expect(theWord.now()?.words).toBe('That was not saved. Your words are still here');
      expect(onNavigate).not.toHaveBeenCalled();
      storage.mockRestore();
      await key('Enter');
      await passTime();
      expect(onNavigate.mock.calls).toEqual([['notes']]);
    });

    it('does not call somebody back who went to another page while it was being saved', async () => {
      let save = () => {};
      const { change } = localStore;
      vi.spyOn(localStore, 'change').mockImplementation(async (...what) => {
        await new Promise<void>((done) => { save = done; });
        return change.apply(localStore, what);
      });
      await choose('call the plumber');
      await key('Enter');
      await passTime();
      await act(async () => root.unmount());
      save();
      await passTime();
      expect((await savedNotes()).map(({ title }) => title)).toEqual(['Call the plumber']);
      expect(onNavigate).not.toHaveBeenCalled();
    });
  });
});
