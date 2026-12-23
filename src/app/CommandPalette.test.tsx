// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../core/storage/keys';
import { setActiveUserScopeId } from '../core/storage/scope';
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
  expect(names()).toEqual(['Reminders', 'Notes', 'Focus Timer', 'Home', 'Settings']);
});

it('moves with the arrow keys, around the ends too, and Enter opens the marked line', async () => {
  expect(chosen()).toBe(0);
  await key('ArrowDown');
  expect(chosen()).toBe(1);
  expect(host.querySelector('[role="status"]')?.textContent).toBe('Notes');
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
  const add = lines().find((line) => line.textContent?.includes('Add reminder'));
  await act(async () => (add as HTMLElement).click());
  await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith('reminder'));
  expect(localStorage.getItem(STORAGE_KEYS.REMINDERS)).toContain('Water the plants');
});
