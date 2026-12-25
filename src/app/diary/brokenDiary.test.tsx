// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { answerLast, closePage, key, openPage, pass, press, type, written } from '../../core/diary/testPage';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson } from '../../core/storage/scope';
import { taskFacts } from '../../domain/diary/facts';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem } from '../../domain/reminders/types';
import { NotesPage } from '../../features/notes/NotesPage';
import { open } from '../../features/reminders/diary/testPage';

// Everything that the diary works out goes wrong here. For the person nothing may be different.
const breakAll = vi.hoisted(() => async (original: () => Promise<object>) =>
  Object.fromEntries(Object.entries(await original()).map(([name, value]) =>
    [name, typeof value === 'function' ? vi.fn(() => { throw new Error('The diary is broken'); }) : value])));
vi.mock('../../domain/diary/facts', breakAll);
vi.mock('../../domain/diary/actions', breakAll);
vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: async () => null }));
vi.mock('../../core/auth/AuthContext', async (original) => ({
  ...(await original<typeof import('../../core/auth/AuthContext')>()), useAuth: () => ({ user: null, status: 'guest' })
}));

afterEach(() => closePage(/[a-z]/i));

const task = (id: string) => getLocalStorageJson<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []).find((one) => one.id === id);

it('leaves the reminders as they are', async () => {
  await open();
  await press('Toggle reminder: Call the bank');
  expect(task('bank2')).toMatchObject({ completed: true });
  await answerLast();
  expect(task('bank2')).toMatchObject({ completed: false, schedule: { date: '2027-01-04' } });
  await press('Delete reminder: Go to the gym');
  expect(task('gym3')).toBeUndefined();
  await answerLast();
  expect(task('gym3')).toBeDefined();
  await press('Pay the rent');
  await type('Edit reminder title', 'Pay the rent and the power');
  await key('Edit reminder title', 'Enter');
  expect(task('rent1')).toMatchObject({ title: 'Pay the rent and the power' });
  expect(taskFacts).toHaveBeenCalled();
  expect(written()).toEqual([]);
});

it('leaves the notes as they are', async () => {
  const notes = () => getLocalStorageJson<NoteItem[]>(STORAGE_KEYS.NOTES, []);
  await openPage(new Date(2027, 0, 5, 20), 'notes', <NotesPage onOpenReminders={() => {}} />, () => {
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    return localStore.set(STORAGE_KEYS.NOTES, [{ id: 'work2', title: 'Work', html: '<p>Budget</p>', createdAt: 1, updatedAt: 1 }]);
  });
  await press('Pin note: Work');
  expect(notes()).toMatchObject([{ id: 'work2', pinned: true }]);
  await press('New note');
  await type('Note title', 'Shopping');
  await press('Back to Notes');
  await pass(2);
  expect(notes().map(({ title }) => title).sort()).toEqual(['Shopping', 'Work']);
  await press('Delete note: Work');
  expect(notes().map(({ title }) => title)).toEqual(['Shopping']);
  await answerLast();
  expect(notes()).toHaveLength(2);
  expect(written()).toEqual([]);
});
