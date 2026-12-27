// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingHighlightTarget } from '../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../core/storage/keys';
import { localStore } from '../core/storage/localStore';
import { announceWorkspace, getScopedStorageKey, setActiveUserScopeId } from '../core/storage/scope';
import { theWord } from '../core/ui/useSay';
import type { ReminderItem } from '../domain/reminders/types';
import { rememberNotToday } from '../features/home/components/notToday';
import { HomeWithReminders } from './HomeWithReminders';

const auth = vi.hoisted(() => ({ user: null, status: 'guest' }));
vi.mock('../core/auth/AuthContext', async (original) => ({
  ...(await original<typeof import('../core/auth/AuthContext')>()),
  useAuth: () => auth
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

const onSelect = vi.fn();
const prefetchService = vi.fn();
let root: Root | null = null;
/** Time passes with the page awake: the clock and the page's timers move together. */
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Long enough after a change for a press to count as meant for what is on screen now. */
const settle = () => passTime(350);

/** Opens the first page, with what is saved. */
async function draw() {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () =>
    root!.render(<HomeWithReminders focusMinutes={25} prefetchService={prefetchService} onSelect={onSelect} />)
  );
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
/** The lines of today, as they read. */
const today = () => [...document.querySelectorAll('.days [aria-label="Today"] .row')].map((row) => row.textContent!.trim());
/** The first of the next days, as a screen reader reads it. */
const tomorrow = () => document.querySelector('[aria-label="The next days"] button')?.getAttribute('aria-label') ?? null;
const said = () => document.querySelector('.home-said')?.textContent ?? null;
const circle = (words: string) => document.querySelector<HTMLInputElement>(`input[aria-label="Toggle reminder: ${words}"]`);
const ideas = () => [...document.querySelectorAll('[aria-label="Ways to begin"] button')].map((one) => one.textContent);
const mails = () => document.querySelector<HTMLButtonElement>('.home-mails');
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
  [onSelect, prefetchService].forEach((spy) => spy.mockClear());
  auth.status = 'guest';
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
    await press('Done');
    expect(theWord.now()!.words).toBe('Done: Pay the rent');
    await passTime(0);
    expect([saved('account-a')[0].completed, saved('account-b')[0].completed]).toEqual([false, true]);
  });

  it('works as always when entries of the saved list are damaged', async () => {
    save('account-c', [null, 7, { id: 'x', title: 'Pay the rent', completed: false, tag: 'Today' }, task('Call', TODAY, '10:30')]);
    setActiveUserScopeId('account-c');
    await draw();
    await settle();
    expect([title(), detail(), today()]).toEqual(['Call', 'Today at 10:30 AM', ['Pay the rent']]);
    await press('Done');
    await passTime(0);
    expect((await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, [])).map(({ id, completed }) => [id, completed]))
      .toEqual([['x', false], ['Call', true]]);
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
    // The words are not gone with it. They can be changed, or added once more.
    expect(field().value).toBe('Call Sam Friday 3pm');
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
      seen.push([title(), detail(), buttons()[1]]);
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
      'Buy milk', 'Any day is fine, even today', ['Hide until tomorrow', 'Start 2 minutes', 'Done']
    ]);
    await settle();
    await press('Done');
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
      'Team meeting', 'Today at 10:30 AM', ['Hide until tomorrow', 'Start 2 minutes', 'Done']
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
      'Write the report', 'Today at 3:00 PM', ['Hide until tomorrow', 'Start 2 minutes', 'Done']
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

  it('ticks a line of today, saves that, says it, and brings it back', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Buy milk', TODAY), task('Lunch', TODAY, '12:30'));
    expect([title(), today()]).toEqual(['Water the plants', ['Lunch 12:30 PM', 'Buy milk']]);
    await act(async () => circle('Buy milk')!.click());
    await passTime(1000);
    expect(theWord.now()!.words).toBe('Done: Buy milk');
    expect(today()).toEqual(['Lunch 12:30 PM']);
    expect((await inStore()).map(({ completed }) => completed)).toEqual([false, true, false]);
    await undo();
    await passTime(0);
    expect(today()).toEqual(['Lunch 12:30 PM', 'Buy milk']);
    expect((await inStore()).some(({ completed }) => completed)).toBe(false);
  });

  it('never lists what stands on the start card, and lists it again when another one is picked', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Lunch', TODAY, '12:30'));
    expect([title(), today()]).toEqual(['Water the plants', ['Lunch 12:30 PM']]);
    await settle();
    await press('Pick another');
    expect([title(), today()]).toEqual(['Lunch', ['Water the plants since yesterday']]);
    await settle();
    // Hidden until tomorrow, both are in the list. A group of several is never taken out of it.
    await press('Hide until tomorrow');
    expect(today()).toEqual(['Water the plants since yesterday', 'Lunch 12:30 PM']);
  });

  it('keeps a group of several in the list while the card offers it, and takes out the one that runs', async () => {
    await openHome(task('Call the dentist'), task('Call mom back'), task('Buy milk'));
    expect(title()).toBe('2 Quick Calls');
    expect(today()).toEqual(['Call the dentist any day', 'Call mom back any day', 'Buy milk any day']);
    await settle();
    await press('Start 2 minutes');
    expect(today()).toHaveLength(2);
    expect(today()).not.toContain(`${title()} any day`);
  });

  it('opens the reminder of a line on its page', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Dentist', TODAY, '14:30'));
    const line = document.querySelector<HTMLElement>('.days .row-words')!;
    // The page is fetched as soon as somebody is about to press, so that it opens at once.
    act(() => line.focus());
    expect(prefetchService).toHaveBeenLastCalledWith('reminder');
    await act(async () => line.click());
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('reminder');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'Dentist' });
  });

  it('shows a calm, empty page when what is saved is not a list at all', async () => {
    for (const odd of [{ id: 'not-a-list' }, 'reminders', 12]) {
      window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(odd));
      await draw();
      expect([isUp(), today(), said(), tomorrow(), ideas()], JSON.stringify(odd)).toEqual([
        false, [], 'Nothing planned for today.', 'Tomorrow, nothing planned',
        ['Write something down', 'Plan my week', 'Just focus, 25 minutes']
      ]);
      await leave();
    }
  });

  it('tells only somebody who is signed in what was found in mails', async () => {
    const save = (...items: string[]) =>
      window.localStorage.setItem(STORAGE_KEYS.EMAIL_REVIEW, JSON.stringify({ status: 'idle', items: items.map((title) => ({ id: title, title })) }));
    save('Parcel', 'Invoice');
    await openHome(task('Lunch', TODAY, '12:30'));
    expect(mails()).toBeNull();
    await leave();
    auth.status = 'authenticated';
    await draw();
    expect(mails()!.textContent).toBe('2 reminders found in your mails, to keep or not');
    await act(async () => mails()!.click());
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('reminder');
    await leave();
    save('Parcel');
    await draw();
    expect(mails()!.textContent).toBe('One reminder found in your mails, to keep or not');
  });

  it('offers three ways to begin only while nothing is open, and never while the list was not read', async () => {
    await openHome(task('Rent', '2027-01-01'));
    // For next week there is something. For today there is not.
    expect([ideas().length, said()]).toEqual([3, 'Nothing planned for today.']);
    await type('Call Sam');
    await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await passTime(0);
    expect([title(), ideas()]).toEqual(['Call Sam', []]);
    await settle();
    // Hidden for today, it is still there to be done.
    await press('Hide until tomorrow');
    expect(ideas()).toEqual([]);
  });

  it('greets by the time of the day', async () => {
    const hello = () => document.querySelector('h1')!.textContent;
    for (const [hour, words] of [[0, 'Good evening'], [4, 'Good morning'], [11, 'Good morning'], [12, 'Good afternoon'], [17, 'Good evening']] as const) {
      vi.setSystemTime(at(hour, 5));
      await openHome();
      expect([hour, hello()]).toEqual([hour, words]);
      await leave();
    }
  });

  it('says of a saved one that was found when it is due, the way a person would', async () => {
    await openHome(
      task('Water the plants', '2026-12-22', '17:00'),
      task('Repot the plants', '2026-12-25'),
      task('Sell the old plants', '2026-12-21', null, { completed: true })
    );
    await type('plants');
    const found = [...document.querySelectorAll('.universal-result-btn')].map((line) => line.textContent);
    expect(found.find((words) => words!.includes('Water'))).toContain('Yesterday, 5:00 PM');
    expect(found.find((words) => words!.includes('Repot'))).toContain('Friday');
    // A done one is struck through for the eyes. Somebody who hears the page is told as well.
    expect(found.find((words) => words!.includes('Sell'))).toContain('Done, Dec 21');
    // One step down, because to do it again is a new task and stands first.
    await type('sell the old');
    await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(document.querySelector('.home-search .sr-only[role="status"]')!.textContent).toBe('Sell the old plants, Done, Dec 21');
  });

  it('shows at once what was typed into its line, and what was added or ticked somewhere else', async () => {
    await openHome(task('Lunch', TODAY, '12:30'));
    await type('Call Sam tomorrow 3pm');
    await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await passTime(0);
    expect(tomorrow()).toBe('Tomorrow, 1 planned');

    save([task('Lunch', TODAY, '12:30', { completed: true }), task('Buy milk', TODAY), task('Bread', TODAY)]);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
    });
    await passTime(0);
    expect([title(), today(), tomorrow()]).toEqual(['Buy milk', ['Bread'], 'Tomorrow, nothing planned']);
  });

  it('turns with the clock by itself, over midnight too', async () => {
    await openHome(
      task('Stand-up', TODAY, '09:00'), task('Call', TODAY, '10:30'), task('Lunch', TODAY, '12:30'), task('Dentist', TOMORROW, '14:30')
    );
    expect([title(), today(), said()]).toEqual(['Stand-up', ['Call 10:30 AM', 'Lunch 12:30 PM'], 'Three things today, the next at 10:30 AM.']);
    // Half past ten: it is due now, and late only the minute after.
    await passTime(15 * 60_000);
    expect(today()).toEqual(['Call 10:30 AM', 'Lunch 12:30 PM']);
    await passTime(60_000);
    expect([today(), said()]).toEqual([['Call since 10:30 AM', 'Lunch 12:30 PM'], 'Three things today, the next at 12:30 PM.']);

    await passTime(14 * 60 * 60_000);
    expect([today(), tomorrow()]).toEqual([
      ['Call since yesterday', 'Lunch since yesterday', 'Dentist 2:30 PM'], 'Tomorrow, nothing planned'
    ]);
  });

  it('has calm words for a day that is done, and none about the example of the Reminders page', async () => {
    await openHome(task('Old', TODAY, null, { completed: true, completedAt: at(9, 0).getTime() }));
    expect([today(), said(), tomorrow()]).toEqual([[], 'Everything for today is done.', 'Tomorrow, nothing planned']);
    await leave();
    window.localStorage.clear();
    await draw();
    expect([today(), said(), tomorrow()]).toEqual([[], 'Nothing planned for today.', 'Tomorrow, nothing planned']);
  });

  it('says nothing about the days as long as the list was not read, or when it cannot be read', async () => {
    let bring: (() => void) | undefined;
    const real = localStore.get.bind(localStore);
    vi.spyOn(localStore, 'get').mockImplementation(async (key, fallback) => {
      await new Promise<void>((done) => { bring = done; setTimeout(done, 5000); });
      return real(key, fallback);
    });
    await draw();
    expect(bring).toBeDefined();
    expect([document.querySelector('.days'), said(), ideas()]).toEqual([null, null, []]);
    // The rest of the page is there meanwhile.
    expect([document.querySelector('h1')!.textContent, field()]).toEqual(['Good morning', expect.anything()]);
    await passTime(5000);
    expect([today(), said()]).toEqual([[], 'Nothing planned for today.']);
  });

  it('leaves no timer behind when it is closed', async () => {
    await openHome(task('Lunch', TODAY, '12:30'));
    await settle();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    await leave();
    expect(vi.getTimerCount()).toBe(0);
  });
});
