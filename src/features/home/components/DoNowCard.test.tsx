// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingFocusTask } from '../../../core/bridge/playgroundBridge';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { theWord } from '../../../core/ui/useSay';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { Offer } from '../offers';
import { useStartCard } from '../useStartCard';
import { DoNowCard } from './DoNowCard';
import { rememberNotToday } from './notToday';

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
/** Wednesday December 23, 2026. */
const at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 23, hour, minute, second);

const task = (id: string, title: string, date: string | null = null, time: string | null = null, more: Partial<ReminderItem> = {}) =>
  ({
    id, title, tag: 'General', completed: false, subReminders: [],
    schedule: date === null && time === null ? null : { date, time, repeat: 'none' }, ...more
  }) as ReminderItem;

const TASKS = [
  task('plants', 'Water the plants', '2026-12-22'),
  task('meeting', 'Team meeting', TODAY, '08:00'),
  task('c1', 'Call the dentist'), task('c2', 'Call mom back'), task('c3', 'Call the plumber'),
  task('report', 'Write the report', TODAY, '15:00')
];
const PLANTS: Offer = { key: 'late:plants', kind: 'late', title: 'Water the plants', detail: 'Since yesterday', ids: ['plants'], missed: false };
const MEETING: Offer = { key: 'late:meeting', kind: 'late', title: 'Team meeting', detail: 'Since 8:00 AM', ids: ['meeting'], missed: true };
const CALLS: Offer = {
  key: 'batch:ctx:calls', kind: 'batch', title: '3 Quick Calls', detail: 'Call the dentist, Call mom back, Call the plumber',
  ids: ['c1', 'c2', 'c3'], missed: false
};
const REPORT: Offer = { key: 'next:report', kind: 'next', title: 'Write the report', detail: 'Today at 3:00 PM', ids: ['report'], missed: false };
const ALL = [PLANTS, MEETING, CALLS, REPORT];

const onOpenService = vi.fn();
const prefetchService = vi.fn();
const tick = vi.fn();
const move = vi.fn();
const finish = vi.fn((_words: string, change?: () => void) => change?.());
let root: Root | null = null;

const draw = async (page: ReactNode) => {
  root ??= createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(page));
};

interface CardProps {
  offers: readonly Offer[];
  day: string;
  reminders: ReminderItem[];
  pageArea?: HTMLElement;
}
/** The card as Home draws it. Nothing it does is saved, only noted. */
function Card({ offers, day, reminders, pageArea }: CardProps) {
  return (
    <DoNowCard
      card={useStartCard(offers, { all: reminders, finish }, day)}
      reminders={{ now: new Date(), tick, move }}
      pageArea={pageArea}
      prefetchService={prefetchService}
      onOpenService={onOpenService}
    />
  );
}
/** The card with these offers. */
const card = (offers: readonly Offer[], day = TODAY, reminders = TASKS, pageArea?: HTMLElement) => (
  <Card offers={offers} day={day} reminders={reminders} pageArea={pageArea} />
);
/** Draws the card with these offers. Called again, it hands the same card new ones. */
const show = (offers: readonly Offer[], day?: string, reminders?: ReminderItem[]) => draw(card(offers, day, reminders));

/** Leaves Home: the card is taken down, as when another page opens. */
async function leave() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}

/** Time passes with the page awake: the clock and the page's timers move together. */
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** Long enough after a change for a press to count as meant for what is on screen now. */
const settle = () => passTime(350);

/** A text box somewhere else on the page, with the keyboard in it. */
function typeElsewhere() {
  const box = document.body.appendChild(document.createElement('input'));
  act(() => box.focus());
  return box;
}

const isUp = () => document.querySelector('.do-now-card') !== null;
const title = () => document.querySelector('.do-now-title')?.textContent ?? null;
const detail = () => document.querySelector('.do-now-detail')?.textContent ?? null;
const clock = () => document.querySelector('[role="timer"]')?.textContent ?? null;
const status = () => document.querySelector('.do-now-card [role="status"]')?.textContent ?? null;
/** The light behind the words: where it began, and whether it moves. */
const light = () => {
  const style = document.querySelector<HTMLElement>('.do-now-card .two-minute-light')?.style;
  return style ? [style.animationDelay, style.animationPlayState] : null;
};
const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent;
const buttons = () => [...document.querySelectorAll('.do-now-card button')].map(nameOf);
const shield = () => document.querySelector('.do-now-shield');
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.do-now-card button')].find((one) => nameOf(one) === name) ?? null;

async function press(name: string) {
  const target = button(name);
  if (!target) throw new Error(`There is no "${name}" button on the card, only ${buttons().join(', ')}`);
  await act(async () => target.click());
}
/** The same with the keyboard, which is then on the button. */
async function enter(name: string) {
  act(() => button(name)!.focus());
  await press(name);
}
const undo = () => act(async () => theWord.now()!.undo!());

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(at(10, 15));
  window.localStorage.clear();
  [onOpenService, prefetchService, tick, move, finish].forEach((spy) => spy.mockClear());
  rememberNotToday(null);
  consumePendingFocusTask();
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

describe('the start card on Home', () => {
  it('says beside the time that something is urgent, not in the colour of what is late', async () => {
    await show([PLANTS], TODAY, [task('plants', 'Water the plants', '2026-12-22', null, { tag: 'Urgent' })]);
    expect(detail()).toBe('Since yesterday Urgent');
    expect(document.querySelector('.do-now-detail .is-late')?.textContent).toBe('Since yesterday');
    await show([PLANTS]);
    expect(detail()).toBe('Since yesterday');
  });

  it('offers the most pressing thing, what to do with it, and the way to another one', async () => {
    await show(ALL);
    expect(document.querySelector('.do-now-card')?.getAttribute('aria-label')).toBe('A good place to start');
    expect([title(), detail()]).toEqual(['Water the plants', 'Since yesterday']);
    expect(document.querySelector('.do-now-detail .is-late')?.textContent).toBe('Since yesterday');
    expect(buttons()).toEqual([
      'Pick another', 'Hide until tomorrow', 'Start 2 minutes', 'Already done', 'Today', 'Tomorrow', 'Saturday'
    ]);
  });

  it('marks only what is late as late, and offers other days only for that', async () => {
    await show([REPORT, CALLS]);
    expect(detail()).toBe('Today at 3:00 PM');
    expect(document.querySelector('.do-now-card .is-late')).toBeNull();
    expect(buttons()).toEqual(['Pick another', 'Hide until tomorrow', 'Start 2 minutes', 'Already done']);
  });

  it('is not there when nothing is worth offering', async () => {
    await show([]);
    expect(isUp()).toBe(false);
    expect(document.querySelectorAll('button').length).toBe(0);
    // Nothing came or went, so no press is held back either.
    expect(shield()).toBeNull();
  });

  it('goes through the offers in order with "Pick another", and starts over after the last', async () => {
    await show(ALL);
    const seen = [title()];
    for (let i = 0; i < 4; i += 1) {
      await settle();
      await press('Pick another');
      seen.push(title());
    }
    expect(seen).toEqual(['Water the plants', 'Team meeting', '3 Quick Calls', 'Write the report', 'Water the plants']);
  });

  it('has no "Pick another" when there is only one thing to offer', async () => {
    await show([CALLS]);
    expect(buttons()).toEqual(['Hide until tomorrow', 'Start 2 minutes']);
  });

  it('never offers "Start 2 minutes" for a missed meeting: it is done, or it moves', async () => {
    await show([MEETING, PLANTS]);
    expect(title()).toBe('Team meeting');
    expect(buttons()).toEqual(['Pick another', 'Hide until tomorrow', 'Done', 'Today', 'Tomorrow', 'Saturday']);

    await settle();
    await press('Pick another');
    expect(buttons()).toContain('Start 2 minutes');
    expect(buttons()).not.toContain('Done');
  });

  it('ticks the missed one, or moves it to the day that was pressed', async () => {
    await show([MEETING]);
    await settle();
    await press('Tomorrow');
    expect(move.mock.calls).toEqual([[TASKS[1], TOMORROW]]);
    await press('Done');
    expect(tick.mock.calls).toEqual([[TASKS[1]]]);
  });

  it('ticks one that was done already without starting it', async () => {
    await show([PLANTS]);
    await settle();
    await press('Already done');
    expect(tick.mock.calls).toEqual([[TASKS[0]]]);
    expect(clock()).toBeNull();
  });

  it('changes nothing until a button is pressed', async () => {
    await show(ALL);
    await settle();
    [onOpenService, tick, move, finish].forEach((spy) => expect(spy).not.toHaveBeenCalled());
    expect(theWord.now()).toBeNull();
  });

  it('says which task each button is for', async () => {
    await show(ALL);
    for (const name of ['Start 2 minutes', 'Already done', 'Tomorrow']) {
      expect(document.getElementById(button(name)!.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Water the plants');
    }
  });
});

describe('two minutes in the card', () => {
  it('run right there: nothing opens and nothing is saved', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    expect([title(), status(), clock()]).toEqual(['Water the plants', 'Just two minutes', '2:00']);
    expect(buttons()).toEqual(['Stop', 'Done', 'Pause', 'Keep going']);
    [onOpenService, tick, move, finish].forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });

  it('count down, and say kindly when they are over', async () => {
    await show([PLANTS]);
    await settle();
    await press('Start 2 minutes');
    await passTime(1000);
    expect(clock()).toBe('1:59');
    await passTime(118_000);
    expect([clock(), status()]).toEqual(['0:01', 'Just two minutes']);
    await passTime(1000);
    expect([clock(), status()]).toEqual([null, 'Two minutes are over. Well started.']);
    expect(light()).toBeNull();
    expect(buttons()).toEqual(['Stop', 'Done', 'Keep going']);
    expect(tick).not.toHaveBeenCalled();
  });

  it('wait while they are paused', async () => {
    await show([PLANTS]);
    await settle();
    await press('Start 2 minutes');
    await passTime(30_000);
    await press('Pause');
    expect([clock(), status()]).toEqual(['1:30', 'Paused']);
    await passTime(600_000);
    expect(clock()).toBe('1:30');
    await press('Resume');
    await passTime(10_000);
    expect([clock(), status()]).toEqual(['1:20', 'Just two minutes']);
  });

  it('have a light that is as far as the clock from its first moment, and rests with it', async () => {
    await show([CALLS]);
    await settle();
    await press('Start 2 minutes');
    expect([clock(), light()]).toEqual(['2:00', ['0s', 'running']]);
    await passTime(40_000);
    // Moving on by itself is up to the light. Told again where to begin, it would jump.
    expect([clock(), light()]).toEqual(['1:20', ['0s', 'running']]);
    await press('Done');
    expect([title(), clock(), light()]).toEqual(['Call mom back', '2:00', ['0s', 'running']]);

    await passTime(30_000);
    await press('Pause');
    expect([clock(), light()]).toEqual(['1:30', ['0s', 'paused']]);
    // Another page was open meanwhile. The card is drawn anew, and the light has to catch up.
    await leave();
    await passTime(5000);
    await show([CALLS]);
    expect([clock(), light()]).toEqual(['1:30', ['-30s', 'paused']]);
    await settle();
    await press('Resume');
    await passTime(10_000);
    expect([clock(), light()]).toEqual(['1:20', ['-30s', 'running']]);
  });

  it('name one tiny step to begin with: the first open one, or one that fits the words', async () => {
    const begin = async (one: Partial<ReminderItem>) => {
      const reminder = task('a', 'Do it', TODAY, null, one);
      await show([{ ...REPORT, key: 'next:a', title: reminder.title, ids: ['a'] }], TODAY, [reminder]);
      await settle();
      await press('Start 2 minutes');
      const words = detail();
      await leave();
      setActiveUserScopeId('nobody');
      setActiveUserScopeId(null);
      return words;
    };
    const steps = [{ id: '1', title: 'Collect the numbers', completed: true }, { id: '2', title: 'Draft the first slide', completed: false }];
    expect(await begin({ subReminders: steps })).toBe('First tiny step: Draft the first slide');
    expect(await begin({ category: 'finance' })).toMatch(/^First tiny step: \S/);
    expect(await begin({})).toBe('Only start. You can stop whenever you like.');
  });

  it('end with "Stop", and the same offer is back', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    await settle();
    await press('Stop');
    expect([title(), clock(), buttons()[2]]).toEqual(['Water the plants', null, 'Start 2 minutes']);
    [tick, move, finish].forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });

  it('go on in the Focus Timer with "Keep going", which is fetched as soon as somebody points at it', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    await settle();
    expect(prefetchService).not.toHaveBeenCalled();
    await act(async () => { button('Keep going')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    expect(prefetchService).toHaveBeenLastCalledWith('pomodoro');
    prefetchService.mockClear();
    await enter('Keep going');
    expect(prefetchService).toHaveBeenLastCalledWith('pomodoro');

    expect(onOpenService.mock.calls).toEqual([['pomodoro']]);
    expect(consumePendingFocusTask()).toBe('Water the plants');
    expect(clock()).toBeNull();
    expect(tick).not.toHaveBeenCalled();
  });

  it('walk through every task of a batch in order, and say at the end what happened', async () => {
    await show([CALLS, REPORT]);
    await settle();
    await press('Start 2 minutes');
    expect([title(), status(), buttons()]).toEqual([
      'Call the dentist', 'Just two minutes · 1 of 3', ['Skip', 'Stop', 'Done', 'Pause', 'Keep going']
    ]);
    await passTime(40_000);
    await press('Done');
    expect(tick.mock.calls).toEqual([[TASKS[2]]]);
    // Each one gets its own two minutes.
    expect([title(), status(), clock()]).toEqual(['Call mom back', 'Just two minutes · 2 of 3', '2:00']);
    await settle();
    await press('Skip');
    expect([title(), status()]).toEqual(['Call the plumber', 'Just two minutes · 3 of 3']);
    await settle();
    await press('Done');
    expect(tick.mock.calls).toEqual([[TASKS[2]], [TASKS[4]]]);
    expect(finish.mock.calls.map(([words]) => words)).toEqual(['', '', '1 done, 1 skipped']);
    expect([title(), clock()]).toEqual(['3 Quick Calls', null]);
  });

  it('ask about one of the batch whose time has passed, with the days it can move to', async () => {
    const late = TASKS.map((one) => (one.id === 'c1' ? task('c1', 'Call the dentist', TODAY, '09:00') : one));
    await show([CALLS], TODAY, late);
    await settle();
    await press('Start 2 minutes');
    expect([title(), detail(), status(), clock()]).toEqual([
      'Call the dentist', 'Since 9:00 AM', 'Is it done, or should it move? · 1 of 3', null
    ]);
    expect(buttons()).toEqual(['Skip', 'Stop', 'Done', 'Today', 'Tomorrow', 'Saturday']);
    await settle();
    await press('Saturday');
    expect(move.mock.calls).toEqual([[late[2], '2026-12-26']]);
    expect([title(), clock()]).toEqual(['Call mom back', '2:00']);
  });

  it('pass over one that was finished or deleted somewhere else, also while it is up', async () => {
    await show([CALLS]);
    await settle();
    await press('Start 2 minutes');
    await show([CALLS], TODAY, TASKS.filter(({ id }) => id !== 'c1').map((one) => (one.id === 'c2' ? { ...one, completed: true } : one)));
    expect([title(), status()]).toEqual(['Call the plumber', 'Just two minutes · 3 of 3']);
    await show([REPORT], TODAY, TASKS.filter(({ id }) => id === 'report'));
    expect([title(), clock()]).toEqual(['Write the report', null]);
  });

  it('go on while another page is open, also for something that is no longer the first offer', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    await leave();
    await passTime(50_000);
    await show([MEETING, REPORT]);
    expect([title(), clock()]).toEqual(['Water the plants', '1:10']);
  });

  it('are not there for another account', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    await leave();
    setActiveUserScopeId('account-b');
    await show([REPORT]);
    expect([title(), clock()]).toEqual(['Write the report', null]);
  });
});

describe('the keyboard on the start card', () => {
  it('stays on "Pick another"', async () => {
    await show(ALL);
    await settle();
    await enter('Pick another');
    expect(document.activeElement).toBe(button('Pick another'));
  });

  it('goes to the words when the two minutes begin, and stays on "Done" from one to the next', async () => {
    await show([CALLS]);
    await settle();
    await enter('Start 2 minutes');
    expect(document.activeElement).toBe(document.querySelector('.start-words'));
    expect(document.activeElement!.textContent).toContain('Call the dentist');
    await settle();
    await enter('Done');
    expect(title()).toBe('Call mom back');
    expect(document.activeElement).toBe(button('Done'));
  });

  it('goes to the next offer when a run is over, and stays at the place of the card when nothing is left', async () => {
    await show([PLANTS]);
    await settle();
    await enter('Start 2 minutes');
    await settle();
    await enter('Stop');
    expect(document.activeElement).toBe(button('Start 2 minutes'));
    await show([]);
    expect(document.activeElement).toBe(document.querySelector('.start-place'));
  });

  it('is never taken from somewhere else', async () => {
    await show(ALL);
    const box = typeElsewhere();
    await show([REPORT]);
    await show([]);
    await show([CALLS]);
    expect(document.activeElement).toBe(box);
  });

  it('does not press the next one while Enter is held down', async () => {
    await show(ALL);
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    button('Start 2 minutes')!.dispatchEvent(held);
    expect(held.defaultPrevented).toBe(true);
    const once = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    button('Start 2 minutes')!.dispatchEvent(once);
    expect(once.defaultPrevented).toBe(false);
  });
});

describe('a double tap on the start card', () => {
  it('moves on by one with "Pick another", not by two', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await press('Pick another');
    expect(title()).toBe('Team meeting');

    // The same holds a moment later, just short of the wait.
    await passTime(349);
    await press('Pick another');
    expect(title()).toBe('Team meeting');

    await passTime(1);
    await press('Pick another');
    expect(title()).toBe('3 Quick Calls');
  });

  it('does not finish, move or hide what "Pick another" has only just brought up', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');

    // The buttons are where they were, but they now stand for another task.
    for (const name of ['Done', 'Tomorrow', 'Hide until tomorrow']) await press(name);
    expect(tick).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
    expect(title()).toBe('Team meeting');

    await settle();
    await press('Done');
    expect(tick.mock.calls).toEqual([[TASKS[1]]]);
  });

  it('starts once, and does not finish what it has just started', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    // "Done" stands now where "Start 2 minutes" was.
    for (const name of ['Done', 'Stop', 'Keep going', 'Pause']) await press(name);
    expect([title(), status(), clock()]).toEqual(['Water the plants', 'Just two minutes', '2:00']);
    expect(tick).not.toHaveBeenCalled();
    expect(onOpenService).not.toHaveBeenCalled();
  });

  it('finishes one of a batch, not two', async () => {
    await show([CALLS]);
    await settle();
    await press('Start 2 minutes');
    await settle();
    await press('Done');
    await press('Done');
    await press('Skip');
    expect(tick).toHaveBeenCalledTimes(1);
    expect(title()).toBe('Call mom back');
  });

  it('holds back a press on a card that has only just come up', async () => {
    await show(ALL);
    for (const name of ['Start 2 minutes', 'Already done', 'Tomorrow', 'Pick another', 'Hide until tomorrow']) await press(name);
    expect([title(), clock()]).toEqual(['Water the plants', null]);
    expect(tick).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();

    await settle();
    await press('Start 2 minutes');
    expect(clock()).toBe('2:00');
  });

  it('holds back a press when fresh data changes what the card offers', async () => {
    await show([REPORT, CALLS]);
    await settle();

    // The meeting's time passes: the card now offers something else under the same finger.
    await show([MEETING, REPORT, CALLS]);
    expect(title()).toBe('Team meeting');
    await press('Done');
    expect(tick).not.toHaveBeenCalled();

    await settle();
    await press('Done');
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('does not hold back a press when fresh data leaves the card as it was', async () => {
    await show(ALL);
    await settle();

    await show([...ALL]);
    expect(shield()).toBeNull();
    await press('Start 2 minutes');
    expect(clock()).toBe('2:00');
  });

  it('covers the page for a moment whenever the card comes, changes or goes', async () => {
    // Comes: the rest of Home moves down.
    await show([]);
    await show(ALL);
    expect(shield()).not.toBeNull();
    await passTime(349);
    expect(shield()).not.toBeNull();
    await passTime(1);
    expect(shield()).toBeNull();

    // Changes.
    await press('Pick another');
    expect(shield()).not.toBeNull();
    await settle();
    expect(shield()).toBeNull();

    // Goes: the rest of Home moves up, to where the cross was.
    await press('Hide until tomorrow');
    expect(isUp()).toBe(false);
    expect(shield()).not.toBeNull();
    await settle();
    expect(shield()).toBeNull();
  });

  it('covers nothing when the card is there as soon as the page opens, because nothing moved', async () => {
    await show(ALL);
    expect(isUp()).toBe(true);
    expect(shield()).toBeNull();
  });

  it('keeps the page covered for the whole wait when the card changes twice in a row', async () => {
    await show([]);
    await show([REPORT]);
    await passTime(200);
    await show([MEETING, REPORT]);
    await passTime(200);
    // 400 ms after the first change, but only 200 ms after the second.
    expect(shield()).not.toBeNull();
    await passTime(150);
    expect(shield()).toBeNull();
  });

  it('covers the part of the page it is given, and only that', async () => {
    // Home hands over itself: everything that moves when the card comes or goes.
    const home = document.createElement('section');
    const bar = document.createElement('nav');
    document.body.append(bar, home);
    root = createRoot(home.appendChild(document.createElement('div')));
    await draw(card([], TODAY, TASKS, home));
    await draw(card(ALL, TODAY, TASKS, home));

    expect(shield()?.parentElement).toBe(home);
    expect(bar.contains(shield())).toBe(false);
    await settle();
    expect(shield()).toBeNull();
    expect(home.contains(document.querySelector('.do-now-card'))).toBe(true);
  });

  it('lifts the cover in development mode too, where every effect is run twice when the card is first drawn', async () => {
    await draw(<StrictMode>{card([])}</StrictMode>);
    expect(shield()).toBeNull();
    await draw(<StrictMode>{card(ALL)}</StrictMode>);
    expect(shield()).not.toBeNull();
    await passTime(349);
    expect(shield()).not.toBeNull();
    await passTime(1);
    expect(shield()).toBeNull();

    // And the card works from there on.
    await press('Pick another');
    expect(title()).toBe('Team meeting');
    expect(shield()).not.toBeNull();
    await settle();
    expect(shield()).toBeNull();
    await leave();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cannot be seen or reached by a screen reader, and takes no keyboard focus', async () => {
    await show([]);
    await show(ALL);
    expect(shield()?.getAttribute('aria-hidden')).toBe('true');
    expect(shield()?.textContent).toBe('');
    expect(shield()?.hasAttribute('tabindex')).toBe(false);
  });

  it('does not leave the buttons dead when the device clock is set back', async () => {
    await show(ALL);
    vi.setSystemTime(at(9, 0));
    await press('Pick another');
    expect(title()).toBe('Team meeting');
  });

  it('stops its clocks when Home is left', async () => {
    await show([]);
    await show(ALL);
    expect(vi.getTimerCount()).toBe(1);
    await settle();
    await press('Start 2 minutes');
    await settle();
    expect(vi.getTimerCount()).toBe(1);
    await leave();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('"Hide until tomorrow" on the start card', () => {
  const NOTE = '“A good place to start” is hidden until tomorrow.';
  const hide = async () => {
    await show(ALL);
    await settle();
    await press('Hide until tomorrow');
  };

  it('takes the card away, starts nothing, and can be taken back', async () => {
    await hide();
    expect(isUp()).toBe(false);
    expect(onOpenService).not.toHaveBeenCalled();
    expect(theWord.now()!.words).toBe('Hidden until tomorrow');

    await undo();
    expect(title()).toBe('Water the plants');
    expect(document.body.textContent).not.toContain(NOTE);
    await leave();
    await show(ALL);
    expect(isUp()).toBe(true);
  });

  it('keeps it away after a visit to another page', async () => {
    await hide();
    await leave();

    await show(ALL);
    expect(isUp()).toBe(false);
    // Nothing came or went this time.
    expect(shield()).toBeNull();
  });

  it('keeps it away when the tasks change later that day', async () => {
    await hide();
    await show([MEETING]);
    await show([REPORT, CALLS]);
    expect(isUp()).toBe(false);
  });

  it('brings it back the next day, starting again with the most pressing task', async () => {
    await show(ALL);
    await settle();
    await press('Pick another');
    await settle();
    await press('Hide until tomorrow');
    expect(isUp()).toBe(false);

    await show(ALL, TOMORROW);
    expect(title()).toBe('Water the plants');
    expect(buttons().slice(0, 3)).toEqual(['Pick another', 'Hide until tomorrow', 'Start 2 minutes']);
  });

  it('holds for the account it was pressed in, not for another one', async () => {
    setActiveUserScopeId('account-a');
    await hide();
    expect(isUp()).toBe(false);
    await leave();

    for (const other of ['account-b', null]) {
      setActiveUserScopeId(other);
      await show(ALL);
      expect(title()).toBe('Water the plants');
      await leave();
    }

    setActiveUserScopeId('account-a');
    await show(ALL);
    expect(isUp()).toBe(false);
  });

  it('tells the keyboard and a screen reader where the card went, and leads back to it', async () => {
    await show(ALL);
    await settle();
    await enter('Hide until tomorrow');

    const note = document.activeElement as HTMLElement;
    expect(note.textContent).toBe(NOTE);
    // It can be read, but Tab does not stop on it again.
    expect(note.getAttribute('tabindex')).toBe('-1');
    expect(note.classList.contains('sr-only')).toBe(true);

    await undo();
    expect(document.activeElement).toBe(button('Start 2 minutes'));
  });

  it('leaves the keyboard where it is when Home reads its data again', async () => {
    await hide();
    const box = typeElsewhere();

    // Home has nothing to offer for a moment, then has it again, for as long as it stays open.
    for (let times = 0; times < 2; times += 1) {
      await show([]);
      expect(document.activeElement).toBe(box);
      await show(ALL);
      expect(document.activeElement).toBe(box);
      expect(isUp()).toBe(false);
    }
  });

  it('keeps the line under the keyboard while Home reads its data again', async () => {
    await show(ALL);
    await settle();
    await enter('Hide until tomorrow');
    const note = document.activeElement as HTMLElement;
    expect(note.textContent).toBe(NOTE);

    // If the line were taken away for that moment, the keyboard would be left with nothing.
    for (const offers of [[], ALL]) {
      await show(offers);
      expect(note.isConnected).toBe(true);
      expect(document.activeElement).toBe(note);
    }
  });

  it('moves the keyboard to the line on the press only, not when the line comes back by itself', async () => {
    setActiveUserScopeId('account-a');
    await hide();
    const box = typeElsewhere();

    // Another account takes over while Home stays open. The line was about the first account.
    setActiveUserScopeId('account-b');
    await show([]);
    expect(document.body.textContent).not.toContain(NOTE);
    await show(ALL);
    expect(title()).toBe('Water the plants');
    expect(document.body.textContent).not.toContain(NOTE);

    // The first account is back. Its card is still hidden and the line says so again, but nobody
    // pressed anything: the keyboard stays where it is.
    setActiveUserScopeId('account-a');
    await show([]);
    await show(ALL);
    expect(isUp()).toBe(false);
    expect(document.body.textContent).toContain(NOTE);
    expect(document.activeElement).toBe(box);
  });

  it('takes the line away the next day, also when there is nothing to offer then', async () => {
    await hide();
    expect(document.body.textContent).toContain(NOTE);

    // Home stayed open over midnight, and the new day has nothing worth offering.
    await show([], TOMORROW);
    expect(isUp()).toBe(false);
    expect(document.body.textContent).not.toContain(NOTE);
  });

  it('says nothing about it on a later visit, or next to a card that is up', async () => {
    await hide();
    expect(document.body.textContent).toContain(NOTE);
    await show(ALL, TOMORROW);
    expect(title()).toBe('Water the plants');
    expect(document.body.textContent).not.toContain(NOTE);

    await leave();
    rememberNotToday({ scope: null, day: TODAY });
    await show(ALL);
    expect(isUp()).toBe(false);
    expect(document.body.textContent).toBe('');
  });

  it('does not stop two minutes that were already running', async () => {
    await show(ALL);
    await settle();
    await press('Start 2 minutes');
    await leave();
    rememberNotToday({ scope: null, day: TODAY });
    await show(ALL);
    expect(clock()).toBe('2:00');
    await settle();
    await press('Stop');
    expect(isUp()).toBe(false);
  });
});

describe('what the start card keeps showing as the tasks change', () => {
  const pickCalls = async () => {
    await show(ALL);
    for (let i = 0; i < 2; i += 1) {
      await settle();
      await press('Pick another');
    }
    expect(title()).toBe('3 Quick Calls');
    await settle();
  };

  it('stays on what "Pick another" chose while that is still on offer', async () => {
    await pickCalls();
    // A new late task arrives ahead of it, and another one leaves.
    await show([{ ...PLANTS, key: 'late:bins', title: 'Take out the bins', ids: ['bins'] }, PLANTS, CALLS, REPORT]);
    expect(title()).toBe('3 Quick Calls');
    // Nothing moved under the finger, so no press is held back.
    expect(shield()).toBeNull();

    await press('Pick another');
    expect(title()).toBe('Write the report');
  });

  it('goes back to the most pressing one when what was chosen is no longer on offer', async () => {
    await pickCalls();
    await show([PLANTS, MEETING, REPORT]);
    expect(title()).toBe('Water the plants');
  });

  it('forgets what "Pick another" chose when the day changes', async () => {
    await pickCalls();
    await show(ALL, TOMORROW);
    expect(title()).toBe('Water the plants');
  });

  it('starts what "Pick another" chose, not what was shown first', async () => {
    await pickCalls();
    await press('Start 2 minutes');
    expect([title(), status()]).toEqual(['Call the dentist', 'Just two minutes · 1 of 3']);
  });

  it('shows the new details of the same offer without holding anything back', async () => {
    await show([CALLS]);
    await settle();

    await show([{ ...CALLS, title: '4 Quick Calls', ids: ['c1', 'c2', 'c3', 'report'] }]);
    expect(title()).toBe('4 Quick Calls');
    expect(shield()).toBeNull();
    await press('Start 2 minutes');
    expect(status()).toBe('Just two minutes · 1 of 4');
  });

  it('goes away by itself when the last offer is gone, and comes back with a new one', async () => {
    await show([REPORT]);
    await settle();

    await show([]);
    expect(isUp()).toBe(false);
    expect(shield()).not.toBeNull();
    await settle();

    await show([CALLS]);
    expect(title()).toBe('3 Quick Calls');
  });
});
