// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { useHomeReminders, type HomeReminders } from './useHomeReminders';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (id: string, date: string | null = null, time: string | null = null): ReminderItem => ({
  id,
  title: `Task ${id}`,
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  schedule: date ? { date, time, repeat: 'none' } : null,
  subReminders: []
});

let home: HomeReminders;
let root: Root | null = null;
function Page() {
  home = useHomeReminders();
  return null;
}

const wait = (ms = 20) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
const inStore = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
const titles = () => home.reminders.map(({ title }) => title);
const said = () => theWord.now()?.words;

async function open(reminders?: ReminderItem[]) {
  if (reminders) window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(<Page />));
  await wait();
}
async function leave() {
  await act(async () => root?.unmount());
  root = null;
}
const undo = async () => {
  act(() => theWord.now()!.undo!());
  await wait();
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  window.localStorage.clear();
  setActiveUserScopeId(null);
  theWord.clear();
});

afterEach(async () => {
  await leave();
  setActiveUserScopeId(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the reminders on Home', () => {
  it('are the saved ones, and the example of the Reminders page is not among them', async () => {
    await open();
    expect(home.reminders).toEqual([]);
    expect(await inStore()).toEqual([]);
    await leave();

    await open([reminder('a')]);
    expect(titles()).toEqual(['Task a']);
  });

  it('are the ones of the account that is open', async () => {
    await open([reminder('a')]);
    await act(async () => setActiveUserScopeId('account-b'));
    await wait();
    expect(home.reminders).toEqual([]);
  });

  it('saves typed words with the day and time in them, says so, and takes it back', async () => {
    await open([reminder('a')]);
    let isSaved: boolean | undefined;
    await act(async () => { isSaved = await home.add('Call Sam Friday 3pm'); });
    await wait();
    expect(isSaved).toBe(true);
    expect((await inStore())[0]).toMatchObject({
      title: 'Call Sam', completed: false, schedule: { date: '2026-12-25', time: '15:00' }
    });
    expect(said()).toBe('Added for Friday, 3:00 PM');

    await undo();
    expect((await inStore()).map(({ title }) => title)).toEqual(['Task a']);
  });

  it('says that words without a day count for today', async () => {
    await open([]);
    await act(async () => { await home.add('Buy stamps'); });
    expect((await inStore())[0]).toMatchObject({ title: 'Buy stamps', tag: 'Today' });
    expect(said()).toBe('Added for today');
  });

  it('says it when words could not be saved, and saves nothing', async () => {
    await open([reminder('a')]);
    vi.spyOn(localStore, 'set').mockRejectedValue(new Error('no room'));
    let isSaved: boolean | undefined;
    await act(async () => { isSaved = await home.add('Buy stamps'); });
    expect(isSaved).toBe(false);
    expect(said()).toBe('That was not saved. Your words are still here');
    expect(theWord.now()?.undo).toBeUndefined();
    vi.restoreAllMocks();
    expect((await inStore()).map(({ title }) => title)).toEqual(['Task a']);
  });

  it('says it too when the words never came to the list, although nobody complained', async () => {
    await open([reminder('a')]);
    vi.spyOn(localStore, 'set').mockResolvedValue(undefined);
    let isSaved: boolean | undefined;
    await act(async () => { isSaved = await home.add('Buy stamps'); });
    expect(isSaved).toBe(false);
    expect(said()).toBe('That was not saved. Your words are still here');
  });

  it('moves a late one with its time, and to today without the time that is over', async () => {
    const before = [reminder('a', '2026-12-22', '08:00')];
    await open(before);
    await act(async () => home.move(home.reminders[0], '2026-12-24'));
    await wait();
    expect((await inStore())[0]).toMatchObject({ postponeCount: 1, schedule: { date: '2026-12-24', time: '08:00' } });
    expect(said()).toBe('Moved to tomorrow');
    await undo();
    expect((await inStore())[0].schedule).toEqual(before[0].schedule);

    await act(async () => home.move(home.reminders[0], '2026-12-23'));
    await wait();
    expect((await inStore())[0]).toMatchObject({ schedule: { date: '2026-12-23', time: null } });
    expect(said()).toBe('Moved to today');
    await undo();
    expect((await inStore())[0].schedule).toEqual(before[0].schedule);
  });

  it('counts "some time today" as moved once more, like any other day', async () => {
    await open([reminder('a', '2026-12-23', '08:00')]);
    await act(async () => home.move(home.reminders[0], '2026-12-23'));
    await wait();
    expect((await inStore())[0]).toMatchObject({ postponeCount: 1, schedule: { date: '2026-12-23', time: null } });
  });

  it('says what happened to all of several behind the last change, once', async () => {
    await open([reminder('a'), reminder('b')]);
    act(() => home.finish('Both done', () => home.changes.tick(home.reminders[0])));
    expect(said()).toBe('Done: Task a. Both done');
    act(() => home.changes.tick(home.reminders[1]));
    expect(said()).toBe('Done: Task b');
    await undo();
    expect((await inStore()).map(({ completed }) => completed)).toEqual([true, false]);
  });

  it('says it alone when nothing was changed, and nothing when there is nothing to say', async () => {
    await open([reminder('a')]);
    act(() => home.finish('1 done, 1 skipped'));
    expect(said()).toBe('1 done, 1 skipped');
    theWord.clear();
    act(() => home.finish(''));
    expect(theWord.now()).toBeNull();
  });
});
