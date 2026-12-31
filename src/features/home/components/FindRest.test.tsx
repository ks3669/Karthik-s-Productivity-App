// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeNoteToOpen, consumePendingHighlightTarget, consumeAskedDay } from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { theWord } from '../../../core/ui/useSay';
import type { ReadReminder } from '../../../domain/reminders/readReminder';
import { createEmptySchedule } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';
import { FindBar } from './FindBar';
import { FindRest } from './FindRest';

/** Wednesday December 30, 2026, a little after seven in the evening. */
const NOW = new Date(2026, 11, 30, 19, 4);
const due = (id: string, title: string, date: string | null, time: string | null = null, tag: ReminderItem['tag'] = 'General'): ReminderItem => ({
  id, title, tag, completed: false, subReminders: [], schedule: { ...createEmptySchedule(), date, time }
});
const SAVED = [
  due('lunch', 'Family lunch', '2027-01-01', '12:30'), due('dentist', 'Dentist', '2027-01-01', '15:00'),
  due('card', 'Insurance card', null), due('rent', 'Send the invoice', '2026-12-30', null, 'Urgent')
];

const onAdd = vi.fn<(words: string, read?: ReadReminder) => Promise<boolean>>();
const onAddMany = vi.fn<(lines: readonly string[]) => Promise<boolean>>();
const onNavigate = vi.fn();
let root: Root;
let host: HTMLElement;

const input = () => host.querySelector<HTMLInputElement>('.universal-search-input')!;
const panel = () => host.querySelector<HTMLElement>('.universal-search-results')!;
const lines = () => [...panel().querySelectorAll('.universal-result-btn .found-title')].map((line) => line.textContent);
const lit = () => panel().querySelector('.universal-result-btn.is-active .found-line')?.textContent;
const headings = () => [...panel().querySelectorAll('.found-group > .section-label')].map((one) => one.textContent);
const days = () => [...panel().querySelectorAll<HTMLElement>('.found-day')];
const litDay = () => days().find((one) => one.getAttribute('aria-pressed') === 'true')?.getAttribute('aria-label');
const buttons = () => [...panel().querySelectorAll('button')];
const press = (words: string | RegExp) => act(async () => {
  const one = buttons().find((button) => (typeof words === 'string' ? button.textContent === words : words.test(button.textContent ?? '')));
  expect(one, String(words)).toBeDefined();
  one!.click();
});
const setWords = (field: HTMLInputElement, words: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, words);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};
const type = (words: string) => act(async () => setWords(input(), words));
const key = (name: string, on: Element = document.activeElement!) =>
  act(async () => void on.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
const paste = (text: string) => act(async () => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  input().dispatchEvent(event);
});
const passTime = () => act(async () => { await new Promise((done) => setTimeout(done, 20)); });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(SAVED));
  window.localStorage.setItem(STORAGE_KEYS.NOTES, '[]');
  window.localStorage.setItem(STORAGE_KEYS.NOTES_SEED_VERSION, 'done');
  for (const save of [onAdd, onAddMany]) save.mockReset().mockResolvedValue(true);
  onNavigate.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<FindBar reminders={SAVED} {...{ onNavigate, onAdd, onAddMany }} Rest={FindRest} />));
  await act(async () => input().focus());
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  consumePendingHighlightTarget('reminder');
  consumeNoteToOpen(() => true);
  theWord.clear();
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the days below the line', () => {
  it('light the day that was typed, and say how full each one is', async () => {
    await type('call Sam friday 3pm');
    expect(days().map((one) => one.textContent)).toEqual(['Today30', 'Thu31', 'Fri1', 'Sat2', 'Sun3', 'Mon4', 'Tue5']);
    expect(litDay()).toBe('Friday, January 1, 2 planned');
    expect(days().map((one) => one.querySelectorAll('.dot').length)).toEqual([1, 0, 2, 0, 0, 0, 0]);
    expect(headings(), 'What only has the same day is no news').toEqual(['Add']);
    expect(lit()).toBe('Remind me: Call SamFriday, 3:00 PM');
    await key('Enter');
    expect(onAdd.mock.calls).toEqual([['call Sam friday 3pm']]);
  });

  it('stand above what is found by the other words', async () => {
    await type('dentist card friday 3pm');
    expect(headings()).toEqual(['Add', 'Found']);
    expect(lines()).toEqual(['Remind me: Dentist card', 'Write it as a note', 'Dentist', 'Insurance card']);
  });

  it('take it to the day that is pressed, with the time that was typed', async () => {
    await type('pay rent');
    expect(litDay()).toBe('Today, 1 planned');
    await press('Sat2');
    expect([litDay(), lit()]).toEqual(['Saturday, January 2, nothing planned', 'Remind me: Pay rentSaturday']);
    // The day stays while somebody types on.
    await type('pay rent 9am');
    expect(lit()).toBe('Remind me: Pay rentSaturday, 9:00 AM');
    await key('Enter', input());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][0]).toBe('pay rent 9am');
    expect(onAdd.mock.calls[0][1]).toMatchObject({ title: 'Pay rent', date: '2027-01-02', time: '09:00' });
    // The next words begin at today again.
    await type('buy bread');
    expect(litDay()).toBe('Today, 1 planned');
  });

  it('go to the day that is typed after one was pressed', async () => {
    await type('pay rent');
    await press('Sat2');
    await type('pay rent monday');
    expect([litDay(), lit()]).toEqual(['Monday, January 4, nothing planned', 'Remind me: Pay rentMonday']);
  });

  it('show the days around one that is further away', async () => {
    await type('book flights jan 15');
    expect(days().map((one) => one.querySelector('b')!.textContent)).toEqual(['12', '13', '14', '15', '16', '17', '18']);
    expect(litDay()).toBe('Friday, January 15, nothing planned');
  });

  it('are not there for what repeats, and not for something that is called that', async () => {
    await type('water the plants every monday');
    expect(days()).toEqual([]);
    await type('dentist');
    expect([days(), lit()]).toEqual([[], 'DentistFriday, 3:00 PM']);
    expect(headings()).toEqual(['Found', 'Add']);
  });

  it('open a day in the calendar when only that was typed', async () => {
    await type('friday');
    expect(headings()[0]).toBe('On Friday, January 1');
    expect(lines().slice(0, 3)).toEqual(['Open this day', 'Family lunch', 'Dentist']);
    expect(lit()).toBe('Open this day2 things');
    await press('Sat2');
    expect([headings()[0], lit()]).toEqual(['On Saturday, January 2', 'Open this daynothing yet']);
    await key('Enter', input());
    expect([onNavigate.mock.calls, consumeAskedDay(), input().value]).toEqual([[['calendar']], '2027-01-02', '']);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('open one thing of that day', async () => {
    await type('friday');
    await press(/^Dentist/);
    expect([onNavigate.mock.calls, consumePendingHighlightTarget('reminder')]).toEqual([[['reminder']], { id: 'dentist' }]);
  });
});

describe('a day that does not exist', () => {
  const asks = () => panel().querySelector('.found-asks')?.textContent;
  const kept = () => panel().querySelector('.found-kept')?.textContent;

  it('is asked for in a small calendar, and the rest is kept', async () => {
    await type('visit grandma jan 38 3pm');
    expect([asks(), kept()]).toEqual(['January has no 38. Which day?', 'Visit grandma, 3:00 PM is kept']);
    expect(panel().querySelector('.when-name')!.textContent).toBe('January 2027');
    expect([days(), headings()], 'Nothing else is said meanwhile').toEqual([[], []]);
    expect(host.querySelector('.home-search > .pill > .sr-only[role="status"]')!.textContent).toBe('January has no 38. Press Enter to answer');
    // Enter never saves the slip. It leads to the days.
    await key('Enter', input());
    expect(onAdd).not.toHaveBeenCalled();
    expect(document.activeElement!.closest('.when-day')).not.toBeNull();
    await act(async () => panel().querySelector<HTMLElement>('[data-date="2027-01-08"]')!.click());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][0]).toBe('visit grandma jan 38 3pm');
    expect(onAdd.mock.calls[0][1]).toMatchObject({ title: 'Visit grandma', date: '2027-01-08', time: '15:00' });
    expect([input().value, document.activeElement]).toEqual(['', input()]);
  });

  it('is kept as it was typed when that was meant', async () => {
    await type('visit grandma jan 38');
    await press('Keep it the way I typed it');
    expect(onAdd.mock.calls).toEqual([['visit grandma jan 38']]);
  });

  it('leads to the line again with Escape, with all the words', async () => {
    await type('visit grandma jan 38');
    await key('Enter', input());
    await key('Escape');
    expect([document.activeElement, input().value, asks()]).toEqual([input(), 'visit grandma jan 38', 'January has no 38. Which day?']);
    await key('Escape');
    expect(input().value).toBe('');
  });

  it('opens the calendar when nothing else was typed', async () => {
    await type('jan 38');
    expect([asks(), kept()]).toEqual(['January has no 38. Which day?', undefined]);
    await act(async () => panel().querySelector<HTMLElement>('[data-date="2027-01-08"]')!.click());
    expect([consumeAskedDay(), onNavigate.mock.calls]).toEqual(['2027-01-08', [['calendar']]]);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('is no question when exactly that was written somewhere', async () => {
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify([{ id: 'n', title: 'Codes', html: '<p>The box is Jan 38 blue</p>', createdAt: 1, updatedAt: 1 }]));
    await act(async () => void window.dispatchEvent(new CustomEvent('playground:notes-updated')));
    await passTime();
    await type('jan 38');
    expect([asks(), lines()]).toEqual([undefined, expect.arrayContaining(['Codes'])]);
  });
});

describe('a time that does not exist', () => {
  const answers = () => [...panel().querySelectorAll('.found-answers > button')].map((one) => one.textContent);
  const own = () => panel().querySelector<HTMLInputElement>('.field')!;

  it('is asked for, and the day is kept', async () => {
    await type('visit grandma friday 3:80');
    expect(panel().querySelector('.found-asks')!.textContent).toBe('3:80 is not a time. What time on Friday?');
    expect(panel().querySelector('.found-kept')!.textContent).toBe('Visit grandma, Friday, January 1 is kept');
    expect(answers()).toEqual(['3:00 PM', '3:08 PM', '3:30 PM', 'Any time']);
    await key('Enter', input());
    expect(document.activeElement!.textContent).toBe('3:00 PM');
    await press('3:30 PM');
    expect(onAdd.mock.calls[0][1]).toMatchObject({ title: 'Visit grandma', date: '2027-01-01', time: '15:30' });
  });

  it('can be typed, and one that is not one either is not saved', async () => {
    await type('visit grandma friday 3:80');
    await act(async () => { own().focus(); setWords(own(), '3:85'); });
    await key('Enter');
    expect([onAdd.mock.calls.length, own().getAttribute('aria-invalid')]).toEqual([0, 'true']);
    expect(panel().querySelector('.found-hint')!.textContent).toContain('not a time either');
    await act(async () => setWords(own(), '3:45 pm'));
    await key('Enter');
    expect(onAdd.mock.calls[0][1]).toMatchObject({ date: '2027-01-01', time: '15:45' });
  });

  it('can be left open', async () => {
    await type('visit grandma friday 3:80');
    await press('Any time');
    expect(onAdd.mock.calls[0][1]).toMatchObject({ title: 'Visit grandma', date: '2027-01-01', time: null });
  });

  it('comes after the day when both are wrong', async () => {
    await type('visit grandma jan 38 3:80');
    expect(panel().querySelector('.found-asks')!.textContent).toBe('January has no 38. Which day?');
    await act(async () => panel().querySelector<HTMLElement>('[data-date="2027-01-08"]')!.click());
    expect(onAdd).not.toHaveBeenCalled();
    expect(panel().querySelector('.found-asks')!.textContent).toMatch(/^3:80 is not a time\. What time on /);
    expect(document.activeElement!.textContent).toBe('3:00 PM');
    await press('3:08 PM');
    expect(onAdd.mock.calls[0][1]).toMatchObject({ title: 'Visit grandma', date: '2027-01-08', time: '15:08' });
  });

  it('keeps the words when that could not be saved', async () => {
    onAdd.mockResolvedValue(false);
    await type('visit grandma friday 3:80');
    await press('3:30 PM');
    expect(input().value).toBe('visit grandma friday 3:80');
    onAdd.mockResolvedValue(true);
    await press('3:30 PM');
    expect([onAdd.mock.calls.length, input().value]).toEqual([2, '']);
  });
});

describe('many lines at once', () => {
  const many = (count: number) => Array.from({ length: count }, (_, at) => `Read page ${at + 1}`).join('\n');
  const chip = () => host.querySelector('.find-list');

  it('stand in the line as one thing, and are a note first', async () => {
    await paste(many(5000));
    expect([chip()!.textContent, input().value, input().readOnly]).toEqual(['5,000 lines', '', true]);
    expect(lines()).toEqual(['Save as one note', 'Make 5,000 reminders']);
    expect(panel().querySelector('.found-below')!.textContent).toBe('Begins with “Read page 1”');
    await key('Enter');
    await passTime();
    const [note] = await localStore.get<Array<{ title: string; html: string }>>(STORAGE_KEYS.NOTES, []);
    expect(note.title).toBe('Read page 1');
    expect(note.html.split('</p>').length - 1, 'Every line stays a line').toBeGreaterThanOrEqual(4999);
    expect(note.html).toContain('<p>Read page 5000</p>');
    expect([onNavigate.mock.calls, chip()]).toEqual([[['notes']], null]);
    expect(onAddMany).not.toHaveBeenCalled();
  });

  it('are asked about before they become thousands of reminders', async () => {
    await paste(many(5000));
    await press('Make 5,000 reminders');
    expect(panel().querySelector('.found-asks')!.textContent).toBe('Are you sure you want 5,000 reminders?');
    expect(buttons().map((one) => one.textContent)).toEqual(['Save as one note', 'Yes, make 5,000', 'Cancel']);
    // Another Enter makes the note and not the reminders.
    expect(document.activeElement!.textContent).toBe('Save as one note');
    await press('Cancel');
    expect([onAddMany.mock.calls.length, chip()!.textContent, document.activeElement]).toEqual([0, '5,000 lines', input()]);

    await press('Make 5,000 reminders');
    let done = (_: boolean) => {};
    onAddMany.mockImplementation(() => new Promise((resolve) => { done = resolve; }));
    await press('Yes, make 5,000');
    expect(buttons().map((one) => [one.textContent, one.disabled])).toEqual([['Save as one note', true], ['Making 5,000…', true], ['Cancel', true]]);
    await act(async () => done(true));
    expect([onAddMany.mock.calls.length, onAddMany.mock.calls[0][0].length, chip(), document.activeElement]).toEqual([1, 5000, null, input()]);
  });

  it('go in without a question when they are few', async () => {
    await paste('- buy milk\n- call Sam friday\n- bread');
    await press('Make 3 reminders');
    expect(onAddMany.mock.calls).toEqual([[['buy milk', 'call Sam friday', 'bread']]]);
    expect(input().value).toBe('');
  });

  it('go away with one key or the cross, and more are added to them', async () => {
    for (const name of ['Backspace', 'Delete', 'Escape']) {
      await paste('one\ntwo');
      await key(name);
      expect([chip(), input().readOnly, document.activeElement], name).toEqual([null, false, input()]);
    }
    await paste('one\ntwo');
    await paste('three\r\nfour');
    expect(chip()!.textContent).toBe('4 lines');
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Take the pasted lines out"]')!.click());
    expect(chip()).toBeNull();
  });

  it('are only one line when there is only one', async () => {
    await paste('Buy milk\n');
    expect(chip()).toBeNull();
  });

  it('stay when they could not be saved', async () => {
    onAddMany.mockResolvedValue(false);
    await paste('one\ntwo');
    await press('Make 2 reminders');
    expect(chip()!.textContent).toBe('2 lines');
  });
});
