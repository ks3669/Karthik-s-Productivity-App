// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { STORAGE_KEYS } from '../core/storage/keys';
import { setActiveUserScopeId } from '../core/storage/scope';
import { openLeaf } from '../core/ui/leaves';
import { theWord } from '../core/ui/useSay';
import type { ReminderItem } from '../domain/reminders/types';
import { LEAVES, PAGES } from './prefetch';

/** Wednesday December 30, 2026, a quarter past nine in the morning. */
const NOW = new Date(2026, 11, 30, 9, 15);
const step = (title: string, completed = false) => ({ id: title, title, completed });
const PRINT = {
  id: 'print', title: 'Print worksheets', tag: 'General', completed: false, createdAt: 1, updatedAt: 1, category: 'work',
  subReminders: [step('Check the last page', true), step('Print 24 copies')], sourceNoteId: 'lesson', sourceNoteTitle: 'Kyber lesson',
  schedule: { date: '2026-12-30', time: '10:00', repeat: 'none' }
} as ReminderItem;
const NOTE = {
  id: 'lesson', title: 'Kyber lesson', createdAt: 1, updatedAt: NOW.getTime() - 86_400_000,
  html: '<p>Two people want one secret.</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Print 24 copies</p></li></ul>'
};
let root: Root | null = null;

const passTime = (ms = 60) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open(address = '/', { reminders = [PRINT], notes = [NOTE] }: { reminders?: ReminderItem[]; notes?: unknown[] } = {}) {
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  window.localStorage.setItem(STORAGE_KEYS.NOTES_SEED_VERSION, 'done');
  window.history.replaceState(null, '', address);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(<App />));
  await passTime(200);
}
const steps = () => saved()[0].subReminders.map(({ title }) => title);
const saved = () => JSON.parse(window.localStorage.getItem(STORAGE_KEYS.REMINDERS)!) as ReminderItem[];
/** What lies open on the page, from below. */
const leaves = () => [...document.querySelectorAll('.leaf')].map((leaf) => leaf.getAttribute('aria-label'));
const top = () => document.querySelector<HTMLElement>('.leaf-place.is-top')!;
const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent!.trim();
const inTop = (name: string | RegExp) =>
  [...top().querySelectorAll<HTMLElement>('button, [role="button"], input')].find((one) => (typeof name === 'string' ? nameOf(one) === name : name.test(nameOf(one))));
const press = async (part: Element | null | undefined) => {
  if (!part) throw new Error(`Nothing to press in: ${document.body.textContent}`);
  await act(async () => (part as HTMLElement).click());
  await passTime();
};
/** The note that is open in Notes, with its button to change it. */
const fullNote = () => {
  const edit = document.querySelector('.ws-stage [aria-label="Edit note"]');
  return edit && document.querySelector<HTMLElement>('.ws-stage-body .note-title')?.textContent;
};
const backWords = () => nameOf(top().querySelector('.leaf-back')!);
const write = async (field: HTMLInputElement, words: string, key = 'Enter') => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, words);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => void field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await passTime();
};

// They are files of their own. Read once, each is there with the press.
beforeAll(async () => {
  await Promise.all([LEAVES.today(), LEAVES.reminder(), LEAVES.note(), LEAVES.start(), PAGES.reminder(), PAGES.notes()]);
});
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
  Element.prototype.scrollTo ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  window.localStorage.clear();
  setActiveUserScopeId(null);
  theWord.clear();
});
afterEach(async () => {
  await passTime(500);
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  act(() => setActiveUserScopeId('nobody'));
  act(() => setActiveUserScopeId(null));
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('from one thing to what belongs to it, and back', () => {
  it('goes from the calendar to a reminder, to its note, and with the arrow to the whole note', async () => {
    await open('/#calendar');
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
    expect([leaves(), backWords()]).toEqual([['Print worksheets'], 'Back to December']);
    await press(inTop('Kyber lesson'));
    expect([leaves(), backWords()]).toEqual([['Print worksheets', 'Kyber lesson'], 'Back to Print worksheets']);
    expect(top().textContent).toContain('Two people want one secret.');
    // What lies below cannot be pressed or read out meanwhile.
    expect(document.querySelectorAll('.leaf-place[inert]')).toHaveLength(1);
    expect(document.querySelector('.ws-stage-body')!.hasAttribute('inert')).toBe(true);

    await press(inTop('Open in Notes'));
    expect([leaves(), window.location.hash]).toEqual([[], '#notes']);
    await passTime(500);
    // The note itself is open there, and can be changed with the next press.
    expect(fullNote()).toBe('Kyber lesson');

    // One step back, and all of it lies there again.
    await act(async () => window.history.back());
    await passTime(200);
    expect([leaves(), window.location.hash]).toEqual([['Print worksheets', 'Kyber lesson'], '#calendar']);
    await press(top().querySelector('.leaf-back'));
    await press(top().querySelector('.leaf-back'));
    expect([leaves(), window.location.hash]).toEqual([[], '#calendar']);
  });

  it('comes back to the page together with what lay open on it, before the browser says that the page is another one', async () => {
    const early = (event: Event) => event.stopImmediatePropagation();
    window.addEventListener('hashchange', early, true);
    await open('/#calendar');
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
    await press(inTop('Kyber lesson'));
    await press(inTop('Open in Notes'));
    await passTime(500);
    expect(document.body.dataset.view).toBe('notes');
    await act(async () => window.history.back());
    await passTime(200);
    expect([leaves(), document.body.dataset.view]).toEqual([['Print worksheets', 'Kyber lesson'], 'calendar']);
    window.removeEventListener('hashchange', early, true);
  });

  it('goes the other way too: from the whole note with the arrow to its reminder, and on to the list', async () => {
    await open('/#notes');
    await press([...document.querySelectorAll<HTMLElement>('button, [role="button"]')].find((one) => nameOf(one).includes('Kyber lesson')));
    await passTime(400);
    const arrow = document.querySelector('.ws-stage [aria-label="Open the reminder: Print worksheets"]');
    await press(arrow);
    expect(leaves()).toEqual(['Print worksheets']);
    await press(inTop('Open in Reminders'));
    expect([leaves(), window.location.hash]).toEqual([[], '#reminder']);
    await passTime(2000);
    expect(document.querySelector('.just-found')?.textContent).toContain('Print worksheets');
  });

  it('leads from a note on top to the same one in Notes, also when Notes is already there', async () => {
    await open('/#notes', { notes: [NOTE, { ...NOTE, id: 'other', title: 'Another one' }] });
    await press([...document.querySelectorAll<HTMLElement>('button, [role="button"]')].find((one) => nameOf(one).includes('Another one')));
    await passTime(400);
    expect(fullNote()).toBe('Another one');
    act(() => openLeaf('note', 'lesson'));
    await passTime(400);
    await press(inTop('Open in Notes'));
    await passTime(500);
    expect([leaves(), window.location.hash, fullNote()]).toEqual([[], '#notes', 'Kyber lesson']);
  });

  it('comes back to the reminder when it is pressed in its own note, and never lies there twice', async () => {
    await open('/#calendar');
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
    await press(inTop('Kyber lesson'));
    await press(inTop('Print worksheets'));
    await passTime(400);
    expect(leaves()).toEqual(['Print worksheets']);
  });

  it('closes with Escape, one at a time, but not out of a field somebody writes in', async () => {
    await open('/#calendar');
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
    await press(inTop('Add a step'));
    const field = top().querySelector<HTMLInputElement>('input:not([type=checkbox])')!;
    act(() => field.focus());
    await act(async () => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await passTime();
    expect([leaves(), top().querySelector('.sub-composer')]).toEqual([['Print worksheets'], null]);
    await act(async () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await passTime(500);
    expect(leaves()).toEqual([]);
  });

  /** The month at the top of the calendar, and what has a light there. */
  const lit = () => [
    document.querySelector('.cal-name')?.textContent,
    [...document.querySelectorAll('.cal-lit')].map((line) => line.closest('[data-day]')?.getAttribute('data-day'))
  ];

  it('goes from a reminder to its day in the calendar, wherever it was opened, and back to it', async () => {
    const LATER = { ...PRINT, id: 'grades', title: 'Hand in grades', schedule: { ...PRINT.schedule!, date: '2027-02-10' } };
    await open('/#notes', { reminders: [PRINT, LATER] });
    act(() => openLeaf('reminder', 'grades'));
    await passTime(400);
    await press(inTop('Show in Calendar'));
    await passTime(300);
    expect([leaves(), window.location.hash, ...lit()]).toEqual([[], '#calendar', 'February 2027', ['2027-02-10']]);
    // The light goes again, and the day stays open.
    await passTime(3500);
    expect(lit()).toEqual(['February 2027', []]);
    expect(document.querySelector('.cal-card')?.textContent).toContain('Hand in grades');
    await act(async () => window.history.back());
    await passTime(300);
    expect([leaves(), window.location.hash]).toEqual([['Hand in grades'], '#notes']);
  });

  it('turns the calendar that lies right below, also from the list, and never hides the one it leads to', async () => {
    const LATER = { ...PRINT, id: 'grades', title: 'Hand in grades', schedule: { ...PRINT.schedule!, date: '2027-02-10' } };
    await open('/#calendar', { reminders: [PRINT, LATER] });
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
    await press(inTop('Kyber lesson'));
    await press(inTop('Hand in grades'));
    await press(inTop('Show in Calendar'));
    await passTime(500);
    expect([leaves(), window.location.hash, ...lit()]).toEqual([[], '#calendar', 'February 2027', ['2027-02-10']]);

    // What somebody searched for would hide it. So the search goes.
    const find = () => document.querySelector<HTMLInputElement>('input[type="search"]')!;
    await write(find(), 'grades', 'Shift');
    expect(document.querySelector('.cal-found h2')?.textContent).toBe('1 task found');
    act(() => openLeaf('reminder', 'print'));
    await passTime(400);
    await press(inTop('Show in Calendar'));
    await passTime(500);
    expect([find().value, ...lit()]).toEqual(['', 'December 2026', ['2026-12-30']]);

    // The list is the same page inside, so the calendar hears of it there as well.
    await act(async () => { window.location.hash = '#reminder'; });
    await passTime(4000);
    act(() => openLeaf('reminder', 'grades'));
    await passTime(400);
    await press(inTop('Show in Calendar'));
    await passTime(500);
    expect([window.location.hash, ...lit()]).toEqual(['#calendar', 'February 2027', ['2027-02-10']]);
  });

  it('has no way to a day where there is none, or where it is done', async () => {
    await open('/', { reminders: [{ ...PRINT, schedule: null }, { ...PRINT, id: 'done', title: 'Old one', completed: true }] });
    for (const id of ['print', 'done']) {
      act(() => openLeaf('reminder', id));
      await passTime(400);
      expect([inTop('Open in Reminders') !== undefined, inTop('Show in Calendar')]).toEqual([true, undefined]);
    }
  });

  it('says so kindly when the note is gone', async () => {
    await open('/#calendar', { notes: [] });
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
    await press(inTop('Kyber lesson'));
    expect(top().textContent).toContain('This note is not here any more.');
    expect(inTop('Open in Notes')).toBeUndefined();
  });
});

describe('one reminder that is open on its own', () => {
  const openIt = async (more: Partial<ReminderItem> = {}) => {
    await open('/#calendar', { reminders: [{ ...PRINT, ...more }] });
    await press(document.querySelector('[data-day="2026-12-30"] .cal-ev'));
  };

  it('shows when it is, its steps and its note, and ticks, which the calendar below shows as well', async () => {
    await openIt();
    expect(top().querySelector('.opened-info')!.textContent).toBe('Today, 10:00 AMWork');
    expect(top().querySelector('.section-label')!.textContent).toBe('Steps 1 of 2 done');
    await press(inTop('Toggle reminder: Print worksheets'));
    expect(saved()[0].completed).toBe(true);
    expect(theWord.now()?.words).toBe('Done: Print worksheets');
    // Nothing more can be begun with it, but the tick can be taken back right here.
    expect([inTop('Start now'), inTop('Add a step')]).toEqual([undefined, undefined]);
    await passTime(7000);
    expect(document.querySelector('.ws-stage-body .cal-ev.is-done')?.textContent).toContain('Print worksheets');
    await press(inTop('Toggle reminder: Print worksheets'));
    expect(saved()[0].completed).toBe(false);
  });

  it('gets another name, another day and another step, each saved at once', async () => {
    await openIt();
    await press(inTop(/^Edit reminder title/) ?? top().querySelector('.opened-title'));
    const field = top().querySelector<HTMLElement>('.opened-title.is-edited, .opened-title')!;
    if (field instanceof HTMLInputElement) await write(field, 'Print the worksheets');
    else {
      await act(async () => { field.textContent = 'Print the worksheets'; field.dispatchEvent(new Event('input', { bubbles: true })); });
      await act(async () => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
      await passTime();
    }
    expect(saved()[0].title).toBe('Print the worksheets');
    expect(leaves()).toEqual(['Print the worksheets']);

    await press(top().querySelector('.opened-when'));
    expect(top().querySelector('.opened-calendar.is-on')).not.toBeNull();
    await press(inTop(/^Tomorrow/));
    expect(saved()[0].schedule).toMatchObject({ date: '2026-12-31', time: '10:00' });

    await press(inTop('Add a step'));
    await write(top().querySelector<HTMLInputElement>('.sub-composer input')!, 'Take the stapler', 'a');
    await press(inTop('Add'));
    expect(steps()).toEqual(['Check the last page', 'Print 24 copies', 'Take the stapler']);
  });

  it('never loses words that were typed for a step, whatever closes it, except with Escape', async () => {
    await openIt();
    const type = async (words: string) => {
      await press(inTop('Add a step'));
      await write(top().querySelector<HTMLInputElement>('.sub-composer input')!, words, 'a');
    };
    await type('Beside it');
    await press(top().querySelector('.opened-info'));
    expect([steps().at(-1), top().querySelector('.sub-composer')]).toEqual(['Beside it', null]);
    await type('Not this one');
    await act(async () => void top().querySelector('.sub-composer input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await passTime();
    expect(steps().at(-1)).toBe('Beside it');
    await type('With the way back');
    await press(top().querySelector('.leaf-back'));
    expect([steps().at(-1), leaves()]).toEqual(['With the way back', []]);
  });

  it('says once which day it has now, when its calendar closes', async () => {
    await openIt();
    await press(top().querySelector('.opened-when'));
    await press(inTop(/^Tomorrow/));
    const said = theWord.now();
    expect(said?.words).toBe('Moved to tomorrow');
    expect(top().querySelector('.opened-calendar.is-on')).toBeNull();
    await press(top().querySelector('.opened-info'));
    expect(theWord.now()?.id).toBe(said?.id);
    await act(async () => said!.undo!());
    expect(saved()[0].schedule?.date).toBe('2026-12-30');
  });

  it('closes when it is deleted, and "Undo" brings it back', async () => {
    await openIt();
    await press(inTop('More for: Print worksheets'));
    await press(inTop('Delete'));
    await passTime(500);
    expect([leaves(), saved()]).toEqual([[], []]);
    await act(async () => theWord.now()!.undo!());
    await passTime();
    expect(saved().map(({ title }) => title)).toEqual(['Print worksheets']);
  });

  it('begins two minutes with itself, and Home says that they run', async () => {
    await openIt();
    await press(inTop('Start now'));
    expect(document.querySelector('.start-title')?.textContent).toBe('Print worksheets');
    expect(document.querySelector('.start-detail')?.textContent).toBe('Print 24 copies');
    await act(async () => window.history.back());
    await passTime();
    await act(async () => window.history.back());
    await passTime();
    await press(document.querySelector('.ws-sidebar [aria-label="Home"], .ws-sidebar [data-place="home"]'));
    expect(document.querySelector('.home-start')?.textContent).toMatch(/^Go on(2:00|1:5\d)$/);
  });
});
