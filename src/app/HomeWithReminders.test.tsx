// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../core/storage/keys';
import { localStore } from '../core/storage/localStore';
import { announceWorkspace, getScopedStorageKey, setActiveUserScopeId } from '../core/storage/scope';
import { theWord } from '../core/ui/useSay';
import type { ReminderItem } from '../domain/reminders/types';
import { rememberNotToday } from '../features/home/components/notToday';
import { HomeWithReminders } from './HomeWithReminders';

vi.mock('../core/auth/AuthContext', async (original) => ({
  ...(await original<typeof import('../core/auth/AuthContext')>()),
  useAuth: () => ({ user: null, status: 'guest' })
}));

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
/** Wednesday December 23, 2026. */
const at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 23, hour, minute, second);

const task = (words: string, date: string | null = null, time: string | null = null, more: Partial<ReminderItem> = {}) =>
  ({
    id: words, title: words, tag: 'General', completed: false, subReminders: [],
    schedule: date === null && time === null ? null : { date, time, repeat: 'none' }, ...more
  }) as ReminderItem;

let root: Root | null = null;
/** Time passes with the page awake: the clock and the page's timers move together. */
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Long enough after a change for a press to count as meant for what is on screen now. */
const settle = () => passTime(350);

/** Opens the first page, with what is saved. */
async function draw() {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(<HomeWithReminders prefetchService={vi.fn()} onSelect={vi.fn()} onOpenPalette={vi.fn()} />));
  await passTime(0);
}
async function leave() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}

const isUp = () => document.querySelector('.do-now-card') !== null;
const title = () => document.querySelector('.do-now-title')?.textContent ?? null;
const detail = () => document.querySelector('.do-now-detail')?.textContent ?? null;
const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent;
const buttons = () => [...document.querySelectorAll('.do-now-card button')].map(nameOf);
const press = (name: string) =>
  act(async () => [...document.querySelectorAll<HTMLButtonElement>('.do-now-card button')].find((one) => nameOf(one) === name)!.click());
const undo = () => act(async () => theWord.now()!.undo!());
const field = () => document.querySelector<HTMLInputElement>('.universal-search-input')!;
const type = (words: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
/** A text box beside the page, with the keyboard in it. */
function typeElsewhere() {
  const box = document.body.appendChild(document.createElement('input'));
  act(() => box.focus());
  return box;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(at(10, 15));
  window.localStorage.clear();
  rememberNotToday(null);
  theWord.clear();
  setActiveUserScopeId(null);
});

afterEach(async () => {
  // Another account takes over for a moment, so that no run of this test goes on in the next.
  await leave();
  setActiveUserScopeId('nobody');
  setActiveUserScopeId(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Home of an account', () => {
  const save = (account: string, reminders: unknown[]) =>
    window.localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.REMINDERS, account), JSON.stringify(reminders));
  const saved = (account: string) =>
    JSON.parse(window.localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.REMINDERS, account))!);

  it('shows another account its own page from the first moment, and nothing of the one before', async () => {
    save('account-a', [task('Water the plants', '2026-12-22')]);
    save('account-b', [task('Pay the rent', '2026-12-22')]);
    setActiveUserScopeId('account-a');
    await draw();
    await settle();
    expect(title()).toBe('Water the plants');
    await press('Start 2 minutes');
    expect(document.querySelector('[role="timer"]')).not.toBeNull();
    await type('my secret plan');
    expect(document.body.textContent).toContain('Remind me: My secret plan');

    // Looked at right away, before anything of the new account was read from the storage.
    act(() => setActiveUserScopeId('account-b'));
    expect(title()).toBe('Pay the rent');
    expect(document.querySelector('[role="timer"]')).toBeNull();
    expect(field().value).toBe('');
    for (const words of ['Water the plants', 'secret plan']) expect(document.body.textContent).not.toContain(words);

    await passTime(1000);
    await press('Already done');
    expect(theWord.now()!.words).toBe('Done: Pay the rent');
    await passTime(0);
    expect([saved('account-a')[0].completed, saved('account-b')[0].completed]).toEqual([false, true]);
  });

  it('stays up when an entry of the saved list is empty, and still shows what is for today', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    save('account-c', [null, 7, { id: 'x', title: 'Pay the rent', completed: false, tag: 'Today' }]);
    setActiveUserScopeId('account-c');
    await draw();
    await settle();
    expect(document.querySelector('.home-greeting')).not.toBeNull();
    expect(document.querySelector('.briefing-card')!.textContent).toContain('Pay the rent');
  });
});

describe('Home with what is really saved', () => {
  const save = (reminders: unknown[]) => window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  const inStore = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
  const openHome = async (...reminders: unknown[]) => {
    save(reminders);
    await draw();
  };

  it('saves what is typed into its line as a reminder with the day and time in it, and takes it back', async () => {
    await openHome(task('Buy milk'));
    await type('Call Sam Friday 3pm');
    await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await passTime(0);
    expect(theWord.now()!.words).toBe('Added for Friday, 3:00 PM');
    expect(field().value).toBe('');
    expect((await inStore()).map((one) => [one.title, one.schedule?.date, one.schedule?.time])).toEqual([
      ['Call Sam', '2026-12-25', '15:00'], ['Buy milk', undefined, undefined]
    ]);
    await undo();
    await passTime(0);
    expect((await inStore()).map((one) => one.title)).toEqual(['Buy milk']);
  });

  it('offers a late task first, then the batch, then the next task, then the other late one', async () => {
    await openHome(
      task('Write the report', TODAY, '15:00'),
      task('Call the dentist'), task('Call mom back'), task('Call the plumber'),
      task('Team meeting', TODAY, '08:00'),
      task('Water the plants', '2026-12-22')
    );
    const seen: Array<[string | null, string | null, string | null]> = [];
    for (let i = 0; i < 4; i += 1) {
      seen.push([title(), detail(), buttons()[2]]);
      await settle();
      await press('Pick another');
    }
    expect(seen).toEqual([
      ['Water the plants', 'Since yesterday', 'Start 2 minutes'],
      ['3 Quick Calls', 'Call the dentist, Call mom back, Call the plumber', 'Start 2 minutes'],
      ['Write the report', 'Today at 3:00 PM', 'Start 2 minutes'],
      ['Team meeting', 'Since 8:00 AM', 'Done']
    ]);
    expect(title()).toBe('Water the plants');
  });

  it('moves one that repeats with its time and its rhythm, and not to "Today", where it would be late again', async () => {
    const daily = { date: '2026-12-01', time: '08:00', repeat: 'daily' as const };
    await openHome(task('Water the garden', null, undefined, { schedule: daily }));
    expect([title(), detail()]).toEqual(['Water the garden', 'Since 8:00 AM, daily']);
    expect(buttons().slice(1)).toEqual(['Done', 'Tomorrow', 'Saturday', 'Monday']);
    await settle();
    await press('Tomorrow');
    await passTime(0);
    expect((await inStore())[0].schedule).toEqual({ ...daily, date: TOMORROW });
    await undo();
    await passTime(0);
    expect((await inStore())[0].schedule).toEqual(daily);
  });

  it('starts the tasks it names, saves each tick, and says at the end that all are done', async () => {
    await openHome(task('Call the dentist'), task('Call mom back'), task('Buy milk'));
    expect(title()).toBe('2 Quick Calls');
    const before = await inStore();
    await settle();
    await press('Start 2 minutes');
    await settle();
    expect(await inStore()).toEqual(before);

    const first = title();
    await press('Done');
    expect(theWord.now()!.words).toBe(`Done: ${first}`);
    await settle();
    const second = title();
    expect([first, second].sort()).toEqual(['Call mom back', 'Call the dentist']);
    await press('Done');
    expect(theWord.now()!.words).toBe(`Done: ${second}. Both done`);
    expect((await inStore()).filter(({ completed }) => completed)).toHaveLength(2);

    // What has no day comes next, and "Undo" brings the last call back.
    expect(title()).toBe('Buy milk');
    await undo();
    expect((await inStore()).filter(({ completed }) => completed).map(({ title: words }) => words)).toEqual([first]);
  });

  it('does not count one as done that was taken back on the way', async () => {
    await openHome(task('Call the dentist'), task('Call mom back'));
    await settle();
    await press('Start 2 minutes');
    await settle();
    await press('Done');
    await undo();
    await settle();
    await press('Skip');
    expect(theWord.now()!.words).toBe('1 skipped');
    expect((await inStore()).some(({ completed }) => completed)).toBe(false);
  });

  it('offers something without a day when nothing else is there, and nothing that is for later', async () => {
    await openHome(task('Buy milk'), task('Dentist', TOMORROW, '14:30'));
    expect([title(), detail(), buttons()]).toEqual([
      'Buy milk', 'Any day is fine, even today', ['Hide until tomorrow', 'Start 2 minutes', 'Already done']
    ]);
    await settle();
    await press('Already done');
    expect(isUp()).toBe(false);
    expect(theWord.now()!.words).toBe('Done: Buy milk');
  });

  it('is not there when nothing is saved, and offers nobody the example of the Reminders page', async () => {
    await openHome();
    expect(isUp()).toBe(false);
    await leave();
    window.localStorage.clear();
    await draw();
    expect(isUp()).toBe(false);
  });

  it('turns the next task into a missed one by itself, the minute after its time', async () => {
    await openHome(task('Team meeting', TODAY, '10:30'));
    expect([title(), detail(), buttons()]).toEqual([
      'Team meeting', 'Today at 10:30 AM', ['Hide until tomorrow', 'Start 2 minutes', 'Already done']
    ]);

    await passTime(16 * 60_000);
    expect([title(), detail(), buttons()]).toEqual([
      'Team meeting', 'Since 10:30 AM', ['Hide until tomorrow', 'Done', 'Today', 'Tomorrow', 'Saturday']
    ]);
  });

  it('does not offer "Start 2 minutes" for a missed time with no day, and shows the next thing instead', async () => {
    // A time but no day, tagged Today: its time has passed, but a run would start the clock.
    await openHome(task('Morning pages', null, '08:00', { tag: 'Today' }), task('Write the report', TODAY, '15:00'));
    expect([title(), detail(), buttons()]).toEqual([
      'Write the report', 'Today at 3:00 PM', ['Hide until tomorrow', 'Start 2 minutes', 'Already done']
    ]);
  });

  it('leaves the keyboard alone after hiding when the same account is told to read its data again', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Write the report', TODAY, '15:00'));
    await settle();
    await press('Hide until tomorrow');
    expect(isUp()).toBe(false);
    const box = typeElsewhere();

    // What a save in another tab or a cloud download sends: the same account, read again.
    for (let times = 0; times < 2; times += 1) {
      await act(async () => announceWorkspace(null));
      await passTime(600);
      expect(document.activeElement).toBe(box);
      expect(isUp()).toBe(false);
    }
  });

  it('drops a task that was just ticked somewhere else', async () => {
    const report = task('Write the report', TODAY, '15:00');
    await openHome(task('Water the plants', '2026-12-22'), report);
    expect(title()).toBe('Water the plants');

    save([task('Water the plants', '2026-12-22', undefined, { completed: true }), report]);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
    });
    await passTime(0);
    expect(title()).toBe('Write the report');
  });

  it('is not there when this browser lets nothing be read, and goes away when that begins later', async () => {
    const blocked = () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
      vi.spyOn(localStore, 'get').mockImplementation(async (_key, fallback) => fallback);
    };
    save([task('Water the plants', '2026-12-22')]);
    blocked();
    await draw();
    expect(isUp()).toBe(false);
    await leave();
    vi.restoreAllMocks();

    await draw();
    expect(title()).toBe('Water the plants');
    blocked();
    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
    });
    await passTime(0);
    expect(isUp()).toBe(false);
  });

  it('starts a new day at midnight: hiding is over, and what was for yesterday says so', async () => {
    vi.setSystemTime(at(23, 59, 30));
    await openHome(task('Write the report', TODAY));
    expect([title(), detail()]).toEqual(['Write the report', 'Any time today']);

    await settle();
    await press('Hide until tomorrow');
    expect(isUp()).toBe(false);

    await passTime(40_000);
    expect([title(), detail()]).toEqual(['Write the report', 'Since yesterday']);
  });
});
