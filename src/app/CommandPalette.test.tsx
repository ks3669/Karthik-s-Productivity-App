// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../core/storage/keys';
import { setActiveUserScopeId } from '../core/storage/scope';
import * as workspaceSearch from '../core/search/useWorkspaceSearch';
import { createEmptySchedule, toIsoDate } from '../domain/reminders/schedule';
import type { ReminderItem } from '../domain/reminders/types';
import { CommandPalette } from './CommandPalette';

let host: HTMLElement;
let root: Root;
const onNavigate = vi.fn();
const onClose = vi.fn();
const field = () => host.querySelector<HTMLInputElement>('.cmd-input')!;
const lines = () => [...host.querySelectorAll('.cmd-item')];
const names = () => lines().map((line) => line.querySelector('.cmd-label')?.textContent);
/** Another note arrives while the window is open. */
const save = (note: object) =>
  act(async () => {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES)!);
    localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify([...saved, note]));
    window.dispatchEvent(new CustomEvent('playground:notes-updated'));
  });
const chosen = () => lines().findIndex((line) => line.classList.contains('is-active'));
const key = (name: string) =>
  act(async () => field().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(async () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  localStorage.setItem('karthik_playground_seed10_v1', 'done');
  // Only mentions the word that is typed below.
  const router = { id: 'n', title: 'Router', html: '<p>Its settings are under Advanced</p>', createdAt: 1, updatedAt: 1 };
  localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify([router]));
  setActiveUserScopeId(null);
  onNavigate.mockClear();
  onClose.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<CommandPalette open onClose={onClose} onNavigate={onNavigate} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('starts with a short list of places', () => {
  expect(names()).toEqual(['Calendar', 'Reminders', 'Notes', 'Focus Timer', 'Finance', 'Home', 'Settings']);
});

it('moves with the arrow keys, around the ends too, and Enter opens the marked line', async () => {
  expect(chosen()).toBe(0);
  await key('ArrowDown');
  expect(chosen()).toBe(1);
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Reminders');
  await key('ArrowUp');
  await key('ArrowUp');
  expect(chosen()).toBe(lines().length - 1);
  await key('Enter');
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('settings');
  expect(onClose).toHaveBeenCalledOnce();
});

it('starts at the top again when another word is typed, with a place called by its name first', async () => {
  await key('ArrowDown');
  await key('ArrowDown');
  await type('settings');
  await vi.waitFor(() => expect(lines().map((line) => line.textContent).join()).toContain('Router'));
  expect(chosen()).toBe(0);
  await key('Enter');
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('settings');
});

it('finds the settings by "account" too, as their button on phones says, but a note with that name first', async () => {
  await type('account');
  await vi.waitFor(() => expect(names()).toEqual(['Settings', 'Remind me: Account', 'Start Focus Timer for: account']));
  await save({ id: 'bank', title: 'Account numbers', html: '<p>In the blue folder</p>', createdAt: 2, updatedAt: 2 });
  await vi.waitFor(() => expect(names().slice(0, 2)).toEqual(['Account numbers', 'Settings']));
  await key('ArrowDown');
  await key('Enter');
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('settings');
});

it('puts what was found before anything that changes a setting or opens another page', async () => {
  await save({ id: 'trip', title: 'About the trip', html: '<p>Two nights</p>', createdAt: 2, updatedAt: 2 });
  await type('about');
  await vi.waitFor(() => expect(names()[0]).toBe('About the trip'));
  expect(names()[1]).toBe('About the creator');
  await key('Enter');
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('notes');
});

it('keeps the chosen line when more is found a moment later', async () => {
  await type('router');
  await vi.waitFor(() => expect(names()[0]).toBe('Router'));
  await key('ArrowUp');
  expect(names()[chosen()]).toContain('Start Focus Timer');
  await save({ id: 'second', title: 'Router password', html: '<p>On the box</p>', createdAt: 3, updatedAt: 3 });
  await vi.waitFor(() => expect(names()).toContain('Router password'));
  expect(names()[chosen()]).toContain('Start Focus Timer');
});

it('offers to add what was typed as a reminder', async () => {
  await type('Water the plants');
  const add = lines().find((line) => line.textContent?.includes('Remind me: Water the plants'));
  expect(add?.querySelector('small')?.textContent).toBe('Today');
  await act(async () => (add as HTMLElement).click());
  await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith('reminder'));
  expect(localStorage.getItem(STORAGE_KEYS.REMINDERS)).toContain('Water the plants');
});

it('says when it will be before Enter adds it, and a double press adds it once', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 10) });
  await save({ id: 'call', title: 'Call the plumber', html: '<p>Under the sink</p>', createdAt: 2, updatedAt: 2 });
  await type('call mom friday 3pm');
  // The note only has one of the words, so it does not come before what was clearly meant.
  await vi.waitFor(() => expect(names()).toContain('Call the plumber'));
  expect(names()[0]).toBe('Remind me: Call mom');
  expect(lines()[0].querySelector('small')?.textContent).toBe('Friday, 3:00 PM');
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Remind me: Call mom, Friday, 3:00 PM');
  await key('Enter');
  await key('Enter');
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.REMINDERS)!).filter((item: { title: string }) => item.title === 'Call mom');
  expect(saved).toHaveLength(1);
  expect(saved[0].schedule).toMatchObject({ date: '2026-12-25', time: '15:00' });
  vi.useRealTimers();
});

it('finds first what has all of the words, also when one of them is a day', async () => {
  await save({ id: 'summer', title: 'Packing list', html: '<p>Hat, sun cream, towel</p>', createdAt: 2, updatedAt: 2 });
  await type('sun cream');
  await vi.waitFor(() => expect(names()[0]).toBe('Packing list'));
  expect(names()).toContain('Remind me: Sun cream');
});

it('starts a note with everything when the words are too long for a reminder', async () => {
  const long = 'Everything about the heating. '.repeat(20).trim();
  await type(long);
  // The line shows the title that the note will have.
  const title = 'Everything about the heating. Everything about the heating. Everything about…';
  await vi.waitFor(() => expect(names()[0]).toBe(`Start a note: ${title}`));
  expect(names().some((name) => name?.startsWith('Remind me:'))).toBe(false);
  await key('Enter');
  await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledExactlyOnceWith('notes'));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTES)!)[0]).toMatchObject({ title, html: `<p>${long}</p>` });
  expect(localStorage.getItem(STORAGE_KEYS.REMINDERS) ?? '').not.toContain('heating');
});

it('makes the found words strong, and stays calm when one letter fits nothing', async () => {
  await type('router');
  await vi.waitFor(() => expect(host.querySelector('.cmd-label mark')?.textContent).toBe('Router'));
  await type('x');
  expect(names()).toEqual([]);
  await key('ArrowDown');
  await key('Enter');
  expect(onNavigate).not.toHaveBeenCalled();
});

it('strikes through what is done already, as every list does', async () => {
  const schedule = { enabled: false, date: '', time: '', repeat: 'none' };
  const walk = { id: 'walk', title: 'Morning walk', tag: 'General', completed: true, createdAt: 1, subReminders: [], schedule };
  await act(async () => {
    localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([walk, { ...walk, id: 'dog', title: 'Walk the dog', completed: false }]));
    window.dispatchEvent(new CustomEvent('playground:reminders-updated'));
  });
  await type('walk');
  await vi.waitFor(() => expect(names().slice(0, 2).sort()).toEqual(['Morning walk', 'Walk the dog']));
  const line = (name: string) => lines().find((el) => el.textContent?.includes(name))!;
  expect(line('Morning walk').querySelector('.is-done')?.textContent).toBe('Morning walk');
  expect(line('Morning walk').querySelector('small')?.textContent).toBe('Done reminder');
  expect(line('Walk the dog').querySelector('.is-done')).toBeNull();
  expect(line('Walk the dog').querySelector('small')?.textContent).toBe('Reminder');
});

it('says the day of a found one like a person, and of one that repeats when it is due', async () => {
  const now = new Date();
  const day = (away: number) => toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + away));
  const walk = (id: string, title: string, date: string | null, more: Partial<ReminderItem> = {}): ReminderItem => ({
    id, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: { ...createEmptySchedule(), date, time: '17:00' }, ...more
  });
  await act(async () => {
    localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([
      walk('late', 'Walk with Mia', day(-1)),
      walk('daily', 'Walk the dog', day(-30), { schedule: { ...createEmptySchedule(), date: day(-30), repeat: 'daily' } }),
      walk('done', 'Walk home', day(-1), { completed: true }),
      null
    ]));
    window.dispatchEvent(new CustomEvent('playground:reminders-updated'));
  });
  await type('walk');
  const said = (name: string) => lines().find((el) => el.textContent?.includes(name))?.querySelector('small')?.textContent;
  await vi.waitFor(() => expect(said('Walk with Mia')).toBe('Reminder, Yesterday, 5:00 PM'));
  expect(said('Walk the dog')).toBe('Reminder, Today, daily');
  expect(said('Walk home')).toBe('Done reminder, Yesterday, 5:00 PM');
});

it('says when a related one is, and that it was found by its meaning', async () => {
  const search = workspaceSearch.useWorkspaceSearch;
  const checkup = {
    id: 'teeth', title: 'Dentist', tag: 'General' as const, completed: false, scheduleLabel: 'Tomorrow · 3:00 PM', matchedTerms: [], score: 1, related: true
  };
  const spy = vi.spyOn(workspaceSearch, 'useWorkspaceSearch').mockImplementation((...given) => ({
    ...search(...given),
    reminders: [checkup, { ...checkup, id: 'gums', title: 'Gums', completed: true }]
  }));
  await type('toothache');
  await vi.waitFor(() => expect(names()).toContain('Dentist'));
  const line = lines().find((el) => el.textContent?.includes('Dentist'))!;
  expect([...line.querySelectorAll('small')].map((el) => el.textContent?.trim())).toEqual(['Tomorrow, 3:00 PM', 'Related reminder']);
  expect(line.querySelector('.ai')?.textContent).toBe('Related reminder');
  // It is struck through for the eyes. Somebody who hears the page is told as well.
  const done = lines().find((el) => el.textContent?.includes('Gums'))!;
  expect(done.querySelector('.is-done')?.textContent).toBe('Gums');
  expect(done.querySelector('small:last-of-type')?.textContent).toBe('Done, Related reminder');
  spy.mockRestore();
});
