// @vitest-environment jsdom
import type { Editor } from '@tiptap/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson } from '../../core/storage/scope';
import type { ReminderItem } from '../../domain/reminders/types';
import { all, button, note, open, press, row, said, setUp, stored, tearDown, wait } from './testPage';

vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const line = (words: string, checked = false) =>
  `<li data-checked="${checked}" data-type="taskItem"><label><input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label><div><p>${words}</p></div></li>`;
const GARDEN = `<ul data-type="taskList">${line('Buy soil')}${line('Call the gardener tomorrow 10am')}${line('Water the beans')}</ul>`;

const reminders = () => getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
const bin = () => getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS_TRASH, []);
const make = (words: string) => button(`Make a reminder: ${words}`);
const change = (words: string) => button(`Change the reminder: ${words}`);
/** What the page asks now, word by word. */
const asked = () => all('.unfold.is-on [aria-label="When"] button').map((word) => word.textContent);
const days = () => all('.line-day').map((day) => day.textContent);
const editor = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
const garden = (more = {}) => note('1', 'Garden', { html: GARDEN, updatedAt: 5, ...more });

async function openGarden(saved: Array<Partial<ReminderItem>> = [], html = GARDEN) {
  await localStore.set(STORAGE_KEYS.REMINDERS, saved);
  await open([garden({ html })]);
  await press(row('Garden'));
  await wait();
}
const reminder = (title: string, more: Partial<ReminderItem> = {}): Partial<ReminderItem> =>
  ({ id: title, title, tag: 'Today', completed: false, subReminders: [], schedule: null, ...more });

beforeEach(async () => {
  await setUp();
  // A Wednesday. The days that can be said in one word are Today, Tomorrow, Saturday and Monday.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 9) });
});
afterEach(tearDown);

describe('the bell behind a line of a checklist', () => {
  it('makes a reminder of the line at once, linked to the note, and asks when', async () => {
    await openGarden();
    expect(make('Buy soil').title).toBe('Remind me about this');
    await press(make('Buy soil'));
    await wait();
    expect(reminders()).toMatchObject([{ title: 'Buy soil', sourceNoteId: '1', sourceNoteTitle: 'Garden', completed: false }]);
    expect(change('Buy soil').title).toBe('Change this reminder');
    expect(change('Buy soil').getAttribute('aria-expanded')).toBe('true');
    expect(days()).toEqual(['Today']);
    expect(asked()).toEqual(['Today', 'Tomorrow', 'Saturday', 'Remove']);
    // The note itself knows nothing of it.
    expect(stored()).toEqual([garden()]);
  });

  it('takes the day and the time from the words', async () => {
    await openGarden();
    await press(make('Call the gardener tomorrow 10am'));
    await wait();
    expect(reminders()[0]).toMatchObject({ title: 'Call the gardener', schedule: { date: '2026-12-24', time: '10:00' } });
    expect(days()).toEqual(['Tomorrow, 10:00 AM']);
    expect(asked()).toEqual(['Today', 'Saturday', 'Monday', 'Remove']);
  });

  it('is put on another day with one press, and then the question goes', async () => {
    await openGarden();
    await press(make('Buy soil'));
    await wait();
    await press(button('Tomorrow'));
    await wait();
    expect(reminders()[0].schedule?.date).toBe('2026-12-24');
    expect(days()).toEqual(['Tomorrow']);
    // What was pressed is lit for a moment, and nothing changes places under the mouse.
    expect(asked()).toEqual(['Today', 'Tomorrow', 'Saturday', 'Remove']);
    expect(button('Tomorrow').getAttribute('aria-pressed')).toBe('true');
    await wait(360);
    expect(asked()).toEqual([]);
    expect(change('Buy soil').getAttribute('aria-expanded')).toBe('false');
  });

  it('opens and closes the question of a reminder that is there, and never makes a second one', async () => {
    await openGarden([reminder('Buy soil', { sourceNoteId: '1' })]);
    await press(change('Buy soil'));
    expect(asked()).toHaveLength(4);
    await press(change('Buy soil'));
    expect(asked()).toEqual([]);
    expect(reminders()).toHaveLength(1);
  });

  it('asks about one line at a time', async () => {
    await openGarden([reminder('Buy soil'), reminder('Water the beans')]);
    await press(change('Buy soil'));
    await press(change('Water the beans'));
    expect(all('.unfold.is-on')).toHaveLength(1);
    expect(change('Buy soil').getAttribute('aria-expanded')).toBe('false');
    expect(change('Water the beans').getAttribute('aria-expanded')).toBe('true');
  });

  it('takes the reminder away into the Recycle Bin, and Undo brings it back', async () => {
    await openGarden([reminder('Buy soil', { sourceNoteId: '1' })]);
    await press(change('Buy soil'));
    await press(button('Remove'));
    await wait();
    expect(reminders()).toEqual([]);
    expect(bin()).toMatchObject([{ title: 'Buy soil' }]);
    expect(make('Buy soil')).toBeTruthy();
    expect(asked()).toEqual([]);
    expect(said()).toBe('Moved to the Recycle Bin: Buy soilUndo');
    await press(button('Undo'));
    await wait();
    expect(reminders()).toMatchObject([{ title: 'Buy soil', sourceNoteId: '1' }]);
    expect(bin()).toEqual([]);
    expect(change('Buy soil')).toBeTruthy();
  });

  it('goes with Escape, with a press elsewhere, and by itself when nobody is there', async () => {
    await openGarden([reminder('Buy soil')]);
    await press(change('Buy soil'));
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(asked()).toEqual([]);

    await press(change('Buy soil'));
    await press(document.querySelector('.note-title')!);
    await wait();
    expect(asked()).toEqual([]);

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: new Date(2026, 11, 23, 9) });
    await press(change('Buy soil'));
    await act(async () => button('Tomorrow').focus());
    await act(async () => void vi.advanceTimersByTime(9000));
    expect(asked()).toHaveLength(4);
    await act(async () => button('Tomorrow').blur());
    await act(async () => void vi.advanceTimersByTime(9000));
    expect(asked()).toEqual([]);
  });

  it('reads what the line says now, also right after a letter', async () => {
    await openGarden();
    await press(button('Edit note'));
    await act(async () => void editor().chain().setTextSelection(11).insertContent(' and pots').run());
    await press(make('Buy soil'));
    await wait();
    expect(reminders()).toMatchObject([{ title: 'Buy soil and pots' }]);
    await wait(420);
    expect(change('Buy soil and pots')).toBeTruthy();
    expect(asked()).toHaveLength(4);
  });

  it('ignores the second press of a double click', async () => {
    await openGarden();
    await act(async () => {
      for (const detail of [1, 2]) make('Buy soil').dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    });
    await wait();
    expect(reminders()).toHaveLength(1);
    expect(asked()).toHaveLength(4);
  });

  it('is not in the way of the Tab key while somebody writes', async () => {
    await openGarden();
    expect(make('Buy soil').tabIndex).toBe(0);
    await press(button('Edit note'));
    expect(make('Buy soil').tabIndex).toBe(-1);
  });
});

describe('a line that has a reminder', () => {
  const rung = () => all('.line-bell.just-set').map((bell) => bell.getAttribute('aria-label'));

  it('shows it, wherever it was made, and does not ring for what is old', async () => {
    await openGarden([
      reminder('buy soil', { schedule: { date: '2026-12-28', time: null, repeat: 'none', weeklyDays: [], customEvery: 2, customUnit: 'days' } }),
      reminder('Water the beans', { completed: true, sourceNoteId: '1' })
    ]);
    expect(days()).toEqual(['Monday']);
    expect(change('Buy soil')).toBeTruthy();
    expect(make('Water the beans')).toBeTruthy();
    expect(rung()).toEqual([]);
  });

  it('rings when it was made, one after the other for a whole checklist', async () => {
    await openGarden([reminder('Water the beans')]);
    await press(button('Make 2 reminders from the checklist'));
    await wait();
    expect(rung()).toEqual(['Change the reminder: Buy soil', 'Change the reminder: Call the gardener tomorrow 10am']);
    expect(all('.line-tools').map((tools) => tools.style.getPropertyValue('--turn'))).toEqual(['0', '1', '0']);
    expect(asked()).toEqual([]);
  });

  it('says the same in the list below the note', async () => {
    await openGarden();
    await press(make('Call the gardener tomorrow 10am'));
    await wait();
    expect(all('.note-linked .row-when').map((when) => when.textContent)).toEqual(['Tomorrow, 10:00 AM']);
  });
});
