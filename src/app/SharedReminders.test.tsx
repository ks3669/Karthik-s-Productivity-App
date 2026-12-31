// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingHighlightTarget } from '../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../core/storage/keys';
import { localStore } from '../core/storage/localStore';
import { announceWorkspace, getScopedStorageKey, setActiveUserScopeId } from '../core/storage/scope';
import { LeafPlaces } from '../core/ui/LeafPlaces';
import { followHistory, leaveLeaves, openLeaves } from '../core/ui/leaves';
import { Said } from '../core/ui/Said';
import { theWord } from '../core/ui/useSay';
import type { ReminderItem } from '../domain/reminders/types';
import { HomePage } from '../features/home';
import { rememberNotToday } from '../features/home/components/notToday';
import { KeepsHomeLine, useHomeLine } from './KeepsHomeLine';
import { useFound } from './useFound';
import { Leaves } from './Leaves';
import { LEAVES } from './prefetch';
import { SharesReminders, useSharedReminders } from './SharedReminders';

const auth = vi.hoisted(() => ({ user: null as { username: string; called?: string } | null, status: 'guest' }));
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

const onNavigate = vi.fn();
const onPlanTomorrow = vi.fn();
let root: Root | null = null;
/** Time passes with the page awake: the clock and the page's timers move together. */
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Long enough after a change for a press to count as meant for what is on screen now. */
const settle = () => passTime(350);

function Page() {
  const { reminders, card } = useSharedReminders();
  const found = useFound();
  const typed = useHomeLine();
  useEffect(followHistory, []);
  return (
    <>
      <HomePage reminders={reminders} card={card} onPlanTomorrow={onPlanTomorrow} onAbout={() => {}} onNavigate={onNavigate} found={found} typed={typed} />
      <LeafPlaces page="Home" />
      <Leaves focusMinutes={25} onNavigate={onNavigate} />
      <Said />
    </>
  );
}
/** Opens the first page, with what is saved. */
async function draw() {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(<KeepsHomeLine><SharesReminders><Page /></SharesReminders></KeepsHomeLine>));
  await passTime(0);
}
async function leave() {
  await act(async () => leaveLeaves());
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}

const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent!;
const pressIn = (place: string, name: string) =>
  act(async () => [...document.querySelectorAll<HTMLButtonElement>(`${place} button`)].find((one) => nameOf(one) === name)!.click());

/* Home: how many there are, and one button. */
const count = () => document.querySelector('.home-count')?.textContent ?? null;
const start = () => document.querySelector('.home-start')?.textContent ?? null;
const begin = async () => {
  await act(async () => document.querySelector<HTMLButtonElement>('.home-start')!.click());
  await settle();
};
/** Two minutes run in the page somebody comes back to later. */
const goOut = async () => {
  await act(async () => window.history.back());
  await passTime(50);
};

/* The page to start with: one reminder, and what can be done with it. */
const isUp = () => document.querySelector('.start-page:not([inert])') !== null;
const title = () => document.querySelector('.start-title')?.textContent ?? null;
const detail = () => document.querySelector('.start-detail')?.textContent ?? null;
const acts = () => [...document.querySelectorAll('.start-acts button')].map(nameOf);
const press = (name: string) => pressIn('.start-page', name);
const more = async (name: string) => {
  await press('More ways');
  await press([...document.querySelectorAll('.start-page .menu-item')].map(nameOf).find((words) => words.startsWith(name))!);
};
const undo = () => act(async () => theWord.now()!.undo!());

/* Today, behind the number. */
const openToday = async () => {
  await act(async () => document.querySelector<HTMLButtonElement>('.home-count')!.click());
  await passTime(50);
};
const today = () => [...document.querySelectorAll('.days [aria-label="Today"] .row')].map((row) => row.textContent!.trim());
/** The first of the next days, as a screen reader reads it. */
const tomorrow = () => document.querySelector('[aria-label="The next days"] button')?.getAttribute('aria-label') ?? null;
const said = () => document.querySelector('.today-said')?.textContent ?? null;
const circle = (words: string) => document.querySelector<HTMLInputElement>(`.days input[aria-label="Toggle reminder: ${words}"]`);
const ideas = () => [...document.querySelectorAll('[aria-label="Ways to begin"] button')].map((one) => one.textContent);
const mails = () => document.querySelector<HTMLButtonElement>('.home-mails');
const field = () => document.querySelector<HTMLInputElement>('.today .universal-search-input')!;
const type = (words: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), words);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
const enter = async () => {
  await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await passTime(0);
};
/** What a save in another tab or a cloud download sends. */
const changedElsewhere = async () => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
  });
  await passTime(0);
};

// They are files of their own. Read once, each is there with the press.
beforeAll(async () => {
  await Promise.all(Object.values(LEAVES).map((load) => load()));
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(at(10, 15));
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  [onNavigate, onPlanTomorrow].forEach((spy) => spy.mockClear());
  auth.status = 'guest';
  rememberNotToday(null);
  theWord.clear();
  setActiveUserScopeId(null);
});

afterEach(async () => {
  // A step back that the browser still has to make belongs to this test.
  await passTime(500);
  // Another account takes over for a moment, so that no run of this test goes on in the next.
  await leave();
  act(() => setActiveUserScopeId('nobody'));
  act(() => setActiveUserScopeId(null));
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
    save('account-a', [task('Water the plants'), task('Paint the fence')]);
    save('account-b', [task('Pay the rent', '2026-12-22')]);
    act(() => setActiveUserScopeId('account-a'));
    await draw();
    await openToday();
    await type('my secret plan');
    expect(document.body.textContent).toContain('Remind me: My secret plan');
    await begin();
    expect(title()).toBe('Water the plants');
    expect(document.querySelector('[role="timer"]')).not.toBeNull();

    // Looked at right away, before anything of the new account was read from the storage.
    act(() => setActiveUserScopeId('account-b'));
    expect([title(), openLeaves(), start()]).toEqual([null, [], 'Start now']);
    expect(document.querySelector('[role="timer"]')).toBeNull();
    for (const words of ['Water the plants', 'Paint', 'secret plan']) expect(document.body.textContent).not.toContain(words);

    await passTime(1000);
    await openToday();
    expect(field().value).toBe('');
    await begin();
    expect(title()).toBe('Pay the rent');
    await press('Done');
    expect(theWord.now()!.words).toBe('Done: Pay the rent');
    await passTime(0);
    expect([saved('account-a')[0].completed, saved('account-b')[0].completed]).toEqual([false, true]);
  });

  it('works as always when entries of the saved list are damaged', async () => {
    save('account-c', [null, 7, { id: 'x', title: 'Pay the rent', completed: false, tag: 'Today' }, task('Call', TODAY, '10:30')]);
    act(() => setActiveUserScopeId('account-c'));
    await draw();
    await openToday();
    expect([count(), today()]).toEqual(['2 tasks today', ['Call 10:30 AM', 'Pay the rent']]);
    await begin();
    expect(title()).toBe('Call');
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

  it('names no reminder on Home, only how many there are, and says so again with the page behind it', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Buy milk', TODAY), task('Lunch', TODAY, '12:30'), task('Someday'));
    expect([count(), start()]).toEqual(['3 tasks today', 'Start now']);
    for (const words of ['Water', 'milk', 'Lunch', 'Someday']) expect(document.body.textContent).not.toContain(words);
    await openToday();
    expect(document.querySelector('.leaf h1')?.textContent).toBe('3 tasks today');
    expect(today()).toEqual(['Water the plants since yesterday', 'Lunch 12:30 PM', 'Buy milk', 'Someday any day']);
  });

  it('saves what is typed into the line of today as a reminder with the day and time in it, and takes it back', async () => {
    await openHome(task('Buy milk'));
    await openToday();
    await type('Call Sam Friday 3pm');
    await enter();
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

  it('keeps what is typed when somebody goes back to Home for a moment', async () => {
    await openHome(task('Buy milk'));
    await openToday();
    await type('Call Sam');
    await goOut();
    expect(openLeaves()).toEqual([]);
    await openToday();
    expect(field().value).toBe('Call Sam');
  });

  it('begins with a late task, and has something else each time somebody wants something easier', async () => {
    await openHome(
      task('Write the report', TODAY, '15:00'),
      task('Call the dentist'), task('Call mom back'), task('Call the plumber'),
      task('Team meeting', TODAY, '08:00'),
      task('Water the plants', '2026-12-22')
    );
    const seen: Array<[string | null, string | null]> = [];
    await begin();
    for (let i = 0; i < 6; i += 1) {
      seen.push([title(), document.querySelector('.start-state')?.textContent ?? null]);
      await settle();
      await press(acts().includes('Something easier') ? 'Something easier' : 'Skip');
      await settle();
    }
    expect(seen[0]).toEqual(['Water the plants', 'Just two minutes']);
    // No two of them are the same, until all were up.
    expect(new Set(seen.map(([words]) => words)).size).toBeGreaterThanOrEqual(5);
  });

  it('moves one that repeats with its time and its rhythm, and not to "Today", where it would be late again', async () => {
    const daily = { date: '2026-12-01', time: '08:00', repeat: 'daily' as const };
    await openHome(task('Water the garden', null, undefined, { schedule: daily }));
    await begin();
    expect([title(), detail()]).toEqual(['Water the garden', 'Since 8:00 AM, daily']);
    expect(acts()).toEqual(['Done', 'Tomorrow', 'Saturday', 'Monday']);
    await press('Tomorrow');
    await passTime(0);
    expect((await inStore())[0].schedule).toEqual({ ...daily, date: TOMORROW });
    await undo();
    await passTime(0);
    expect((await inStore())[0].schedule).toEqual(daily);
  });

  it('starts several small ones after each other, saves each tick, and says at the end that all are done', async () => {
    await openHome(task('Call the dentist'), task('Call mom back'), task('Buy milk'));
    const before = await inStore();
    await begin();
    expect(await inStore()).toEqual(before);
    expect(document.querySelector('.start-state')?.textContent).toBe('Just two minutes, 1 of 2');

    const first = title();
    await press('Done');
    expect(theWord.now()!.words).toBe(`Done: ${first}`);
    await settle();
    const second = title();
    expect([first, second].sort()).toEqual(['Call mom back', 'Call the dentist']);
    await press('Done');
    expect(theWord.now()!.words).toBe(`Done: ${second}. Both done`);
    expect((await inStore()).filter(({ completed }) => completed)).toHaveLength(2);

    // It closes by itself. What has no day comes next, and "Undo" still brings the last call back.
    await passTime(500);
    expect([isUp(), start()]).toEqual([false, 'Start now']);
    await undo();
    expect((await inStore()).filter(({ completed }) => completed).map(({ title: words }) => words)).toEqual([first]);
  });

  it('does not count one as done that was taken back on the way', async () => {
    await openHome(task('Call the dentist'), task('Call mom back'));
    await begin();
    await press('Done');
    await undo();
    await settle();
    await press('Skip');
    expect(theWord.now()!.words).toBe('1 skipped');
    expect((await inStore()).some(({ completed }) => completed)).toBe(false);
  });

  it('offers something without a day when nothing else is there, and nothing that is for later', async () => {
    await openHome(task('Buy milk'), task('Dentist', TOMORROW, '14:30'));
    expect([count(), start()]).toEqual(['Nothing planned today', 'Start now']);
    await begin();
    expect([title(), acts()]).toEqual(['Buy milk', ['Done', 'Add time']]);
    await press('Done');
    await passTime(500);
    expect(theWord.now()!.words).toBe('Done: Buy milk');
    expect([isUp(), start()]).toEqual([false, 'Plan tomorrow']);
    await begin();
    expect(onPlanTomorrow).toHaveBeenCalledOnce();
  });

  it('has only "Plan today" when nothing is saved, and offers nobody the example of the Reminders page', async () => {
    await openHome();
    expect([count(), start()]).toEqual(['Nothing planned today', 'Plan today']);
    await begin();
    expect(openLeaves().map(({ kind }) => kind)).toEqual(['today']);
    expect(ideas()).toHaveLength(3);
    await leave();
    window.localStorage.clear();
    await draw();
    expect([count(), start()]).toEqual(['Nothing planned today', 'Plan today']);
  });

  it('asks only whether it is done or moves, once the time of a task has passed', async () => {
    await openHome(task('Team meeting', TODAY, '10:30'));
    await begin();
    expect([title(), acts(), document.querySelector('[role="timer"]')?.textContent]).toEqual(['Team meeting', ['Done', 'Add time'], '2:00']);
    await more('Hide until tomorrow');
    await undo();
    await passTime(16 * 60_000);
    await begin();
    expect([title(), detail(), acts()]).toEqual(['Team meeting', 'Since 10:30 AM', ['Done', 'Today', 'Tomorrow', 'Saturday']]);
    expect(document.querySelector('[role="timer"]')).toBeNull();
  });

  it('does not start the clock for a missed time with no day, and shows the next thing instead', async () => {
    // A time but no day, tagged Today: its time has passed, but a run would start the clock.
    await openHome(task('Morning pages', null, '08:00', { tag: 'Today' }), task('Write the report', TODAY, '15:00'));
    await begin();
    expect([title(), document.querySelector('[role="timer"]')]).toEqual(['Write the report', expect.anything()]);
  });

  it('goes on with the two minutes when somebody looks at Home, and Home says so', async () => {
    await openHome(task('Write the report', TODAY, '15:00'));
    await begin();
    await goOut();
    expect(isUp()).toBe(false);
    await passTime(3000);
    expect(start()).toMatch(/^Go on1:5\d$/);
    await passTime(30_000);
    expect(start()).toMatch(/^Go on1:2\d$/);
    await begin();
    expect([title(), document.querySelector('[role="timer"]')?.textContent]).toEqual(['Write the report', expect.stringMatching(/^1:2\d$/)]);
    await press('Stop');
    await passTime(500);
    expect([isUp(), start()]).toEqual([false, 'Start now']);
  });

  it('has no button to start with after hiding, also when the same account is told to read its data again', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Write the report', TODAY, '15:00'));
    await begin();
    await more('Hide until tomorrow');
    await passTime(500);
    expect([isUp(), start(), count()]).toEqual([false, null, '2 tasks today']);
    const box = document.body.appendChild(document.createElement('input'));
    act(() => box.focus());

    // What a save in another tab or a cloud download sends: the same account, read again.
    for (let times = 0; times < 2; times += 1) {
      await act(async () => announceWorkspace(null));
      await passTime(600);
      expect(document.activeElement).toBe(box);
      expect(start()).toBeNull();
    }
    await undo();
    expect(start()).toBe('Start now');
  });

  it('goes on to the next when the one that is up was ticked somewhere else', async () => {
    const report = task('Write the report', TODAY, '15:00');
    await openHome(task('Water the plants', '2026-12-22'), report);
    await begin();
    expect(title()).toBe('Water the plants');
    save([task('Water the plants', '2026-12-22', undefined, { completed: true }), report]);
    await changedElsewhere();
    await passTime(500);
    expect([isUp(), count()]).toEqual([false, '1 task today']);
    await begin();
    expect(title()).toBe('Write the report');
  });

  it('shows no number when this browser lets nothing be read, and takes it away when that begins later', async () => {
    const blocked = () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
      vi.spyOn(localStore, 'get').mockImplementation(async (_key, fallback) => fallback);
    };
    save([task('Water the plants', '2026-12-22')]);
    blocked();
    await draw();
    expect(document.body.textContent).not.toContain('Water');
    await leave();
    vi.restoreAllMocks();

    await draw();
    expect([count(), start()]).toEqual(['1 task left from before', 'Start now']);
    blocked();
    await changedElsewhere();
    expect(start()).not.toBe('Start now');
  });

  it('starts a new day at midnight: hiding is over, and what was for yesterday says so', async () => {
    vi.setSystemTime(at(23, 59, 0));
    await openHome(task('Write the report', TODAY));
    await begin();
    await more('Hide until tomorrow');
    expect(start()).toBeNull();
    await passTime(70_000);
    expect([count(), start(), document.querySelector('.home-date')?.textContent]).toEqual(['1 task left from before', 'Start now', 'Thursday, December 24']);
    await openToday();
    expect(today()).toEqual(['Write the report since yesterday']);
  });

  it('writes the day short on the picture of a phone, where it stands between the signs of the bar', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 700px)', addEventListener() {}, removeEventListener() {} }));
    await openHome();
    const day = document.querySelector('.home-date')?.textContent;
    vi.unstubAllGlobals();
    expect(day).toBe('Wed, Dec 23');
  });

  it('ticks a line of today, saves that, says it, and brings it back', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Buy milk', TODAY), task('Lunch', TODAY, '12:30'));
    await openToday();
    expect(today()).toEqual(['Water the plants since yesterday', 'Lunch 12:30 PM', 'Buy milk']);
    await act(async () => circle('Buy milk')!.click());
    await passTime(1000);
    expect(theWord.now()!.words).toBe('Done: Buy milk');
    expect([count(), today()]).toEqual(['2 tasks left', ['Water the plants since yesterday', 'Lunch 12:30 PM']]);
    expect((await inStore()).map(({ completed }) => completed)).toEqual([false, true, false]);
    await undo();
    await passTime(0);
    expect(today()).toEqual(['Water the plants since yesterday', 'Lunch 12:30 PM', 'Buy milk']);
    expect((await inStore()).some(({ completed }) => completed)).toBe(false);
  });

  it('opens the reminder of a line on top of today, and from there its page', async () => {
    await openHome(task('Water the plants', '2026-12-22'), task('Dentist', TODAY, '14:30'));
    await openToday();
    await act(async () => [...document.querySelectorAll<HTMLElement>('.days .row-title')].find((one) => one.textContent === 'Dentist')!.click());
    await passTime(50);
    expect(openLeaves().map(({ key }) => key)).toEqual(['today:', 'reminder:Dentist']);
    await pressIn('.leaf-place.is-top', 'Open in Reminders');
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('reminder');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'Dentist' });
  });

  it('shows a calm, empty page when what is saved is not a list at all', async () => {
    for (const odd of [{ id: 'not-a-list' }, 'reminders', 12]) {
      window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(odd));
      await draw();
      await openToday();
      expect([count(), today(), said(), tomorrow(), ideas()], JSON.stringify(odd)).toEqual([
        'Nothing planned today', [], 'Nothing planned for today.', 'Tomorrow, nothing planned',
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
    await openToday();
    expect(mails()).toBeNull();
    await leave();
    auth.status = 'authenticated';
    await draw();
    await openToday();
    expect(mails()!.textContent).toBe('2 reminders found in your mails, to keep or not');
    await act(async () => mails()!.click());
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('reminder');
    await leave();
    save('Parcel');
    await draw();
    await openToday();
    expect(mails()!.textContent).toBe('One reminder found in your mails, to keep or not');
  });

  it('offers three ways to begin only while nothing is open for today', async () => {
    await openHome(task('Rent', '2027-01-01'));
    await openToday();
    // For next week there is something. For today there is not.
    expect([ideas().length, said()]).toEqual([3, 'Nothing planned for today.']);
    await type('Call Sam');
    await enter();
    expect([today(), ideas()]).toEqual([['Call Sam'], []]);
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

  it('greets with the name somebody gave with the new account, or else with the username', async () => {
    const hello = async (user: typeof auth.user) => {
      Object.assign(auth, { user, status: 'authenticated' });
      await openHome();
      const words = document.querySelector('h1')!.textContent;
      await leave();
      return words;
    };
    try {
      expect(await hello({ username: 'ann.lee', called: 'Ann' })).toBe('Good morning, Ann');
      expect(await hello({ username: 'ann.lee' })).toBe('Good morning, ann.lee');
    } finally {
      Object.assign(auth, { user: null, status: 'guest' });
    }
  });

  it('says of a saved one that was found when it is due, the way a person would', async () => {
    await openHome(
      task('Water the plants', '2026-12-22', '17:00'),
      task('Repot the plants', '2026-12-25'),
      task('Sell the old plants', '2026-12-21', null, { completed: true })
    );
    await openToday();
    await type('plants');
    const found = [...document.querySelectorAll('.universal-result-btn')].map((line) => line.textContent);
    expect(found.find((words) => words!.includes('Water'))).toContain('Yesterday, 5:00 PM');
    expect(found.find((words) => words!.includes('Repot'))).toContain('Friday');
    // A done one is struck through for the eyes. Somebody who hears the page is told as well.
    expect(found.find((words) => words!.includes('Sell'))).toContain('Done, Dec 21');
    // Below what the words can become, because to do it again is a new task and stands first.
    await type('sell the old');
    for (let step = 0; step < 2; step += 1) {
      await act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    }
    expect(document.querySelector('.today .home-search .sr-only[role="status"]')!.textContent).toBe('Sell the old plants, Done, Dec 21');
  });

  it('shows at once what was typed into its line, and what was added or ticked somewhere else', async () => {
    await openHome(task('Lunch', TODAY, '12:30'));
    await openToday();
    await type('Call Sam tomorrow 3pm');
    await enter();
    expect(tomorrow()).toBe('Tomorrow, 1 planned');

    save([task('Lunch', TODAY, '12:30', { completed: true }), task('Buy milk', TODAY), task('Bread', TODAY)]);
    await changedElsewhere();
    expect([count(), today(), tomorrow()]).toEqual(['2 tasks today', ['Buy milk', 'Bread'], 'Tomorrow, nothing planned']);
  });

  it('turns with the clock by itself, over midnight too', async () => {
    await openHome(
      task('Stand-up', TODAY, '09:00'), task('Call', TODAY, '10:30'), task('Lunch', TODAY, '12:30'), task('Dentist', TOMORROW, '14:30')
    );
    await openToday();
    expect([today(), said()]).toEqual([['Stand-up since 9:00 AM', 'Call 10:30 AM', 'Lunch 12:30 PM'], 'Three things today, the next at 10:30 AM.']);
    // Half past ten: it is due now, and late only the minute after.
    await passTime(15 * 60_000);
    expect(today()[1]).toBe('Call 10:30 AM');
    await passTime(60_000);
    expect([today()[1], said()]).toEqual(['Call since 10:30 AM', 'Three things today, the next at 12:30 PM.']);

    await passTime(14 * 60 * 60_000);
    expect([count(), today(), tomorrow()]).toEqual([
      '4 tasks today',
      ['Stand-up since yesterday', 'Call since yesterday', 'Lunch since yesterday', 'Dentist 2:30 PM'], 'Tomorrow, nothing planned'
    ]);
  });

  it('has calm words for a day that is done, and a way to the next one', async () => {
    await openHome(task('Old', TODAY, null, { completed: true, completedAt: at(9, 0).getTime() }));
    expect([count(), start()]).toEqual(['All done today', 'Plan tomorrow']);
    await openToday();
    expect([today(), said(), tomorrow()]).toEqual([[], 'Everything for today is done.', 'Tomorrow, nothing planned']);
  });

  it('says nothing about the day as long as the list was not read', async () => {
    const real = localStore.get.bind(localStore);
    vi.spyOn(localStore, 'get').mockImplementation(async (key, fallback) => {
      await new Promise<void>((done) => { setTimeout(done, 5000); });
      return real(key, fallback);
    });
    await draw();
    expect([count(), start(), document.querySelector('.home-now') !== null]).toEqual([null, null, true]);
    // The rest of the page is there meanwhile.
    expect(document.querySelector('h1')!.textContent).toBe('Good morning');
    await passTime(5000);
    expect([count(), start()]).toEqual(['Nothing planned today', 'Plan today']);
  });

  it('leaves no timer behind when it is closed', async () => {
    await openHome(task('Lunch', TODAY, '12:30'));
    await openToday();
    await settle();
    await leave();
    expect(vi.getTimerCount()).toBe(0);
  });
});
