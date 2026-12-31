// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { TaskLine } from './TaskLine';

const store = vi.hoisted(() => ({ get: vi.fn<(key: string) => Promise<unknown>>() }));
vi.mock('../../../core/storage/localStore', () => ({ localStore: store }));

let host: HTMLElement;
let root: Root;
const reminder = (title: string) => ({ id: title, title, tag: 'General', completed: false, subReminders: [], schedule: null });
const THREE = ['Water the plants', 'Sort the photos', 'Write to Mia'].map(reminder);

function Page({ start = '' }: { start?: string }) {
  const [task, setTask] = useState(start);
  return <TaskLine task={task} onTask={setTask} />;
}
const show = (start?: string) => act(async () => root.render(<Page start={start} />));
const field = () => host.querySelector('textarea')!;
const lines = () => [...host.querySelectorAll('[role="option"]')].map((el) => el.querySelector('span')!.textContent);
const isOpen = () => field().getAttribute('aria-expanded') === 'true';
const marked = () => host.querySelector('[role="option"][aria-selected="true"] span')?.textContent;
const enter = () => act(async () => field().focus());
const key = (name: string, extra: KeyboardEventInit = {}) =>
  act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...extra })));
const type = (words: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), words);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  store.get.mockReset().mockImplementation(async (name) => (name === STORAGE_KEYS.REMINDERS ? THREE : null));
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});

it('opens the reminders when somebody goes into the line, and not before', async () => {
  await show();
  expect(isOpen()).toBe(false);
  expect(lines()).toEqual([]);
  await enter();
  expect(isOpen()).toBe(true);
  expect(lines()).toEqual(['Water the plants', 'Sort the photos', 'Write to Mia']);
  expect(host.querySelector('[role="listbox"]')!.id).toBe(field().getAttribute('aria-controls'));
});

it('gives only what is late the honey colour of late things', async () => {
  const day = (date: string) => ({ date, time: null, repeat: 'none' });
  store.get.mockResolvedValue([
    { ...reminder('Send the invoice'), schedule: day('2020-01-02') },
    { ...reminder('Sort the photos') }
  ]);
  await show();
  await enter();
  expect(lines()).toEqual(['Send the invoice', 'Sort the photos']);
  expect([...host.querySelectorAll('.is-late')].map((when) => when.textContent)).toEqual(['since Jan 2, 2020']);
});

it('takes a reminder over with one press, and the keyboard is free for the clock again', async () => {
  await show();
  await enter();
  await act(async () => host.querySelectorAll<HTMLElement>('[role="option"]')[1].click());
  expect(field().value).toBe('Sort the photos');
  expect(document.activeElement).toBe(document.body);
  expect(isOpen()).toBe(false);
  await enter();
  expect(lines()).toEqual(['Water the plants', 'Write to Mia']);
});

it('is worked with the arrows and Enter, round and round', async () => {
  await show();
  await enter();
  expect(field().getAttribute('aria-activedescendant')).toBeNull();
  await key('ArrowDown');
  expect(marked()).toBe('Water the plants');
  expect(host.querySelector('[aria-selected="true"]')!.id).toBe(field().getAttribute('aria-activedescendant'));
  await key('ArrowUp');
  expect(marked()).toBe('Write to Mia');
  await key('ArrowDown');
  expect(marked()).toBe('Water the plants');
  await key('Enter');
  expect(field().value).toBe('Water the plants');
  expect(document.activeElement).toBe(document.body);
});

it('starts at the last one with the arrow up', async () => {
  await show();
  await enter();
  await key('ArrowUp');
  expect(marked()).toBe('Write to Mia');
});

it('keeps the own words with Enter or Escape', async () => {
  await show();
  for (const leave of ['Enter', 'Escape']) {
    await enter();
    await type(`Read, then ${leave}`);
    await key(leave);
    expect(field().value).toBe(`Read, then ${leave}`);
    expect(document.activeElement).toBe(document.body);
  }
});

it('keeps the own words on Enter, also when the mouse lies over a reminder', async () => {
  const moveOver = (index: number) =>
    act(async () => void host.querySelectorAll('[role="option"]')[index].dispatchEvent(new MouseEvent('pointermove', { bubbles: true })));
  await show();
  await enter();
  await type('o');
  await moveOver(1);
  expect(marked()).toBeUndefined();
  await key('Enter');
  expect(field().value).toBe('o');

  // Once the arrows are in the list there is one mark, and the mouse takes it along.
  await enter();
  await key('ArrowDown');
  await moveOver(2);
  expect(marked()).toBe('Write to Mia');
});

it('looks for typed words, but not for those that stood there already', async () => {
  await show('Photos');
  await enter();
  expect(lines()).toHaveLength(3);
  await type('PLANTS');
  expect(lines()).toEqual(['Water the plants']);
  await type('nothing like it');
  expect(isOpen()).toBe(false);
});

it('leaves the keys of somebody who writes in Japanese or Chinese alone', async () => {
  await show();
  await enter();
  await key('ArrowDown', { isComposing: true });
  await key('Enter', { isComposing: true });
  expect(marked()).toBeUndefined();
  expect(document.activeElement).toBe(field());
});

it('stays a plain line when there are no reminders or they cannot be read', async () => {
  for (const answer of [async () => [], async () => null, () => Promise.reject(new Error('locked'))]) {
    store.get.mockImplementation(answer);
    await show();
    await enter();
    await type('My own words');
    expect(isOpen()).toBe(false);
    expect(field().value).toBe('My own words');
    await key('Escape');
  }
});

it('shows a change from another tab, and never the reminders of one account to the next', async () => {
  setActiveUserScopeId('first');
  await show();
  await enter();
  expect(lines()).toHaveLength(3);

  store.get.mockResolvedValue([reminder('Only this one')]);
  await act(async () => void window.dispatchEvent(new Event('playground:reminders-updated')));
  expect(lines()).toEqual(['Only this one']);

  // The next account is there, and its reminders are not read yet.
  let answer = (_: unknown) => {};
  store.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await act(async () => {
    setActiveUserScopeId('second');
    window.dispatchEvent(new Event('playground:storage-scope-changed'));
  });
  await type('');
  expect(isOpen()).toBe(false);
  expect(lines()).toEqual([]);
  await act(async () => answer([reminder('Of the second')]));
  expect(lines()).toEqual(['Of the second']);
});

it('shows the newest answer, also when an older one arrives after it', async () => {
  const answers: Array<(value: unknown) => void> = [];
  store.get.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  await show();
  await enter();
  await act(async () => void window.dispatchEvent(new Event('playground:reminders-updated')));
  await act(async () => answers.at(-1)!([reminder('New')]));
  await act(async () => answers.slice(0, -1).forEach((answer) => answer([reminder('Old')])));
  expect(lines()).toEqual(['New']);
});

it('takes a reminder of any length over as it is, and makes one line of pasted lines', async () => {
  const long = 'Think about taking the context outside of the window, and what that means for the chapter on memory. '.repeat(4).trim();
  store.get.mockResolvedValue([reminder(long)]);
  await show();
  await enter();
  await act(async () => host.querySelector<HTMLElement>('[role="option"]')!.click());
  expect(field().value).toBe(long);
  await type('Buy milk\n  and bread\r\nand jam');
  expect(field().value).toBe('Buy milk and bread and jam');
});
