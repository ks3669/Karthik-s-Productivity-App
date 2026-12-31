// @vitest-environment jsdom
import type { Editor } from '@tiptap/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson, setActiveUserScopeId } from '../../core/storage/scope';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { all, button, note, noteTitle, open, press, row, said, setUp, stored, tearDown, type, wait } from './testPage';

vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const reminders = () => getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
const editor = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
const box = (words: string) =>
  `<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>${words}</p></div></li></ul>`;
/** Adds lines at the end of the note, as if they were typed. */
const write = (html: string) => act(async () => void editor().commands.insertContentAt(editor().state.doc.content.size, html));
/** What waits below the note, word by word. */
const waiting = () => all('.smart-line').map((line) => [
  line.querySelector('.smart-title')?.textContent, line.querySelector('.smart-when')?.textContent, line.querySelector('.smart-yes')?.textContent
].filter(Boolean).join(' | '));
const yes = (title: string) => all('.smart-line').find((line) => line.textContent?.includes(title))!.querySelector<HTMLElement>('.smart-yes')!;
const no = (title: string) => button(`Not a reminder: ${title}`);
const question = () => document.querySelector('.smart-question.is-on .found-asks')?.textContent;

const LAST_WEEK = new Date(2026, 11, 16, 9).getTime();
const week = (html = '<p>Milk and bread</p>', more = {}) => note('1', 'Week', { html, createdAt: LAST_WEEK, updatedAt: LAST_WEEK, ...more });

async function openWeek(html?: string, saved: Array<Partial<ReminderItem>> = []) {
  await localStore.set(STORAGE_KEYS.REMINDERS, saved);
  await open([week(html)]);
  await press(row('Week'));
  await wait();
}
/** Writes and is done with it. Then the lines are read at once. */
async function writeAndRead(html: string) {
  if (!noteTitle()) await press(button('Edit note'));
  await write(html);
  await press(button('Done'));
  await wait();
}

beforeEach(async () => {
  await setUp();
  // A Wednesday. No note is remembered from the test before.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 9) });
  setActiveUserScopeId('somebody');
  setActiveUserScopeId(null);
});
afterEach(tearDown);

describe('Smart add: reminders that a note offers', () => {
  it('waits for a pause, says what it read, and makes the reminder with one press', async () => {
    await openWeek();
    const keys = Object.keys(localStorage).sort();
    await press(button('Edit note'));
    await write('<p>Call the dentist tomorrow 3pm</p>');
    await wait(300);
    expect(waiting(), 'Nobody is disturbed while they write').toEqual([]);
    await wait(1900);
    expect(document.querySelector('.smart-add h2')?.textContent).toBe('Smart add');
    expect(document.querySelector('.smart-add h2 .ai .ai-stars')).not.toBeNull();
    expect(waiting()).toEqual(['Call the dentist | Tomorrow, 3:00 PM | Add']);
    expect(reminders(), 'Nothing is made before that').toEqual([]);

    await press(yes('Call the dentist'));
    await wait();
    expect(reminders()).toMatchObject([
      { title: 'Call the dentist', schedule: { date: '2026-12-24', time: '15:00' }, sourceNoteId: '1', sourceNoteTitle: 'Week' }
    ]);
    expect(said()).toContain('Added for tomorrow, 3 PM');
    expect(waiting()).toEqual([]);
    expect(Object.keys(localStorage).filter((key) => !keys.includes(key) && !/pending|dirty/.test(key)), 'Nothing else is kept').toEqual([]);

    // A few words more behind an answered line are no new thing to do.
    await act(async () => void editor().commands.insertContentAt(editor().state.doc.content.size - 1, ' about the tooth'));
    await press(button('Done'));
    expect(waiting()).toEqual([]);
    await act(async () => theWord.now()!.undo!());
    await wait();
    expect(reminders()).toEqual([]);
    expect(waiting()).toEqual([]);
  });

  it('says nothing about lines that were there already, came from elsewhere or were pasted', async () => {
    await openWeek('<p>Call the dentist tomorrow 3pm</p>');
    expect(waiting()).toEqual([]);
    await act(async () => {
      await localStore.set(STORAGE_KEYS.NOTES, [week('<p>Call the dentist tomorrow 3pm</p><p>Pay the rent Friday</p>', { updatedAt: Date.now() + 5 })]);
      window.dispatchEvent(new CustomEvent('playground:notes-updated', { detail: { external: true } }));
    });
    await wait();
    expect(document.querySelector('.ProseMirror')?.textContent).toContain('Pay the rent');
    expect(waiting()).toEqual([]);
    await writeAndRead(Array.from({ length: 12 }, (_, at) => `<p>Call customer number ${at} tomorrow 3pm</p>`).join(''));
    expect(waiting()).toEqual([]);
    // What is typed after that counts again.
    await writeAndRead('<p>Buy stamps Saturday</p>');
    expect(waiting()).toEqual(['Buy stamps | Saturday | Add']);
  });

  it('goes on waiting when the note was closed, and shows three at once', async () => {
    await openWeek();
    await press(button('Edit note'));
    await write('<p>Buy stamps Saturday</p><p>Pay the rent Friday</p>');
    await press(button('Back to Notes'));
    await press(row('Week'));
    await wait();
    expect(waiting()).toEqual(['Buy stamps | Saturday | Add', 'Pay the rent | Friday | Add']);
    await writeAndRead('<p>Dentist Monday 3pm</p><p>Call Ana tomorrow</p>');
    expect(waiting()).toEqual(['Buy stamps | Saturday | Add', 'Pay the rent | Friday | Add', 'Dentist | Monday, 3:00 PM | Add']);
    await press(yes('Pay the rent'));
    await wait();
    expect(waiting()).toEqual(['Buy stamps | Saturday | Add', 'Dentist | Monday, 3:00 PM | Add', 'Call Ana | Tomorrow | Add']);
  });

  it('takes a no for a no, and is quiet after two of them until the note is opened again', async () => {
    await openWeek();
    await writeAndRead('<p>Buy stamps Saturday</p><p>Pay the rent Friday</p>');
    await press(no('Buy stamps'));
    expect(waiting()).toEqual(['Pay the rent | Friday | Add']);
    await press(no('Pay the rent'));
    expect([waiting(), document.querySelector('.smart-add')]).toEqual([[], null]);
    await writeAndRead('<p>Dentist Monday 3pm</p>');
    expect(waiting()).toEqual([]);
    await press(button('Back to Notes'));
    await press(row('Week'));
    await wait();
    expect(waiting()).toEqual(['Dentist | Monday, 3:00 PM | Add']);
    expect(reminders()).toEqual([]);
  });

  it('asks only for the day when that is missing, unclear or can not be right', async () => {
    await openWeek();
    await writeAndRead(`<p>Pay rent on the 1st</p>${box('Dentist Jan 38 at 3pm')}`);
    expect(waiting()).toEqual(['Pay rent on the 1st | Which day?', 'Dentist | 3:00 PM | Which day?']);
    expect(question()).toBeUndefined();
    await press(yes('Dentist'));
    expect(question()).toBe('January has no 38. Which day?');
    await press(yes('Pay rent'));
    expect(question()).toBe('The line says “on the 1st”. Which day?');
    await press(button('Friday, January 1'));
    await wait();
    expect(reminders()).toMatchObject([{ title: 'Pay rent on the 1st', schedule: { date: '2027-01-01', time: null } }]);
    expect(waiting()).toEqual(['Dentist | 3:00 PM | Which day?']);
  });

  it('asks only for the time when an hour can be two, and lets it be any time', async () => {
    await openWeek();
    await writeAndRead('<p>Call Sam tomorrow at 5</p><p>call Ben tomorrow 3:80</p>');
    expect(waiting()).toEqual(['Call Sam at 5 | Tomorrow | What time?', 'Call Ben | Tomorrow | What time?']);
    await press(yes('Call Sam'));
    expect(question()).toBe('The line says “at 5”. What time tomorrow?');
    await press(button('5:00 PM'));
    await wait();
    await press(yes('Call Ben'));
    expect(question()).toBe('3:80 is not a time. What time tomorrow?');
    await press(button('Any time'));
    await wait();
    expect(reminders().map(({ title, schedule }) => [title, schedule?.date, schedule?.time])).toEqual([
      ['Call Ben', '2026-12-24', null], ['Call Sam at 5', '2026-12-24', '17:00']
    ]);
  });

  it('offers no line that has a reminder, and offers a checklist line only once', async () => {
    await openWeek(undefined, [{ id: 'a', title: 'Buy stamps', tag: 'Today', completed: false, subReminders: [], schedule: null }]);
    await writeAndRead(`<p>Buy stamps Saturday</p>${box('Buy soil Saturday')}`);
    expect(waiting()).toEqual(['Buy soil | Saturday | Add']);
    expect(all('.note-after button').some((one) => one.textContent?.includes('from the checklist'))).toBe(false);
    // The bells look at new lines in the first pause.
    await wait(450);
    await press(button('Make a reminder: Buy soil Saturday'));
    await wait();
    expect(waiting()).toEqual([]);
    await writeAndRead(box('Water the beans'));
    expect(all('.note-after button').some((one) => one.textContent === 'Make a reminder from the checklist')).toBe(true);
  });

  it('reads the title of a note that was begun just now, but not the one of an old note', async () => {
    await open([note('1', 'Call the bank Friday 3pm', { html: '', createdAt: Date.now() - 5000 }), note('2', 'Call the vet Friday 3pm', { createdAt: LAST_WEEK })]);
    await press(row('Call the vet'));
    await wait();
    expect(waiting()).toEqual([]);
    await press(button('Back to Notes'));
    await press(row('Call the bank'));
    await wait();
    expect(waiting()).toEqual(['Call the bank | Friday, 3:00 PM | Add']);
    await press(button('Edit note'));
    await type(noteTitle()!, 'Call the florist Saturday 10am');
    await press(button('Done'));
    await wait();
    expect(waiting()).toEqual(['Call the florist | Saturday, 10:00 AM | Add']);
  });

  it('does not make what is over by now, nor a line that was changed meanwhile', async () => {
    await openWeek();
    await writeAndRead('<p>Call the bank today 9:30am</p>');
    expect(waiting()).toEqual(['Call the bank | Today, 9:30 AM | Add']);
    vi.setSystemTime(new Date(2026, 11, 23, 10));
    await press(yes('Call the bank'));
    await wait();
    expect([reminders(), waiting()]).toEqual([[], []]);
  });

  it('keeps the offer when the reminder was not saved', async () => {
    await openWeek();
    await writeAndRead('<p>Pay the rent Friday</p>');
    vi.spyOn(localStore, 'change').mockResolvedValue(undefined);
    await press(yes('Pay the rent'));
    await wait();
    expect(said()).toContain('That was not saved. Your words are still here');
    expect(waiting()).toEqual(['Pay the rent | Friday | Add']);
  });

  it('leaves the cursor in the text and the Tab key to it while somebody writes', async () => {
    await openWeek();
    await press(button('Edit note'));
    await write('<p>Pay the rent Friday</p>');
    await wait(2100);
    expect([yes('Pay the rent').tabIndex, no('Pay the rent').tabIndex]).toEqual([-1, -1]);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    yes('Pay the rent').dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(stored()[0]!.html).toContain('Pay the rent Friday');
  });
});
