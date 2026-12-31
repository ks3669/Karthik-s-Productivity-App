// @vitest-environment jsdom
import { act } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddTime } from './AddTime';
import { Said } from './Said';
import { theWord } from './useSay';

let root: Root;
let onAdd = vi.fn((minutes: number) => minutes);
const draw = () => act(async () => root.render(<><AddTime onAdd={onAdd} /><button type="button">Elsewhere</button><Said /></>));
const buttons = () => [...document.querySelectorAll('button')];
const nameOf = (one: Element | null) => one?.getAttribute('aria-label') ?? one?.textContent ?? '';
const press = (name: string) => act(async () => buttons().find((one) => nameOf(one) === name)!.click());
const later = (ms = 400) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const lengths = () => [...document.querySelectorAll('.add-times button')].map((one) => one.textContent);

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  theWord.clear();
  onAdd = vi.fn((minutes: number) => minutes);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await draw();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('is one button, opens into five lengths, and is one button again after one of them', async () => {
  expect(lengths()).toEqual([]);
  await press('Add time');
  expect(lengths()).toEqual(['5', '10', '15', '30', '60']);
  await later();
  await press('Add 30 minutes');
  expect(onAdd.mock.calls).toEqual([[30]]);
  expect(lengths()).toEqual([]);
  expect(document.querySelector('.said')!.textContent).toContain('30 minutes added');
});

it('takes back what was really added, also when the clock has another length by then', async () => {
  onAdd.mockReturnValue(12);
  await press('Add time');
  await later();
  await press('Add 15 minutes');
  const first = onAdd;
  onAdd = vi.fn((minutes: number) => minutes);
  await draw();
  await press('Undo');
  expect(first.mock.calls).toEqual([[15]]);
  expect(onAdd.mock.calls).toEqual([[-12]]);
});

it('says so when there is no room for more', async () => {
  onAdd.mockReturnValue(0);
  await press('Add time');
  await later();
  await press('Add 60 minutes');
  expect(document.querySelector('.said')!.textContent).toContain('This is as long as one round can be');
  expect(buttons().map(nameOf)).not.toContain('Undo');
});

it('does not take the second press of a double tap for a length', async () => {
  await press('Add time');
  await press('Add 15 minutes');
  expect(onAdd).not.toHaveBeenCalled();
  expect(lengths()).toHaveLength(5);
  await later();
  await press('Add 15 minutes');
  await press('Add time');
  expect(lengths()).toEqual([]);
});

it('keeps the keyboard, and closes with Escape without telling the window around it', async () => {
  const heard = vi.fn();
  document.addEventListener('keydown', heard);
  buttons()[0].focus();
  await press('Add time');
  expect(nameOf(document.activeElement)).toBe('Add 5 minutes');
  await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
  expect(heard).not.toHaveBeenCalled();
  expect(nameOf(document.activeElement)).toBe('Add time');
  expect(onAdd).not.toHaveBeenCalled();
  document.removeEventListener('keydown', heard);
});

it('closes when somebody presses anywhere else', async () => {
  await press('Add time');
  await press('Elsewhere');
  expect(lengths()).toEqual([]);
});

it('stays open after the very press that opened it, although the page is drawn before that press is over', async () => {
  // A browser lets React draw between two listeners of the same press. A press from a test does not, so this does it.
  const drawNow = () => flushSync(() => {});
  document.body.addEventListener('click', drawNow);
  await press('Add time');
  expect(lengths()).toHaveLength(5);
  await press('Elsewhere');
  expect(lengths()).toEqual([]);
  document.body.removeEventListener('click', drawNow);
});
