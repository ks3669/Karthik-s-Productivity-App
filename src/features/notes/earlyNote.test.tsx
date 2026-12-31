// @vitest-environment jsdom
import { act } from 'react';
import type { Editor } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Notes on weak wifi: the list is there, and the editor is still on its way or does not arrive at all.
const wifi = vi.hoisted(() => ({ asked: 0, arrives: async () => {}, getsLost: () => {} }));
vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
// The picture of the sea is a file of its own too, and nothing here is about it.
vi.mock('../../core/ui/Shore', () => ({ Shore: () => null }));
vi.mock('../../core/utils/askAgain', () => ({
  askAgain: (load: () => Promise<unknown>) => new Promise((resolve, reject) => {
    wifi.asked += 1;
    wifi.arrives = async () => resolve(await load());
    wifi.getsLost = () => reject(new Error('Lost on the way'));
  })
}));

type Page = typeof import('./testPage');
let page: Page;
let bridge: typeof import('../../core/bridge/playgroundBridge');
const early = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note body"]')!;
const sheet = () => document.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!;
const lost = () => document.querySelector('.editor-lost');
const arrive = async () => {
  await act(() => wifi.arrives());
  await page.wait();
};
/** One letter after the other, where the keyboard is. */
const keys = async (words: string) => {
  for (const letter of words) {
    const field = document.activeElement as HTMLTextAreaElement;
    const [from, to] = [field.selectionStart, field.selectionEnd];
    await page.type(field, field.value.slice(0, from) + letter + field.value.slice(to));
    field.setSelectionRange(from + 1, from + 1);
  }
};
const enter = () => act(async () =>
  void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));

beforeEach(async () => {
  // Every test is a first visit.
  vi.resetModules();
  wifi.asked = 0;
  page = await import('./testPage');
  bridge = await import('../../core/bridge/playgroundBridge');
  await page.setUp({ withEditor: false });
});
afterEach(() => page.tearDown());

describe('Notes before the editor has arrived', () => {
  it('shows the list and asks for the editor once, without waiting for a press', async () => {
    await page.open([page.note('1', 'Trip')]);
    expect([page.titles(), wifi.asked, lost()]).toEqual([['Trip'], 1, null]);
    await page.press(page.row('Trip'));
    expect(wifi.asked).toBe(1);
  });

  it('lets a note be read, and the editor takes its place without a second appearance', async () => {
    const html = '<h1>Packing</h1><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p>Tea</p></div></li></ul>';
    await page.open([page.note('1', 'Trip', { html, updatedAt: 5 })]);
    const before = page.stored();
    await page.press(page.row('Trip'));
    const body = document.querySelector('.note-body')!;
    expect(body.querySelector('h1')?.textContent).toBe('Packing');
    // A tick could not be saved yet, so it does not look as if it was.
    const box = body.querySelector('input')!;
    await page.press(box);
    expect(box.checked).toBe(false);
    await arrive();
    expect(sheet().textContent).toContain('Packing');
    expect([page.all('.note-body').length, page.all('.note-body.fade-in').length]).toEqual([1, 0]);
    expect(page.stored()).toEqual(before);
  });

  it('keeps every letter from the white line over the title to the text, and the editor goes on behind the last one', async () => {
    await page.open([]);
    await page.press(page.button('New note'));
    const title = page.noteTitle()!;
    expect(document.activeElement).toBe(title);
    await keys('Seeds');
    await enter();
    expect(document.activeElement).toBe(early());
    await keys('Peas\n and beans ');
    expect(page.stored()[0]).toMatchObject({ title: 'Seeds', html: '<p>Peas</p><p> and beans </p>' });

    // The keyboard goes straight from one to the other. On a phone it would close in between.
    const moves: unknown[] = [];
    document.addEventListener('focusin', (event) => moves.push([event.target, early()?.isConnected]));
    await arrive();
    expect(moves).toEqual([[sheet(), true]]);
    expect([early(), document.activeElement, page.noteTitle()]).toEqual([null, sheet(), title]);
    await act(async () => void sheet().editor.commands.insertContent('too'));
    expect(page.stored()[0]?.html).toBe('<p>Peas</p><p> and beans too</p>');
  });

  it('keeps the cursor in the middle of the text and in the title', async () => {
    await page.open([page.note('1', 'Trip', { html: '<p>One</p><p>Three</p>' })]);
    await page.press(page.row('Trip'));
    await page.press(page.button('Edit note'));
    expect([document.activeElement, early().selectionStart]).toEqual([early(), 9]);
    early().setSelectionRange(3, 3);
    await arrive();
    await act(async () => void sheet().editor.commands.insertContent(' and two'));
    expect(page.stored()[0]?.html).toBe('<p>One and two</p><p>Three</p>');
  });

  it('leaves the keyboard in the title when somebody writes there as the editor comes', async () => {
    await page.open([]);
    await page.press(page.button('New note'));
    await keys('See');
    await arrive();
    await keys('ds');
    expect([document.activeElement, page.noteTitle()?.value]).toEqual([page.noteTitle(), 'Seeds']);
    await enter();
    expect(document.activeElement).toBe(sheet());
  });

  it('does not come into the middle of a word that is being put together', async () => {
    await page.open([page.note('1', 'Trip', { html: '' })]);
    await page.press(page.row('Trip'));
    await page.press(page.button('Edit note'));
    const field = early();
    const compose = (type: string) => act(async () => void field.dispatchEvent(new CompositionEvent(type, { bubbles: true })));
    await compose('compositionstart');
    await keys('かば');
    await arrive();
    expect([sheet(), early()]).toEqual([null, field]);
    await keys('ん');
    await compose('compositionend');
    expect([sheet().textContent, document.activeElement]).toEqual(['かばん', sheet()]);
    expect(page.stored()[0]?.html).toBe('<p>かばん</p>');
  });

  it('offers a reminder for a line that was written in the plain field', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 9) });
    await page.open([page.note('1', 'Trip', { createdAt: 5 })]);
    await page.press(page.row('Trip'));
    await page.press(page.button('Edit note'));
    await page.type(early(), 'Text of Trip\nCall the dentist tomorrow 3pm');
    await page.press(page.button('Done'));
    expect(page.all('.smart-words').map((one) => one.textContent)).toEqual(['Call the dentistTomorrow, 3:00 PM']);
  });

  it('says that lists and headings have to wait, and then begins to write there', async () => {
    await page.open([page.note('1', 'Trip', { html: '<ul><li><p>Tea</p></li></ul>' })]);
    await page.press(page.row('Trip'));
    await page.press(page.button('Edit note'));
    expect([early(), document.querySelector('.note-saved')?.textContent]).toEqual([null, 'Loading the editor…']);
    await arrive();
    expect([document.activeElement, document.querySelector('.note-saved')?.textContent]).toEqual([sheet(), 'Saved']);
  });

  it('opens a note that was asked for on Home before the list is seen', async () => {
    bridge.askToOpenNote('1');
    await page.open([page.note('1', 'Trip')]);
    expect([page.titles(), document.querySelector('.note-title')?.textContent]).toEqual([[], 'Trip']);
    expect(document.querySelector('.note-body')?.textContent).toBe('Text of Trip');
  });

  it('shows what another device changes meanwhile', async () => {
    await page.open([page.note('1', 'Trip', { html: '<p>Old</p>' })]);
    const { localStore } = await import('../../core/storage/localStore');
    const { STORAGE_KEYS } = await import('../../core/storage/keys');
    await page.press(page.row('Trip'));
    await page.press(page.button('Edit note'));
    await act(() => localStore.change(STORAGE_KEYS.NOTES, { items: page.stored() }, { items: [page.note('1', 'Trip', { html: '<p>New</p>' })] }));
    await act(async () => void window.dispatchEvent(new CustomEvent('playground:notes-updated', { detail: { external: true } })));
    await page.wait();
    expect(early().value).toBe('New');
    await arrive();
    expect(sheet().textContent).toBe('New');
  });
});

describe('an editor that does not arrive', () => {
  it('says so in one line, and the list and plain notes go on working', async () => {
    await page.open([page.note('1', 'Trip')]);
    await act(async () => wifi.getsLost());
    expect(lost()?.textContent).toMatch(/^The editor did not arrive\. You can read your notes and write new ones/);
    await page.press(page.button('New note'));
    await keys('Seeds');
    await enter();
    await keys('Peas');
    expect(lost()?.textContent).toMatch(/You can read and write, only without the tools/);
    await page.press(page.button('Back to Notes'));
    expect(page.titles()).toEqual(['Seeds', 'Trip']);
  });

  it('is asked for again with a press, and the line stays until it is here', async () => {
    await page.open([page.note('1', 'Trip')]);
    await act(async () => wifi.getsLost());
    await page.press(page.button('Try again'));
    expect([wifi.asked, page.button('Trying…')?.getAttribute('aria-disabled')]).toEqual([2, 'true']);
    await page.press(page.button('Trying…'));
    expect(wifi.asked).toBe(2);
    await act(async () => wifi.getsLost());
    await page.press(page.button('Try again'));
    await arrive();
    expect(lost()).toBeNull();
    await page.press(page.row('Trip'));
    expect(sheet().textContent).toBe('Text of Trip');
  });

  it('is asked for again when the connection is back, and when Notes is opened again', async () => {
    await page.open([page.note('1', 'Trip')]);
    await act(async () => wifi.getsLost());
    await act(async () => void window.dispatchEvent(new Event('online')));
    expect(wifi.asked).toBe(2);
    await act(async () => wifi.getsLost());
    await page.goElsewhere();
    await page.open(page.stored());
    expect(wifi.asked).toBe(3);
  });

  it('says of a note with a list that it can only be read', async () => {
    await page.open([page.note('1', 'Trip', { html: '<ul><li><p>Tea</p></li></ul>' })]);
    await act(async () => wifi.getsLost());
    await page.press(page.row('Trip'));
    await page.press(page.button('Edit note'));
    expect([early(), lost()?.textContent, document.querySelector('.note-saved')]).toEqual([null, expect.stringContaining('can only be read'), null]);
    // Its title can be changed all the same.
    await page.type(page.noteTitle()!, 'Journey');
    expect(page.stored()[0]?.title).toBe('Journey');
  });
});
