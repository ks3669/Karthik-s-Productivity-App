// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { hydrateUserWorkspaceFromServer, localStore, pushUserWorkspaceToServer } from '../../../core/storage/localStore';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import { getOverdueReminders } from '../../../domain/reminders/overdue';
import { putDown as putDownAt, type PlaceGroup } from '../../../domain/reminders/putDown';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { addDays } from '../../../domain/reminders/occurrence';
import { toIsoDate } from '../../../domain/reminders/schedule';
import { useOwnOrder } from './useOwnOrder';
import { useReminderChanges } from './useReminderChanges';
import { useReminders } from './useReminders';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (id: string, extra: Partial<ReminderItem> = {}): ReminderItem => ({
  id,
  title: `Task ${id}`,
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  schedule: null,
  subReminders: [],
  ...extra
});
const on = (date: string, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date,
  time,
  repeat: 'none',
  ...more
});

const STEPS = [
  { id: 's', title: 'Count the money', completed: true },
  { id: 't', title: 'Get a receipt', completed: false }
];
/** Every Monday at eight, and the last one was never ticked. */
const rent = (extra: Partial<ReminderItem> = {}) =>
  reminder('rent', { schedule: on('2026-12-07', '08:00', { repeat: 'weekly', weeklyDays: [1] }), ...extra });
/** Every day at eight. The one of today is late, and tomorrow it comes again anyway. */
const pills = () => reminder('pills', { schedule: on('2026-12-01', '08:00', { repeat: 'daily' }) });

interface Said {
  words: string;
  undo?: () => void;
  also?: { label: string; run: () => void };
}
let said: Said[] = [];
let lit: string[][] = [];
const learnCategory = vi.fn(async () => undefined);
const show = vi.fn();
/** Whether the page can see a row without scrolling. */
const inSight = vi.fn((_id: string) => true);
let page: ReturnType<typeof useReminderChanges> & {
  saved: ReturnType<typeof useReminders>;
  own: ReturnType<typeof useOwnOrder>;
};
let root: Root | null = null;
/** A page like Home gives nothing but a way to say it. */
let onlySays = false;

function Page() {
  const saved = useReminders();
  const own = useOwnOrder(saved.reminders, NOW);
  const say = (words: string, options: Omit<Said, 'words'> = {}) => void said.push({ words, ...options });
  const all = { ...own, say, light: (ids: string[]) => void lit.push(ids), show, inSight, learnCategory };
  const changes = useReminderChanges(saved, onlySays ? { say } : all);
  page = { ...changes, saved, own };
  return null;
}

/** Carries one into a group and puts it down between two others. */
const putDown = (id: string, group: PlaceGroup, above: string | null, below: string | null) => {
  const listed = new Map(inOneList(groupByDay(page.saved.reminders, NOW)).map((item) => [item.reminder.id, item]));
  const at = (one: string | null) => (one && listed.get(one)) || null;
  const becomes = putDownAt(listed.get(id)!, { group, above: at(above), below: at(below) }, NOW);
  if ('refuses' in becomes) throw new Error(becomes.refuses);
  page.changes.putDown(id, becomes, { above, below });
};

const wait = (ms = 0) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });
const get = (id: string) => page.saved.reminders.find((one) => one.id === id)!;
const last = () => said[said.length - 1];
/** What the page counts as "from earlier". */
const late = () => getOverdueReminders(page.saved.activeReminders, NOW);
const when = (all: ReminderItem[]) =>
  all.map(({ title, schedule }) => [title, schedule?.date, schedule?.time, schedule?.repeat]);
/** Presses "Undo". What takes longer, like asking the server, goes on after it. */
const undo = () => act(() => { last().undo!(); });
const order = () => page.saved.reminders.map(({ id }) => id).join('');
/** What is really saved, without the moment of the last change, which is always a new one. */
const inStore = async () =>
  (await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, [])).map(({ updatedAt: _, ...rest }) => JSON.parse(JSON.stringify(rest)));

async function open() {
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(<Page />));
  await wait(20);
}

/** Does something, takes it back, and expects the saved reminders to be what they were. */
async function thereAndBack(change: () => void, words: string, later = 0) {
  const before = await inStore();
  act(change);
  await wait();
  expect(last().words).toBe(words);
  const changed = await inStore();
  expect(changed).not.toEqual(before);
  vi.setSystemTime(Date.now() + later);
  undo();
  await wait(30);
  expect(await inStore()).toEqual(before);
  return changed;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  window.localStorage.clear();
  setActiveUserScopeId(null);
  said = [];
  lit = [];
  onlySays = false;
  learnCategory.mockClear();
  show.mockClear();
  inSight.mockReset().mockReturnValue(true);
});

afterEach(async () => {
  act(() => page.own.giveOrder({}));
  await act(async () => root?.unmount());
  root = null;
  setActiveUserScopeId(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('a change on the page', () => {
  const start = async (...reminders: ReminderItem[]) => {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS_TRASH, '[]');
    await open();
    expect(order()).toBe(reminders.map(({ id }) => id).join(''));
  };

  it('is said with the day it leads to, and can be taken back', async () => {
    await start(reminder('a', { schedule: on('2026-12-24', '15:00'), postponeCount: 1, lastPostponedAt: 5 }), reminder('b'));
    const changed = await thereAndBack(
      () => page.changes.schedule(get('a'), on('2026-12-26', '15:00')),
      'Moved to Saturday'
    );
    expect(changed[0]).toMatchObject({ schedule: on('2026-12-26', '15:00'), postponeCount: 2 });
    expect(last().also).toBeUndefined();
    expect(lit).toEqual([['a']]);

    await thereAndBack(() => page.changes.schedule(get('a'), null), 'Any day is fine now');
    await thereAndBack(() => page.changes.schedule(get('b'), on('2026-12-24')), 'Moved to tomorrow');
  });

  it('is said once for a calendar that stayed open for several presses', async () => {
    await start(reminder('a'));
    const before = get('a');
    const saved = await inStore();
    for (const schedule of [on('2026-12-24'), on('2026-12-25'), on('2026-12-25', '10:00')]) {
      act(() => page.saved.updateReminderSchedule('a', schedule));
    }
    expect(said).toEqual([]);
    act(() => page.changes.scheduledSince(before));
    expect(last().words).toBe('Set for Friday, 10:00 AM');
    undo();
    expect(await inStore()).toEqual(saved);

    act(() => page.changes.scheduledSince(get('a')));
    expect(said).toHaveLength(1);
  });

  it('offers to take the other late ones along, to any day, and brings all of them back', async () => {
    await start(
      reminder('a', { schedule: on('2026-12-22', '17:00') }),
      reminder('b', { schedule: on('2026-12-20') }),
      reminder('c', { schedule: on('2026-12-23', '09:00') }),
      reminder('d', { schedule: on('2026-12-23', '18:00') }),
      // It began long ago, but its next time is this evening. So it is not late.
      reminder('e', { schedule: on('2026-12-01', '20:00', { repeat: 'daily' }) })
    );
    const before = await inStore();
    for (const [day, words] of [['2026-12-24', 'tomorrow'], ['2026-12-26', 'Saturday'], ['2026-12-28', 'Monday']]) {
      act(() => page.changes.schedule(get('a'), on(day, '17:00')));
      expect(last()).toMatchObject({ words: `Moved to ${words}`, also: { label: 'Move the other 2 late ones too' } });
      act(() => last().also!.run());
      await wait();
      expect(last().words).toBe(`All 3 moved to ${words}`);
      expect(lit[lit.length - 1]).toEqual(['a', 'b', 'c']);
      expect(page.saved.reminders.map((one) => one.schedule?.date)).toEqual([day, day, day, '2026-12-23', '2026-12-01']);
      undo();
      await wait();
      expect(await inStore()).toEqual(before);
    }
  });

  it('moves all late ones at once', async () => {
    await start(reminder('a', { schedule: on('2026-12-22', '17:00') }), reminder('b', { schedule: on('2026-12-20') }));
    await thereAndBack(
      () => page.changes.moveTogether(page.saved.reminders, 'tomorrow'),
      'Both moved to tomorrow'
    );
  });

  it('moves only the missed turn of one that repeats, and brings both back with one Undo', async () => {
    await start(rent({ subReminders: STEPS }), reminder('b'));
    const changed = await thereAndBack(
      () => page.changes.moveTogether(late(), 'today'),
      'Moved to today, and it comes back on Monday'
    );
    // Eight o'clock is over for today, and it stays for all the Mondays to come.
    expect(when(changed)).toEqual([
      ['Task rent', '2026-12-23', null, 'none'],
      ['Task rent', '2026-12-28', '08:00', 'weekly'],
      ['Task b', undefined, undefined, undefined]
    ]);
    expect(changed[0].subReminders).toEqual(STEPS);
    expect(changed[1].subReminders.map(({ completed }: { completed: boolean }) => completed)).toEqual([false, false]);
    expect(lit.at(-1)).toEqual([changed[0].id, 'rent']);
    expect(page.saved.trashedReminders).toEqual([]);
  });

  it('moves several at once, to any day, also when some of them repeat', async () => {
    await start(
      reminder('a', { schedule: on('2026-12-22', '17:00') }),
      rent(),
      reminder('mia', { schedule: on('2019-12-22', null, { repeat: 'yearly' }) }),
      pills()
    );
    expect(late().map(({ id }) => id)).toEqual(['a', 'rent', 'mia']);
    const isSaved = vi.fn();
    window.addEventListener('playground:reminders-updated', isSaved);
    for (const [to, day, name] of [
      ['today', '2026-12-23', 'today'],
      ['tomorrow', '2026-12-24', 'tomorrow'],
      [{ day: '2026-12-29' }, '2026-12-29', 'Tuesday']
    ] as const) {
      isSaved.mockClear();
      const changed = await thereAndBack(() => page.changes.moveTogether(late(), to), `All 3 moved to ${name}, just this once`, 1000);
      // Once for all of them, and once for the way back.
      expect(isSaved).toHaveBeenCalledTimes(2);
      expect(when(changed)).toEqual([
        ['Task a', day, '17:00', 'none'],
        ['Task rent', day, to === 'today' ? null : '08:00', 'none'],
        ['Task rent', '2026-12-28', '08:00', 'weekly'],
        ['Task mia', day, null, 'none'],
        ['Task mia', '2027-12-22', null, 'yearly'],
        ['Task pills', '2026-12-01', '08:00', 'daily']
      ]);
    }
    window.removeEventListener('playground:reminders-updated', isSaved);
  });

  it('goes on with the next turn of a rhythm that comes on that day anyway', async () => {
    const thursdays = on('2026-12-03', '08:00', { repeat: 'weekly', weeklyDays: [4] });
    await start(reminder('a', { schedule: thursdays, subReminders: STEPS }));
    const changed = await thereAndBack(() => page.changes.moveTogether(late(), 'tomorrow'), 'It comes back tomorrow');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ schedule: { ...thursdays, date: '2026-12-24' }, subReminders: STEPS });
  });

  it('takes the other late ones along, also those that repeat', async () => {
    await start(reminder('a', { schedule: on('2026-12-22', '17:00') }), rent(), pills());
    const before = await inStore();
    act(() => page.changes.schedule(get('a'), on('2026-12-24', '17:00')));
    expect(last()).toMatchObject({ words: 'Moved to tomorrow', also: { label: 'Move the other late one too' } });
    act(() => last().also!.run());
    await wait();
    expect(last().words).toBe('Both moved to tomorrow, just this once');
    expect(when(await inStore())).toEqual([
      ['Task a', '2026-12-24', '17:00', 'none'],
      ['Task rent', '2026-12-24', '08:00', 'none'],
      ['Task rent', '2026-12-28', '08:00', 'weekly'],
      ['Task pills', '2026-12-01', '08:00', 'daily']
    ]);
    expect(lit.at(-1)).toEqual(['a', page.saved.reminders[1].id, 'rent']);
    undo();
    await wait();
    expect(await inStore()).toEqual(before);

    // The one of today at eight is late as well, so moving that one offers the same. It went there for good,
    // so what is said then is only about the other two.
    act(() => page.changes.schedule(get('pills'), on('2026-12-24', '08:00', { repeat: 'daily' })));
    expect(last()).toMatchObject({ words: 'Moved to tomorrow', also: { label: 'Move the other 2 late ones too' } });
    act(() => last().also!.run());
    expect(last().words).toBe('Both moved to tomorrow, just this once');
    expect(get('pills').schedule?.date).toBe('2026-12-24');
    undo();
    await wait();
    expect(await inStore()).toEqual(before);
  });

  it('keeps what was ticked between the move and Undo', async () => {
    await start(rent({ subReminders: STEPS }));
    const [before] = await inStore();
    act(() => page.changes.moveTogether(late(), 'tomorrow'));
    const [once] = page.saved.reminders;
    act(() => page.saved.toggleSubReminder(once.id, 't'));
    undo();
    await wait();
    expect(await inStore()).toEqual([{ ...before, subReminders: STEPS.map((step) => ({ ...step, completed: true })) }]);
  });

  it('ticks and unticks', async () => {
    await start(reminder('a', { completedAt: null }), reminder('b', { completed: true, completedAt: NOW.getTime() }));
    const changed = await thereAndBack(() => page.changes.tick(get('a')), 'Done: Task a');
    expect(changed[0]).toMatchObject({ completed: true, completedAt: NOW.getTime() });
    expect(last().also).toBeUndefined();
    await thereAndBack(() => page.changes.tick(get('b')), 'Back in the list: Task b');
  });

  it('keeps a repeating one done until somebody wants it back, with its steps', async () => {
    const steps = [{ id: 's', title: 'One', completed: true }, { id: 't', title: 'Two', completed: false }];
    await start(reminder('a', { schedule: on('2026-12-18', null, { repeat: 'weekly', weeklyDays: [5] }), subReminders: steps }));
    act(() => page.changes.tick(get('a')));
    expect(last()).toMatchObject({ words: 'Done: Task a', also: { label: 'Bring it back on Friday' } });
    expect(get('a').completed).toBe(true);

    const done = await inStore();
    act(() => last().also!.run());
    expect(last().words).toBe('It comes back on Friday');
    expect(get('a')).toMatchObject({ completed: false, schedule: { date: '2026-12-25' } });
    expect(get('a').subReminders.some((step) => step.completed)).toBe(false);
    undo();
    await wait();
    expect(await inStore()).toEqual(done);
  });

  it('puts a deleted one back into its old place', async () => {
    await start(reminder('a'), reminder('b', { subReminders: [{ id: 's', title: 'One', completed: true }] }), reminder('c'));
    await thereAndBack(() => page.changes.remove(get('b')), 'Moved to the Recycle Bin: Task b');
    expect(await localStore.get(STORAGE_KEYS.REMINDERS_TRASH, null)).toEqual([]);
    expect(page.onItsWay.size).toBe(0);
  });

  it('puts one back from the bin and offers to show it', async () => {
    await start(reminder('a'), reminder('b'));
    act(() => page.changes.remove(get('a')));
    await wait();
    const inBin = page.saved.trashedReminders[0];
    await act(async () => page.changes.putBack(inBin));
    await wait(30);
    expect(last()).toMatchObject({ words: 'Put back: Task a', also: { label: 'Show it' } });
    expect(page.saved.trashedReminders).toEqual([]);
    expect((await inStore()).map(({ id }) => id).sort()).toEqual(['a', 'b']);
    last().also!.run();
    expect(show).toHaveBeenCalledWith('a');
  });

  it('works on a page that can only say it, and offers nothing there that would do nothing', async () => {
    onlySays = true;
    await start(reminder('a', { schedule: on('2026-12-24'), category: 'home', categoryFeedback: null }), reminder('b'));
    await thereAndBack(() => page.changes.schedule(get('a'), on('2026-12-26')), 'Moved to Saturday');
    await thereAndBack(() => page.changes.setCategory(get('a'), 'work'), 'Now in Work');
    await thereAndBack(() => putDown('b', 'later', 'a', null), 'Set for tomorrow');
    act(() => page.changes.remove(get('b')));
    await wait();
    await act(async () => page.changes.putBack(page.saved.trashedReminders[0]));
    expect(last().words).toBe('Put back: Task b');
    expect(last().also).toBeUndefined();
    act(() => page.changes.merge(get('a'), { schedule: on('2026-12-28') }, 'Updated'));
    expect(last().undo).toBeDefined();
    expect(last().also).toBeUndefined();
  });

  it('adds one and can take it away again', async () => {
    await start(reminder('a'));
    let id: string | null = null;
    act(() => { id = page.saved.addReminder('New', 'General', on('2026-12-24', '15:00')); });
    const keep = { label: 'Keep my words', run: () => undefined };
    act(() => page.changes.added(get(id!), keep));
    expect(last()).toMatchObject({ words: 'Added for tomorrow, 3:00 PM', also: keep });
    undo();
    await wait();
    expect((await inStore()).map((one) => one.id)).toEqual(['a']);
    expect((await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS_TRASH, [])).map((one) => one.id)).toEqual([id]);
  });

  it('leads to a new one that cannot be seen, and offers the rest after that', async () => {
    await start(reminder('a'));
    // Asked once it is drawn: before that there is no row, and nobody could know.
    const wasThere: boolean[] = [];
    inSight.mockImplementation((id) => {
      wasThere.push(page.saved.reminders.some((one) => one.id === id));
      return false;
    });
    const keep = { label: 'Keep my words', run: () => undefined };
    let id = '';
    act(() => {
      id = page.saved.addReminder('New', 'General', on('2026-12-24', '15:00'))!;
      page.changes.added(reminder(id, { schedule: on('2026-12-24', '15:00') }), keep);
    });
    expect(wasThere).toEqual([true]);
    expect(said).toHaveLength(1);
    expect(last()).toMatchObject({ words: 'Added for tomorrow, 3:00 PM', also: { label: 'Show it' } });

    act(() => last().also!.run());
    expect(show).toHaveBeenLastCalledWith(id);
    expect(last()).toMatchObject({ words: 'Added for tomorrow, 3:00 PM', also: keep });
    undo();
    await wait();
    expect((await inStore()).map((one) => one.id)).toEqual(['a']);
  });

  it('puts the words back as they were typed, and leads to where that is now', async () => {
    await start(reminder('a', { schedule: on('2026-12-24', '15:00') }));
    act(() => page.changes.keepWords('a', 'Task a tomorrow 3pm'));
    expect(get('a')).toMatchObject({ title: 'Task a tomorrow 3pm', schedule: null });
    expect(last()).toMatchObject({ words: 'Kept the way you typed it' });
    expect(last().also).toBeUndefined();
    inSight.mockReturnValue(false);
    act(() => page.changes.keepWords('a', 'Task a, tomorrow 3pm'));
    expect(last().also?.label).toBe('Show it');
    expect(lit.at(-1)).toEqual(['a']);
  });

  it('gives what is new about a double to the one that is there', async () => {
    await start(
      reminder('a', { schedule: on('2026-12-10', '09:00'), postponeCount: 2, lastPostponedAt: 5, category: null, categoryFeedback: null }),
      reminder('b')
    );
    const news = { schedule: on('2026-12-28'), tag: 'General', category: 'finance', categoryFeedback: { s: 'applied', c: 'finance', t: 7 } } as const;
    const changed = await thereAndBack(() => page.changes.merge(get('a'), news, 'Updated “Task a”'), 'Updated “Task a”');
    expect(changed[0]).toMatchObject({ category: 'finance', schedule: { date: '2026-12-28', time: null } });
    expect(lit.at(-1)).toEqual(['a']);

    // It can stand anywhere. After looking at it, the way back is still there.
    act(() => page.changes.merge(get('a'), news, 'Updated “Task a”'));
    expect(last().also?.label).toBe('Show it');
    act(() => last().also!.run());
    expect(show).toHaveBeenLastCalledWith('a');
    expect(last().words).toBe('Updated “Task a”');
    undo();
    expect(get('a').schedule).toEqual(on('2026-12-10', '09:00'));
  });

  it('promises no way back that would not bring back everything', async () => {
    await start(reminder('a', { schedule: on('2026-12-10') }), reminder('b', { schedule: on('2026-12-10') }), reminder('c'));
    const schedule = on('2026-12-28');
    act(() => page.changes.merge(get('a'), { schedule, tag: 'Urgent' }, 'Updated'));
    expect(get('a').tag).toBe('Urgent');
    expect(last()).toMatchObject({ undo: undefined, also: { label: 'Show it' } });
    act(() => page.changes.merge(get('b'), { schedule, sourceNote: { noteId: 'n', noteTitle: 'Note' } }, 'Updated'));
    expect(get('b').sourceNoteId).toBe('n');
    expect(last().undo).toBeUndefined();
    // Nothing about when is different, so there is nothing to take back.
    act(() => page.changes.merge(get('c'), { schedule: null, tag: 'General' }, 'It is there'));
    expect(last()).toMatchObject({ undo: undefined, also: { label: 'Show it' } });
  });

  it('changes the category and unlearns it when that was a mistake', async () => {
    const learned = { s: 'applied', c: 'home', t: 7 } as const;
    await start(reminder('a', { category: 'home', categoryFeedback: learned }), reminder('b', { category: null, categoryFeedback: null }));
    const changed = await thereAndBack(() => page.changes.setCategory(get('a'), 'finance'), 'Now in Finance');
    expect(changed[0]).toMatchObject({ category: 'finance', categoryFeedback: { s: 'corrected', c: 'finance' } });
    expect(learnCategory.mock.calls.map(([call]: unknown[]) => call)).toMatchObject([
      { title: 'Task a', category: 'finance', action: 'corrected' },
      { title: 'Task a', category: 'home', action: 'applied' }
    ]);

    learnCategory.mockClear();
    await thereAndBack(() => page.changes.setCategory(get('a'), null), 'No category now');
    await thereAndBack(() => page.changes.setCategory(get('b'), 'work'), 'Now in Work');
    expect(learnCategory.mock.calls.map(([call]: unknown[]) => call)).toMatchObject([
      { category: 'home', action: 'removed' },
      { category: 'home', action: 'applied' },
      { category: 'work', action: 'corrected' },
      { category: 'work', action: 'dismissed' }
    ]);

    const count = said.length;
    act(() => page.changes.setCategory(get('a'), 'home'));
    expect(said).toHaveLength(count);
  });

  it('changes the order in both directions', async () => {
    await start(reminder('a'), reminder('b'), reminder('c'), reminder('d'));
    const down = await thereAndBack(() => putDown('a', 'anyDay', 'c', 'd'), 'Order changed');
    expect(down.map((one) => one.id).join('')).toBe('bcad');
    const up = await thereAndBack(() => putDown('d', 'anyDay', 'a', 'b'), 'Order changed');
    expect(up.map((one) => one.id).join('')).toBe('adbc');
    expect(page.own.isInOwnOrder).toBe(false);
  });

  it('puts one where the clock would not, and takes both the place and the saved order back', async () => {
    await start(
      reminder('a', { schedule: on('2026-12-23', '15:00') }),
      reminder('b', { schedule: on('2026-12-23', '11:30') }),
      reminder('c', { schedule: on('2026-12-23') })
    );
    act(() => putDown('c', 'today', null, 'b'));
    expect(page.own.ownOrder).toEqual({ today: ['c', 'b', 'a'] });
    expect(page.own.isInOwnOrder).toBe(true);
    // Other devices see what they always saw: the new order of the saved list.
    expect(order()).toBe('acb');

    await thereAndBack(() => putDown('b', 'today', 'a', null), 'Order changed');
    expect(page.own.ownOrder).toEqual({ today: ['c', 'b', 'a'] });
  });

  it('leaves the saved order alone when the clock would then put it further down than before', async () => {
    const today = on('2026-12-23');
    await start(reminder('a', { schedule: today }), reminder('b', { schedule: today }), reminder('c', { schedule: on('2026-12-23', '11:30') }));
    act(() => putDown('a', 'today', null, 'c'));
    expect(page.own.ownOrder).toEqual({ today: ['a', 'c', 'b'] });
    expect(order()).toBe('abc');
    undo();
    expect(page.own.ownOrder).toEqual({});
    expect(order()).toBe('abc');
  });

  it('gives it the day and the place where it was put, and takes both back at once', async () => {
    await start(
      reminder('a', { schedule: on('2026-12-23', '15:00') }),
      reminder('b', { schedule: on('2026-12-24', '10:00'), postponeCount: 1 }),
      reminder('c', { schedule: on('2026-12-24', '09:00') })
    );
    const change = () => putDown('a', 'later', 'c', 'b');
    const saved = await thereAndBack(change, 'Moved to tomorrow');
    expect(saved.find((one) => one.id === 'a').schedule).toEqual(on('2026-12-24', '15:00'));
    expect(page.own.ownOrder).toEqual({});
    act(change);
    expect(page.own.ownOrder).toEqual({ 'day:2026-12-24': ['c', 'a', 'b'] });
    // The hand has shown where it is, so nothing has to light up.
    expect(lit).toEqual([]);
  });

  it('gives it the category it was put into, with one Undo for that and for its place', async () => {
    const home = { category: 'home', categoryFeedback: null } as const;
    await start(reminder('a', home), reminder('b', { category: 'work' }), reminder('c', { category: 'work' }));
    const saved = await thereAndBack(() => putDown('a', 'category:work', 'b', 'c'), 'Now in Work');
    expect(saved.map((one) => one.id + one.category)).toEqual(['bwork', 'awork', 'cwork']);
    expect(learnCategory.mock.calls.map(([call]: unknown[]) => call)).toMatchObject([
      { category: 'work', action: 'corrected' },
      { category: 'home', action: 'applied' }
    ]);
    await thereAndBack(() => putDown('a', 'category:none', null, null), 'No category now');

    // Whatever a place makes of it, one Undo takes all of that back.
    const both = { category: 'work', schedule: on('2026-12-25') } as const;
    const beside = { above: null, below: null };
    await thereAndBack(() => page.changes.putDown('a', { change: both, key: null, words: '' }, beside), 'Moved to Friday');
  });

  it('gives it a time of the part of the day it was put into, or takes the time away', async () => {
    await start(reminder('a', { schedule: on('2026-12-23', '15:00') }), reminder('b', { schedule: on('2026-12-23') }));
    const evening = await thereAndBack(() => putDown('a', 'part:evening', null, null), 'Set for today, 6:00 PM');
    expect(evening[0].schedule.time).toBe('18:00');
    const free = await thereAndBack(() => putDown('a', 'part:anyTime', 'b', null), 'Any time today is fine');
    expect(free.map((one) => [one.id, one.schedule.time])).toEqual([['b', null], ['a', null]]);
  });

  it('offers to bring the other late ones along, and Undo then takes the place back too', async () => {
    const late = on('2026-12-21', '17:00');
    await start(reminder('a', { schedule: late }), reminder('b', { schedule: late }), reminder('c', { schedule: on('2026-12-24') }));
    const before = await inStore();
    act(() => putDown('a', 'later', 'c', null));
    expect(last()).toMatchObject({ words: 'Moved to tomorrow', also: { label: 'Move the other late one too' } });
    act(() => last().also!.run());
    expect(last().words).toBe('Both moved to tomorrow');
    undo();
    await wait(30);
    expect(await inStore()).toEqual(before);
    expect(page.own.ownOrder).toEqual({});
  });

  it('puts nothing down that was ticked or deleted meanwhile', async () => {
    await start(reminder('a'), reminder('b'));
    const [a, b] = [get('a'), get('b')];
    const becomes = { change: { category: 'work' as const }, key: null, words: '' };
    act(() => page.saved.toggleReminder('a'));
    act(() => page.saved.moveReminderToTrash('b'));
    act(() => [a, b].forEach(({ id }) => page.changes.putDown(id, becomes, { above: null, below: null })));
    expect(said).toEqual([]);
    expect(get('a').category).toBeUndefined();
  });

  it('goes back to the order of the clock, without touching what is saved', async () => {
    await start(reminder('a', { schedule: on('2026-12-23', '15:00') }), reminder('b', { schedule: on('2026-12-23', '11:30') }));
    act(() => putDown('a', 'today', null, 'b'));
    await wait();
    const saved = await inStore();
    act(() => page.changes.forgetOrder());
    expect(last().words).toBe('In the order of the clock again');
    expect(page.own.isInOwnOrder).toBe(false);
    undo();
    expect(page.own.ownOrder).toEqual({ today: ['a', 'b'] });
    expect(await inStore()).toEqual(saved);
  });

  it('brings a removed step back as it was, at the end', async () => {
    const steps = [{ id: 's', title: 'One', completed: false }, { id: 't', title: 'Two', completed: true }];
    await start(reminder('a', { subReminders: steps }));
    act(() => page.changes.removeStep(get('a'), steps[1]));
    expect(last().words).toBe('Step removed: Two');
    expect(get('a').subReminders).toHaveLength(1);
    undo();
    await wait();
    expect(get('a').subReminders.map(({ title, completed }) => ({ title, completed }))).toEqual([
      { title: 'One', completed: false },
      { title: 'Two', completed: true }
    ]);
  });

  it('works with the list as it is when Undo is pressed, not as it was before', async () => {
    await start(reminder('a', { schedule: on('2026-12-24') }), reminder('b'));
    act(() => page.changes.schedule(get('a'), on('2026-12-25')));
    act(() => page.saved.editReminderTitle('a', 'Better words'));
    act(() => page.saved.toggleReminder('b'));
    undo();
    await wait();
    expect(get('a')).toMatchObject({ title: 'Better words', schedule: on('2026-12-24') });
    expect(get('b').completed).toBe(true);
  });
});

describe('Undo after deleting, for somebody who is signed in', () => {
  /** A pretend server that keeps the lists. It can be slow, or not there at all. */
  const server = { delay: 0, away: false, rows: new Map<string, { value: unknown; updated_at: string }>() };
  const put = (key: string, value: unknown) => server.rows.set(key, { value, updated_at: new Date().toISOString() });
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const signIn = async (userId: string, reminders: ReminderItem[]) => {
    vi.useRealTimers();
    Object.assign(server, { delay: 0, away: false, rows: new Map() });
    put(STORAGE_KEYS.REMINDERS, reminders);
    put(STORAGE_KEYS.REMINDERS_TRASH, []);
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (!url.includes('/rest/v1/')) return new Response('{}', { status: 404 });
      if (server.delay) await new Promise((done) => setTimeout(done, server.delay));
      if (server.away) throw new TypeError('Failed to fetch');
      if (!url.includes('playground_kv')) return json([]);
      if (!url.includes('on_conflict')) return json([...server.rows].map(([key, row]) => ({ key, ...row })));
      for (const row of JSON.parse(String(init?.body)) as Array<{ key: string; value: unknown }>) put(row.key, row.value);
      return new Response(null, { status: 201 });
    });
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok',
        refresh_token: 'ref',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email: 'k@example.com' }
      })
    );
    setActiveUserScopeId(userId);
    await hydrateUserWorkspaceFromServer(userId, { forceDispatch: true });
    await open();
  };
  const three = () => [reminder('a'), reminder('b'), reminder('c')];
  const shown = () => page.shown.map(({ id }) => id).join('');
  const savedOrder = async () => (await inStore()).map((one) => one.id).join('');

  it('shows it in its old place at once, and keeps it when something is ticked while the server answers', async () => {
    await signIn('11111111-0000-4000-8000-000000000001', three());
    act(() => page.changes.remove(get('b')));
    await wait(200);
    expect(shown()).toBe('ac');

    server.delay = 200;
    undo();
    expect(shown()).toBe('abc');
    expect([...page.onItsWay]).toEqual(['b']);

    // It is saved after the first answer. The second one is still on its way.
    await wait(320);
    act(() => page.changes.tick(get('a')));
    server.delay = 0;
    await wait(400);
    expect(await savedOrder()).toBe('abc');
    expect(get('a').completed).toBe(true);
    expect(page.onItsWay.size).toBe(0);
  });

  it('keeps one that was made, deleted and put back without the server', async () => {
    await signIn('11111111-0000-4000-8000-000000000002', three());
    server.away = true;
    let id = '';
    act(() => { id = page.saved.addReminder('Made offline', 'General')!; });
    act(() => page.changes.remove(get(id)));
    await wait(50);
    expect(shown()).toBe('abc');
    undo();
    await wait(100);
    act(() => page.changes.tick(get('a')));
    await wait(50);
    expect(await savedOrder()).toBe(`${id}abc`);
    expect(page.saved.trashNotice).toBeNull();
  });

  it('brings no double back when the server still has the moved turn of a rhythm', async () => {
    const userId = '11111111-0000-4000-8000-000000000004';
    const now = new Date();
    const lastWeek = toIsoDate(addDays(now, -8));
    const weekly = reminder('rent', { schedule: on(lastWeek, null, { repeat: 'weekly' }) });
    await signIn(userId, [weekly]);
    act(() => page.changes.moveTogether([get('rent')], 'today'));
    await pushUserWorkspaceToServer(userId);
    expect(server.rows.get(STORAGE_KEYS.REMINDERS)!.value).toHaveLength(2);
    undo();
    // What it knows comes back before it has heard of that.
    await act(async () => { await hydrateUserWorkspaceFromServer(userId, { forceDispatch: true }); });
    await wait(50);
    expect(page.saved.reminders).toEqual([{ ...weekly, updatedAt: expect.any(Number) }]);
    expect(page.saved.trashedReminders).toEqual([]);
    await pushUserWorkspaceToServer(userId);
    expect(server.rows.get(STORAGE_KEYS.REMINDERS)!.value).toHaveLength(1);
  });

  it('says so when it was deleted for good on another device meanwhile', async () => {
    await signIn('11111111-0000-4000-8000-000000000003', three());
    act(() => page.changes.remove(get('b')));
    await wait(200);
    const later = Date.now() + 1000;
    put(STORAGE_KEYS.REMINDERS_TRASH, [{ ...reminder('b'), deletedAt: later, purged: true, purgedAt: later }]);
    undo();
    expect(shown()).toBe('abc');
    await wait(200);
    expect(shown()).toBe('ac');
    expect(last().words).toBe('It was deleted for good on another device');
  });
});
