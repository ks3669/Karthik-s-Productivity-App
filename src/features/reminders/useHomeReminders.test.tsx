// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { setActiveUserScopeId } from '../../core/storage/scope';
import { theWord } from '../../core/ui/useSay';
import type { ReminderItem } from '../../domain/reminders/types';
import { useOwnOrder } from './hooks/useOwnOrder';
import { useHomeReminders } from './useHomeReminders';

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

let home: ReturnType<typeof useHomeReminders>;
let root: Root | null = null;
function Page() {
  home = useHomeReminders();
  return null;
}

const wait = (ms = 20) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
const inStore = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
const titles = () => home.all.map(({ title }) => title);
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
    expect(home.all).toEqual([]);
    expect(await inStore()).toEqual([]);
    await leave();

    await open([reminder('a')]);
    expect(titles()).toEqual(['Task a']);
  });

  it('are the ones of the account that is open', async () => {
    await open([reminder('a')]);
    await act(async () => setActiveUserScopeId('account-b'));
    await wait();
    expect(home.all).toEqual([]);
  });

  it('say when they were read, because a day that was not read yet would look empty', async () => {
    const seen: boolean[] = [];
    const Watcher = () => {
      home = useHomeReminders();
      seen.push(home.isRead);
      return null;
    };
    const watch = async () => {
      seen.length = 0;
      root = createRoot(document.createElement('div'));
      await act(async () => root!.render(<Watcher />));
      await wait();
      return [seen[0], seen.at(-1)];
    };
    // Nothing is saved: that is only known after the storage was asked.
    expect(await watch()).toEqual([false, true]);
    await leave();
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([reminder('a')]));
    expect(await watch()).toEqual([true, true]);
    await leave();
    // They come later, as for an account that is still being loaded. Then both are there together.
    window.localStorage.clear();
    vi.spyOn(localStore, 'get').mockImplementation(async (key, fallback) =>
      key === STORAGE_KEYS.REMINDERS ? ([reminder('late')] as typeof fallback) : fallback);
    expect(await watch()).toEqual([false, true]);
    expect(titles()).toEqual(['Task late']);
  });

  it('are never called read when the storage cannot be read', async () => {
    vi.spyOn(localStore, 'get').mockRejectedValue(new Error('not available'));
    const quiet = (event: PromiseRejectionEvent) => event.preventDefault();
    window.addEventListener('unhandledrejection', quiet);
    const complaints: unknown[] = [];
    const note = (reason: unknown) => void complaints.push(reason);
    process.on('unhandledRejection', note);
    await open();
    expect(home.isRead).toBe(false);
    process.off('unhandledRejection', note);
    window.removeEventListener('unhandledrejection', quiet);
  });

  it('come with the order somebody gave them on the Reminders page', async () => {
    let give: ReturnType<typeof useOwnOrder>['giveOrder'];
    const Both = () => {
      home = useHomeReminders();
      give = useOwnOrder(home.all, home.now).giveOrder;
      return null;
    };
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([reminder('a'), reminder('b')]));
    root = createRoot(document.createElement('div'));
    await act(async () => root!.render(<Both />));
    expect(home.order).toEqual({});
    act(() => give({ today: ['b', 'a'] }));
    expect(home.order).toEqual({ today: ['b', 'a'] });
    act(() => give({}));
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

  it('takes back only its own one when another tab adds one in the same moment', async () => {
    await open([reminder('a')]);
    const change = localStore.change;
    vi.spyOn(localStore, 'change').mockImplementationOnce(async (...mine) => {
      await change(...mine);
      const items = await inStore();
      await change(STORAGE_KEYS.REMINDERS, { items }, { items: [reminder('theirs', '2026-12-26'), ...items] });
    });
    await act(async () => { await home.add('Buy stamps'); });
    await wait();
    const saved = async () => (await inStore()).map(({ title }) => title);
    expect(await saved()).toEqual(['Task theirs', 'Buy stamps', 'Task a']);
    expect(said()).toBe('Added for today');

    await undo();
    expect(await saved()).toEqual(['Task theirs', 'Task a']);
  });

  it('keeps a day and a time that somebody pressed for the words', async () => {
    await open([]);
    await act(async () => void (await home.add('Call Sam Jan 38 3pm', { title: 'Call Sam', date: '2027-01-08', time: '15:00', tag: 'General' })));
    await wait();
    expect(home.all).toEqual([expect.objectContaining({ title: 'Call Sam', schedule: expect.objectContaining({ date: '2027-01-08', time: '15:00' }) })]);
  });

  it('makes a reminder of every line, thousands of them too, and takes all of them back with one press', async () => {
    await open([reminder('a')]);
    const lines = Array.from({ length: 1200 }, (_, at) => (at === 1 ? 'Call Sam Friday 3pm' : `Read page ${at + 1}`));
    let isSaved = false;
    await act(async () => { isSaved = await home.addMany(lines); });
    await wait();
    expect([isSaved, home.all.length, said()]).toEqual([true, 1201, '1,200 reminders added']);
    expect(titles().slice(0, 3)).toEqual(['Read page 1', 'Call Sam', 'Read page 3']);
    expect(home.all[1].schedule).toMatchObject({ date: '2026-12-25', time: '15:00' });
    // One that was added since stays.
    await act(async () => void (await home.add('Buy stamps')));
    await act(async () => void (await home.addMany(['One', 'Two'])));
    await wait();
    await undo();
    expect(titles().slice(0, 2)).toEqual(['Buy stamps', 'Read page 1']);
    expect((await inStore()).length).toBe(1202);
    // They are not in the bin, and another device does not bring them back.
    const bin = await localStore.get<Array<{ title: string; purged?: boolean }>>(STORAGE_KEYS.REMINDERS_TRASH, []);
    expect(bin.map(({ title, purged }) => [title, purged])).toEqual([['One', true], ['Two', true]]);
  });

  it('says it when the lines could not be saved, and saves none of them', async () => {
    await open([reminder('a')]);
    vi.spyOn(localStore, 'change').mockRejectedValue(new Error('The storage is full.'));
    let isSaved = true;
    await act(async () => { isSaved = await home.addMany(['One', 'Two']); });
    await wait();
    expect([isSaved, titles(), said()]).toEqual([false, ['Task a'], 'That was not saved. Your lines are still here']);
  });

  it('says that words without a day count for today', async () => {
    await open([]);
    await act(async () => { await home.add('Buy stamps'); });
    expect((await inStore())[0]).toMatchObject({ title: 'Buy stamps', tag: 'Today' });
    expect(said()).toBe('Added for today');
  });

  it('says it when words could not be saved, and saves nothing', async () => {
    await open([reminder('a')]);
    vi.spyOn(localStore, 'change').mockRejectedValue(new Error('no room'));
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
    vi.spyOn(localStore, 'change').mockResolvedValue(undefined);
    let isSaved: boolean | undefined;
    await act(async () => { isSaved = await home.add('Buy stamps'); });
    expect(isSaved).toBe(false);
    expect(said()).toBe('That was not saved. Your words are still here');
  });

  it('moves a late one with its time, and to today without the time that is over', async () => {
    const before = [reminder('a', '2026-12-22', '08:00')];
    await open(before);
    await act(async () => home.move(home.all[0], '2026-12-24'));
    await wait();
    expect((await inStore())[0]).toMatchObject({ postponeCount: 1, schedule: { date: '2026-12-24', time: '08:00' } });
    expect(said()).toBe('Moved to tomorrow');
    await undo();
    expect((await inStore())[0].schedule).toEqual(before[0].schedule);

    await act(async () => home.move(home.all[0], '2026-12-23'));
    await wait();
    expect((await inStore())[0]).toMatchObject({ schedule: { date: '2026-12-23', time: null } });
    expect(said()).toBe('Moved to today');
    await undo();
    expect((await inStore())[0].schedule).toEqual(before[0].schedule);
  });

  it('counts "some time today" as moved once more, like any other day', async () => {
    await open([reminder('a', '2026-12-23', '08:00')]);
    await act(async () => home.move(home.all[0], '2026-12-23'));
    await wait();
    expect((await inStore())[0]).toMatchObject({ postponeCount: 1, schedule: { date: '2026-12-23', time: null } });
  });

  it('says what happened to all of several behind the last change, once', async () => {
    await open([reminder('a'), reminder('b')]);
    act(() => home.finish('Both done', () => home.tick(home.all[0])));
    expect(said()).toBe('Done: Task a. Both done');
    act(() => home.tick(home.all[1]));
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
