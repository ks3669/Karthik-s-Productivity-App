// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../domain/reminders/types';
import { setActiveUserScopeId } from '../storage/scope';
import { useSavedReminders } from './useSavedReminders';

const store = vi.hoisted(() => ({ get: vi.fn<() => Promise<unknown>>() }));
vi.mock('../storage/localStore', () => ({ localStore: store }));

let root: Root;
/** What somebody who uses it has in hand by now. */
let all: ReminderItem[] | undefined;
function Page({ isNeeded }: { isNeeded?: boolean }) {
  all = useSavedReminders(isNeeded);
  return null;
}
const show = (isNeeded?: boolean) => act(async () => root.render(<Page isNeeded={isNeeded} />));
const say = (name: string) => act(async () => void window.dispatchEvent(new Event(`playground:${name}`)));
/** The account changes, and the app says so by itself. */
const enter = (account: string) => act(async () => setActiveUserScopeId(account));
const titles = () => all?.map(({ title }) => title);

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  store.get.mockReset().mockResolvedValue([{ id: 'rent', title: 'Rent' }]);
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});

it('reads them only while somebody needs them, and then again at every change', async () => {
  await show(false);
  await say('reminders-updated');
  expect(store.get).not.toHaveBeenCalled();
  expect(all).toBeUndefined();

  await show(true);
  expect(titles()).toEqual(['Rent']);
  store.get.mockResolvedValue([{ id: 'rent', title: 'Rent and water' }]);
  await say('reminders-updated');
  expect(titles()).toEqual(['Rent and water']);
});

it('has an answer for damaged data, and none when nothing can be read', async () => {
  store.get.mockResolvedValue([null, 'Rent', { id: 'rent', title: 'Rent' }, 7]);
  await show();
  expect(titles()).toEqual(['Rent']);
  store.get.mockResolvedValue({ broken: true });
  await say('reminders-updated');
  expect(all).toEqual([]);
  store.get.mockRejectedValue(new Error('locked'));
  await enter('next');
  expect(all).toBeUndefined();
});

it('never has those of one account for the next, and an old answer never wins', async () => {
  await show();
  await enter('first');
  expect(titles()).toEqual(['Rent']);

  const answers: Array<(value: unknown) => void> = [];
  store.get.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  await enter('second');
  expect(all).toBeUndefined();
  await say('reminders-updated');
  const newest = answers.pop()!;
  expect(answers).not.toHaveLength(0);
  await act(async () => newest([{ id: 'new', title: 'New' }]));
  await act(async () => answers.forEach((answer) => answer([{ id: 'old', title: 'Old' }])));
  expect(titles()).toEqual(['New']);
});
