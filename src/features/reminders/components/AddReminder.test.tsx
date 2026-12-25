// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeNoteToOpen } from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { useReminderChanges } from '../hooks/useReminderChanges';
import { useReminderDraft } from '../hooks/useReminderDraft';
import { useReminders } from '../hooks/useReminders';
import { AddReminder } from './AddReminder';

vi.mock('./ReminderAlertsContext', () => ({ useReminderAlerts: () => ({ alertsEnabled: false }) }));

/** Thursday December 24, 2026, ten in the morning. */
const NOW = new Date(2026, 11, 24, 10, 0);

const reminder = (title: string, schedule: Partial<ReminderSchedule> | null = null): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  schedule: schedule && { date: null, time: null, repeat: 'none', ...schedule },
  subReminders: []
});

/** A microphone that hears what the test says. */
class Microphone {
  static now: Microphone | null = null;
  get processLocally() { return true; }
  set processLocally(_: boolean) { /* It always stays on this device. */ }
  onstart?: () => void;
  onend?: () => void;
  onresult?: ((event: unknown) => void) | null;
  start() {
    Microphone.now = this;
    this.onstart?.();
  }
  stop() {}
  abort() {}
}
const hear = (transcript: string, isFinal = false) =>
  act(() => Microphone.now?.onresult?.({ resultIndex: 0, results: [{ isFinal, length: 1, 0: { transcript } }] }));
const finish = () => act(() => Microphone.now?.onend?.());

interface Said {
  words: string;
  undo?: () => void;
  also?: { label: string; run: () => void };
}
let said: Said[] = [];
const show = vi.fn();
const openNotes = vi.fn();
let reminders: ReminderItem[] = [];
let draft: ReturnType<typeof useReminderDraft>;
let root: Root;
let box: HTMLElement;

function Page() {
  const saved = useReminders();
  const say = (words: string, offers: Omit<Said, 'words'> = {}) => void said.push({ words, ...offers });
  const light = () => undefined;
  const { changes } = useReminderChanges(saved, { say, light, show });
  draft = useReminderDraft(saved, { say, light, changes, learnCategory: async () => undefined, openNotes });
  reminders = saved.reminders;
  return <AddReminder draft={draft} now={NOW} />;
}

const field = () => box.querySelector<HTMLInputElement>('input[aria-label="New primary reminder"]')!;
const button = (name: string | RegExp) =>
  [...box.querySelectorAll('button')].find((one) => {
    const label = one.getAttribute('aria-label') ?? one.textContent ?? '';
    return typeof name === 'string' ? label === name : name.test(label);
  });
const press = (name: string | RegExp) => act(() => button(name)!.click());
const type = (words: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
const add = (words?: string) => {
  if (words !== undefined) type(words);
  act(() => box.querySelector('form')!.requestSubmit());
};
const saved = () => reminders.map(({ title, tag }) => `${title}: ${tag}`);
const get = (title: string) => reminders.find((one) => one.title === title)!;
const last = () => said[said.length - 1];

async function open(...start: ReminderItem[]) {
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(start));
  await act(async () => root.render(<Page />));
  await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
  expect(reminders).toHaveLength(start.length);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('SpeechRecognition', Microphone);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  window.localStorage.clear();
  Microphone.now = null;
  said = [];
  show.mockClear();
  openNotes.mockClear();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('long words', () => {
  const long = `Ask the landlord about ${'the heating, the window and the door, '.repeat(14)}`.slice(0, 500).trim();
  const notes = () => JSON.parse(window.localStorage.getItem(STORAGE_KEYS.NOTES) ?? '[]') as Array<{ id: string; html: string }>;

  it('keeps every letter, also with a day behind them', async () => {
    await open();
    add(long);
    expect(get(long)).toBeDefined();
    add(`${long.slice(0, 300)} tomorrow at 3pm`);
    expect(get(long.slice(0, 300).trim())).toMatchObject({ schedule: { date: '2026-12-25', time: '15:00' } });
  });

  it('takes nothing of what is too long, says so, and a note takes all of it', async () => {
    await open();
    type('Read this');
    const pasted = `Read this ${'word after word '.repeat(60)}`;
    type(pasted);
    expect(field().value).toBe('Read this');
    expect(last().words).toBe('That is too long for a reminder. A note has room for all of it');
    expect(last().also!.label).toBe('Start a note');
    await act(async () => last().also!.run());
    await act(async () => { await new Promise((done) => setTimeout(done, 20)); });
    expect(notes()[0].html).toBe(`<p>${pasted.trim()}</p>`);
    expect(openNotes).toHaveBeenCalledOnce();
    // It opens there, ready to write in.
    expect(consumeNoteToOpen(() => true)).toEqual({ id: notes()[0].id, isWriting: true });
    expect(reminders).toEqual([]);
  });

  it('keeps what was said into the microphone in the line when it is too long', async () => {
    await open();
    press('Dictate reminder by voice');
    const spoken = 'word after word '.repeat(40).trim();
    hear(spoken, true);
    finish();
    expect(field().value.toLowerCase()).toBe(spoken);
    add();
    expect(last().also!.label).toBe('Start a note');
    expect(field().value.toLowerCase()).toBe(spoken);
    expect(reminders).toEqual([]);
  });
});

describe('how important a new one is', () => {
  it('stays chosen for the next one, can be seen, and goes with one press', async () => {
    await open();
    type('Call Ana');
    press('Priority: General');
    press('Urgent');
    add();
    expect(field().value).toBe('');
    expect(button(/^Urgent stays on/)).toBeDefined();
    add('Buy milk');
    add('Water the plants');
    expect(saved()).toEqual(['Water the plants: Urgent', 'Buy milk: Urgent', 'Call Ana: Urgent']);

    press(/^Urgent stays on/);
    expect(button(/^Urgent/)).toBeUndefined();
    expect(document.activeElement).toBe(field());
    add('Take a walk');
    expect(saved()[0]).toBe('Take a walk: General');
  });

  it('is only for this one when the words say it', async () => {
    await open();
    add('Pay the bill, urgent');
    add('Buy milk');
    press('Dictate reminder by voice');
    hear('call Ana urgent', true);
    finish();
    expect(button('Priority: Urgent')).toBeDefined();
    add();
    expect(button(/^Urgent/)).toBeUndefined();
    add('Take a walk');
    expect(saved()).toEqual(['Take a walk: General', 'Call Ana: Urgent', 'Buy milk: General', 'Pay the bill, urgent: Urgent']);
  });

  it('can be chosen against the words, and that is also only for this one', async () => {
    await open();
    type('Read about urgent care');
    press('Priority: Urgent');
    press('General');
    add();
    add('Pay the bill, urgent');
    expect(saved()).toEqual(['Pay the bill, urgent: Urgent', 'Read about urgent care: General']);
  });
});

describe('the microphone', () => {
  it('stays when there are words, and what is said is added to them', async () => {
    await open();
    type('Call Ana tomorrow');
    press('Dictate reminder by voice');
    hear('at 5');
    expect(field().value).toBe('Call Ana tomorrow at 5');
    expect(button('Stop voice dictation')).toBeDefined();
    hear('at 5 p.m.', true);
    finish();
    expect(field().value).toBe('Call Ana tomorrow at 5pm');
    expect(box.querySelector('.understood')!.textContent).toBe('Tomorrow, 5:00 PM');
    expect(button('Dictate reminder by voice')).toBeDefined();
  });

  it('says so, and lets go of the words that were there', async () => {
    await open();
    press('Dictate reminder by voice');
    hear('call banana on Monday', true);
    finish();
    expect(field().value).toBe('Call banana');
    expect(said).toEqual([]);

    // It heard something wrong, so it is said once more. Nothing has to be deleted by hand.
    press('Dictate reminder by voice');
    hear('call Ana tomorrow', true);
    finish();
    expect(field().value).toBe('Call banana call Ana');
    expect(last()).toMatchObject({ words: 'Added to your words', also: { label: 'Keep only the new ones' } });
    act(() => last().also!.run());
    expect(field().value).toBe('Call Ana');
    expect(draft.schedule?.date).toBe('2026-12-25');
  });

  it('can take back what was added', async () => {
    await open();
    type('Buy milk');
    press('Dictate reminder by voice');
    hear('and eggs', true);
    finish();
    expect(field().value).toBe('Buy milk and eggs');
    act(() => last().undo!());
    expect(field().value).toBe('Buy milk');
  });

  it('says nothing when no words came, only a pause or another day', async () => {
    await open();
    press('Dictate reminder by voice');
    hear('call Ana tomorrow', true);
    finish();
    press('Dictate reminder by voice');
    hear('um');
    hear('um', true);
    finish();
    expect(field().value).toBe('Call Ana');
    press('Dictate reminder by voice');
    hear('on Monday', true);
    finish();
    expect(field().value).toBe('Call Ana');
    expect(draft.schedule?.date).toBe('2026-12-28');
    expect(said).toEqual([]);
  });

  it('does not write into the empty line after the reminder was added', async () => {
    await open();
    press('Dictate reminder by voice');
    hear('buy milk');
    add();
    hear('buy milk and eggs', true);
    expect(field().value).toBe('');
    expect(button('Dictate reminder by voice')).toBeDefined();
    expect(saved()).toEqual(['buy milk: General']);
  });
});

describe('one that is in the list already', () => {
  it('is pointed to', async () => {
    await open(reminder('Buy milk'));
    add('buy milk');
    expect(saved()).toEqual(['Buy milk: General']);
    expect(last()).toMatchObject({ words: 'Already in your list: Buy milk', also: { label: 'Show it' } });
    act(() => last().also!.run());
    expect(show).toHaveBeenLastCalledWith('Buy milk');
  });

  it('is moved to the new day, with a way back', async () => {
    await open(reminder('Send the invoice', { date: '2026-12-10' }));
    add('Send the invoice Dec 28');
    // A phone cuts the end of a long line. So the day comes first and the title last.
    expect(last().words).toBe('Updated to Monday: Send the invoice');
    expect(last().also?.label).toBe('Show it');
    expect(get('Send the invoice').schedule?.date).toBe('2026-12-28');
    act(() => last().undo!());
    expect(get('Send the invoice').schedule?.date).toBe('2026-12-10');
  });

  it('gets the day it did not have', async () => {
    await open(reminder('Send the invoice'));
    add('Send the invoice tomorrow 5pm');
    expect(last().words).toBe('Updated to tomorrow, 5:00 PM: Send the invoice');
    act(() => last().undo!());
    expect(get('Send the invoice').schedule).toBeNull();
  });

  it('is kept when it says more than the new one, with its day in the words of the list', async () => {
    await open(reminder('Pay rent', { date: '2026-12-29', time: '18:00' }));
    add('pay rent');
    expect(last()).toMatchObject({ words: 'Kept existing “Pay rent” (Tuesday, 6:00 PM)', also: { label: 'Show it' } });
    expect(get('Pay rent').schedule).toMatchObject({ date: '2026-12-29', time: '18:00' });
  });

  it('asks when both say something else, and every answer can be found again', async () => {
    const start = () => [reminder('Pay rent', { date: '2026-12-28', time: '09:00' })];
    const ask = async () => {
      add('Pay rent Dec 28 5pm');
      expect(draft.duplicate).not.toBeNull();
    };
    await open(...start());
    await ask();
    act(() => draft.answerDuplicate.keepExisting());
    expect(last()).toMatchObject({ words: 'Kept existing “Pay rent”', also: { label: 'Show it' } });
    expect(get('Pay rent').schedule?.time).toBe('09:00');

    await ask();
    act(() => draft.answerDuplicate.takeNew());
    expect(last().words).toBe('Updated to Monday, 5:00 PM: Pay rent');
    expect(get('Pay rent').schedule?.time).toBe('17:00');
    act(() => last().undo!());
    expect(get('Pay rent').schedule?.time).toBe('09:00');

    await ask();
    act(() => draft.answerDuplicate.keepBoth());
    expect(last().words).toBe('Kept both reminders for “Pay rent”');
    expect(reminders.map((one) => one.schedule?.time)).toEqual(['17:00', '09:00']);
    act(() => last().undo!());
    expect(reminders.map((one) => one.schedule?.time)).toEqual(['09:00']);
    expect(draft.duplicate).toBeNull();
  });
});

describe('words that nothing was found for in the search', () => {
  it('get nothing from what stands in the line, and leave it there', async () => {
    await open(reminder('Pay rent', { date: '2026-12-28', time: '09:00' }));
    type('Buy flowers for Nora');
    act(() => {
      draft.setTag('Urgent');
      draft.setSchedule({ date: '2026-12-30', time: null, repeat: 'none' });
    });
    const isUntouched = () => {
      expect(field().value).toBe('Buy flowers for Nora');
      expect(draft).toMatchObject({ tag: 'Urgent', schedule: { date: '2026-12-30' } });
    };

    act(() => draft.submit('Green tea tomorrow'));
    expect(get('Green tea')).toMatchObject({ tag: 'General', schedule: { date: '2026-12-25' } });
    isUntouched();

    // Also when it has to ask first.
    act(() => draft.submit('Pay rent Dec 28 5pm'));
    expect(draft.duplicate).not.toBeNull();
    act(() => draft.answerDuplicate.keepBoth());
    expect(reminders.map((one) => one.schedule?.time)).toEqual(['17:00', null, '09:00']);
    isUntouched();

    add();
    expect(get('Buy flowers for Nora')).toMatchObject({ tag: 'Urgent', schedule: { date: '2026-12-30' } });
    expect(field().value).toBe('');
  });
});

describe('the calendar of the line to add', () => {
  const calendar = 'Schedule reminder date, time and repeat';
  const isOpen = () => button(calendar)!.getAttribute('aria-expanded') === 'true';
  /** What the browser does with the key: it moves the keyboard after everybody has heard it. */
  const tabTo = async (next: HTMLElement) => {
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })));
    act(() => next.focus());
    await act(async () => { await new Promise((done) => setTimeout(done, 5)); });
  };

  it('closes when the keyboard leaves it, because it lies over the list, and keeps what was chosen', async () => {
    await open();
    type('Wrap the gift');
    press(calendar);
    act(() => button('Done')!.focus());
    await tabTo(button(/^Friday, December 25/)!);
    expect(isOpen()).toBe(true);
    press(/^Friday, December 25/);
    const outside = box.appendChild(document.createElement('button'));
    await tabTo(outside);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(outside);
    add();
    expect(get('Wrap the gift').schedule?.date).toBe('2026-12-25');
  });
});
