// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { localBridgeFetch } from '../../../core/bridge/localBridge';
import { getLocalStorageJson, setActiveUserScopeId } from '../../../core/storage/scope';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useReminders } from './useReminders';

vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));

const reminder = (id: string, title: string): ReminderItem =>
  ({ id, title, tag: 'General', completed: false, createdAt: 1, updatedAt: 1, schedule: null, subReminders: [] });
const state = (list: ReminderItem[]) => list.map(({ title, completed }) => `${completed ? 'x' : '-'} ${title}`);
const stored = () => state(getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []));
let page: ReturnType<typeof useReminders>;
let root: ReturnType<typeof createRoot>;
function Page() {
  page = useReminders();
  return null;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  setActiveUserScopeId('synthetic');
  await localStore.set(STORAGE_KEYS.REMINDERS, [reminder('1', 'Water the plants'), reminder('2', 'Pay rent')]);
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Page />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

it('keeps what is done while the page is still reading', async () => {
  const get = localStore.get.bind(localStore);
  let answer!: () => void;
  const late = new Promise<void>((resolve) => { answer = resolve; });
  const slow = vi.spyOn(localStore, 'get').mockImplementation(async (key, fallback) => {
    const value = await get(key, fallback);
    await late;
    return value;
  });
  await act(async () => { window.dispatchEvent(new Event('playground:storage-scope-changed')); });
  act(() => page.toggleReminder('2'));
  act(() => { page.addReminder('Added meanwhile', 'General'); });
  await act(async () => answer());
  slow.mockRestore();
  await settle();
  expect(state(page.reminders)).toEqual(['- Added meanwhile', '- Water the plants', 'x Pay rent']);
  // The next change is saved together with those, so the page must not have gone back.
  act(() => page.toggleReminder('1'));
  expect(stored()).toEqual(['- Added meanwhile', 'x Water the plants', 'x Pay rent']);
});

it('keeps a reminder that another tab added when something is ticked here', async () => {
  const [first, second] = page.reminders;
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: [first, second] }, { items: [reminder('3', 'From the other tab'), first, second] });
  // This page has not heard of it yet.
  act(() => page.toggleReminder('1'));
  expect(stored()).toEqual(['- From the other tab', 'x Water the plants', '- Pay rent']);
  await settle();
  expect(state(page.reminders)).toEqual(stored());
});

it('tells the helper on the Mac since when a rhythm counts that was saved without a day, and saves it as it is', async () => {
  const weekly = { date: null, time: '09:00', repeat: 'weekly' } as const;
  act(() => { page.addReminder('Call the club', 'General', weekly); });
  await settle();
  const [saved] = getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
  expect(saved.schedule).toEqual(weekly);
  const [address, sent] = vi.mocked(localBridgeFetch).mock.lastCall!;
  expect(address).toBe('/api/reminders');
  const { reminders } = JSON.parse(String(sent?.body)) as { reminders: ReminderItem[] };
  expect(reminders.map(({ title, schedule }) => [title, schedule])).toEqual([
    ['Call the club', { ...weekly, date: toIsoDate(new Date(saved.createdAt!)) }],
    ['Water the plants', null],
    ['Pay rent', null]
  ]);
});
