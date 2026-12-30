// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, WEEKS_KEY } from '../../../core/storage/keys';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { leaveLeaves, openLeaves } from '../../../core/ui/leaves';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { CalendarHeader } from '../components/CalendarHeader';
import { WeekAgendaView } from '../components/WeekAgendaView';
import { useCalendarOnShow } from '../hooks/useCalendarOnShow';
import { useOwnOrder } from '../hooks/useOwnOrder';
import { useReminderChanges } from '../hooks/useReminderChanges';
import { useReminders } from '../hooks/useReminders';

/* The calendar with the real list behind it. Only the size of things is made up, because jsdom has none:
   the days stand next to each other and are 100 wide, and every line in them is 20 high. */

/** Wednesday December 23, 2026, 9:40. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (id: string, date: string | null = null, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderItem => ({
  id,
  title: id,
  tag: 'General',
  completed: false,
  createdAt: 1,
  updatedAt: 1,
  subReminders: [],
  schedule: date ? { date, time, repeat: 'none', ...more } : null
});
const SAVED = [
  reminder('invoice', '2026-12-22', '17:00'),
  reminder('dentist', '2026-12-23', '15:00'),
  reminder('milk', '2026-12-23'),
  reminder('slides', '2026-12-23'),
  reminder('train', '2026-12-24', '10:00'),
  reminder('read', '2026-12-24'),
  reminder('plants', '2026-12-24', '08:00', { repeat: 'daily' }),
  reminder('yoga', '2026-12-25', '18:00', { repeat: 'weekly', weeklyDays: [5] }),
  reminder('mom'),
  reminder('passport')
];

let root: Root;
let stage: HTMLElement;
let page: { saved: ReturnType<typeof useReminders> };
let said: Array<{ words: string; undo?: () => void }>;
const onLift = vi.fn();

function Page({ canMove = true }) {
  const saved = useReminders();
  const own = useOwnOrder(saved.reminders, NOW);
  const say = (words: string, offers: { undo?: () => void } = {}) => void said.push({ words, ...offers });
  const { changes } = useReminderChanges(saved, { ...own, say });
  const calendar = useCalendarOnShow(NOW);
  page = { saved };
  return (
    <>
      <CalendarHeader calendar={calendar} now={NOW} isAdding={false} onAdd={() => {}}>{null}</CalendarHeader>
      <WeekAgendaView
        reminders={saved.activeReminders}
        now={NOW}
        calendar={calendar}
        ownOrder={own.ownOrder}
        carrying={canMove ? { onLift, onPutDown: changes.putDown, say } : undefined}
        renderReminderCard={({ id, title }) => <div key={id} className="row">{title}</div>}
      />
    </>
  );
}

const all = (selector: string, within: ParentNode = stage) => [...within.querySelectorAll<HTMLElement>(selector)];
const placeOf = (day: string | null) => stage.querySelector<HTMLElement>(day ? `.cal-day[data-day="${day}"]` : '.cal-any')!;
const seen = (part: Element) => all('.cal-items > li:not(.cal-held)', part);
const isMonth = () => stage.querySelector('.cal-month') !== null;

function boxOf(this: Element) {
  if (this.matches('.cal-any')) return new DOMRect(100, 100, 700, 30);
  if (this.matches('.cal-in')) return new DOMRect(100, 200, 700, 500);
  // One day in full stands below the others.
  if (this.matches('.cal-card')) return new DOMRect(100, 760, 700, 100);
  const day = all('.cal-day').indexOf(this as HTMLElement);
  if (day < 0) return new DOMRect(0, 0, 900, 900);
  return new DOMRect(100 + (day % 7) * 100, 200 + Math.floor(day / 7) * 100, 100, isMonth() ? 100 : 500);
}
const layout: Record<string, (this: HTMLElement) => unknown> = {
  offsetParent() { return this.closest('.cal-day, .cal-any'); },
  offsetHeight() { return 20; },
  offsetWidth() { return 100; },
  offsetTop() { return this.closest('.cal-any') ? 0 : 40 + 20 * seen(this.closest('.cal-day')!).indexOf(this); },
  offsetLeft() { return this.closest('.cal-any') ? 100 * seen(this.closest('.cal-any')!).indexOf(this) : 0; }
};

const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
let finger = false;
let at = { x: 0, y: 0 };
const hand = (type: string, on: EventTarget = document.body) =>
  act(() => void on.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, isPrimary: true, pointerId: 1, pointerType: finger ? 'touch' : 'mouse'
  })));
const goTo = async (x: number, y: number) => {
  at = { x, y };
  hand('pointermove');
  // The hand is looked at on every frame, and a side turns the calendar one frame later.
  await wait(40);
};
const entry = (id: string, day: string | null) => all('.cal-ev', placeOf(day)).find((one) => one.querySelector('.cal-title')!.textContent === id)!;
/** Presses the words of a reminder and pulls a little. */
const lift = async (id: string, day: string | null) => {
  const { left, top } = placeOf(day).getBoundingClientRect();
  at = { x: left + 50, y: top + 45 };
  hand('pointerdown', entry(id, day).querySelector('.cal-title')!);
  await goTo(at.x + 7, at.y);
};
/** Over a day, in front of its line number `line`, or below all of them. */
const over = (day: string | null, line = 20) => {
  const { left, top } = placeOf(day).getBoundingClientRect();
  return day ? goTo(left + 50, Math.min(top + 40 + 20 * line + 1, top + (isMonth() ? 95 : 495))) : goTo(left + 100 * line + 10, top + 10);
};
const drop = async () => {
  hand('pointerup');
  await wait(100);
};
const undo = async () => {
  act(() => said.at(-1)!.undo!());
  await wait(30);
};
/** The titles in a day or under "Any day", with "----" where the others make room. */
const on = (day: string | null) => seen(placeOf(day)).map((line) => (line.matches('.cal-gap') ? '----' : (line.querySelector('.cal-title') ?? line).textContent));
const scheduleOf = (id: string) => page.saved.reminders.find((one) => one.id === id)!.schedule;
const plain = () => page.saved.reminders.map(({ id, schedule, tag }) => [id, schedule, tag]);
const card = () => document.querySelector('.carry');
const button = (name: string) => all('button').find((one) => (one.getAttribute('aria-label') ?? one.textContent) === name)!;
const press = (part: Element) => act(() => void part.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

async function open(reminders = SAVED, canMove = true) {
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS_TRASH, '[]');
  await act(async () => root.render(<Page canMove={canMove} />));
  await wait(30);
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'], now: NOW });
  window.localStorage.clear();
  // A week. The month has its own tests below.
  window.localStorage.setItem(WEEKS_KEY, '1');
  setActiveUserScopeId(null);
  said = [];
  finger = false;
  onLift.mockClear();
  stage = document.body.appendChild(document.createElement('div'));
  stage.className = 'ws-stage-body';
  root = createRoot(stage);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(boxOf);
  for (const [name, read] of Object.entries(layout)) {
    vi.spyOn(HTMLElement.prototype, name as 'offsetTop', 'get').mockImplementation(read as (this: HTMLElement) => number);
  }
  // A day that opens asks whether something is still moving. jsdom does not know that question.
  HTMLElement.prototype.getAnimations = () => [];
});
afterEach(async () => {
  act(leaveLeaves);
  await act(async () => root.unmount());
  vi.advanceTimersByTime(100);
  stage.remove();
  expect(card()).toBeNull();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).getAnimations;
});

describe('carrying in the calendar', () => {
  it('gives a reminder the day it is put on, keeps its time, and can be taken back', async () => {
    await open();
    const before = plain();
    await lift('dentist', '2026-12-23');
    expect(card()?.querySelector('.cal-title')?.textContent).toBe('dentist');
    expect(on('2026-12-23')).toEqual(['----', 'milk', 'slides']);
    expect(onLift).toHaveBeenCalledTimes(1);

    await over('2026-12-24');
    expect(on('2026-12-23')).toEqual(['milk', 'slides']);
    expect(on('2026-12-24')).toEqual(['plants', 'train', '----', 'read']);
    expect(all('.is-under').map((day) => day.dataset.day)).toEqual(['2026-12-24']);
    // The room for it is not the reminder itself, so nobody who looks for that one finds it there.
    expect(all('.cal-gap').length).toBe(1);
    expect(all('.cal-gap [data-reminder-id]')).toEqual([]);
    expect(plain()).toEqual(before);

    await drop();
    expect(scheduleOf('dentist')).toMatchObject({ date: '2026-12-24', time: '15:00', repeat: 'none' });
    expect(on('2026-12-24')).toEqual(['plants', 'train', 'dentist', 'read']);
    expect(said.map(({ words }) => words)).toEqual(['Moved to tomorrow']);
    expect(all('.is-under, .cal-gap, .cal-held, .cal-carrying')).toEqual([]);
    await undo();
    expect(plain()).toEqual(before);
  });

  it('takes the day off under "Any day", and gives one to what waits there', async () => {
    await open();
    const before = plain();
    await lift('dentist', '2026-12-23');
    await over(null, 1);
    expect(on(null)).toEqual(['mom', '----', 'passport']);
    await drop();
    expect(scheduleOf('dentist')).toBeNull();
    expect(on(null)).toEqual(['mom', 'dentist', 'passport']);
    expect(said.at(-1)!.words).toBe('Any day is fine now');
    await undo();
    expect(plain()).toEqual(before);

    await lift('mom', null);
    await over('2026-12-26');
    await drop();
    expect(scheduleOf('mom')).toMatchObject({ date: '2026-12-26', time: null, repeat: 'none' });
    expect(on(null)).toEqual(['passport']);
    await undo();
    expect(plain()).toEqual(before);
  });

  it('can take the last one away from "Any day" and put one there again', async () => {
    await open([reminder('mom'), reminder('milk', '2026-12-23')]);
    await lift('mom', null);
    await over('2026-12-24');
    await drop();
    expect(on(null)).toEqual([]);
    await lift('milk', '2026-12-23');
    await over(null, 0);
    expect(on(null)).toEqual(['----']);
    await drop();
    expect(on(null)).toEqual(['milk']);
  });

  it('moves a rhythm as a whole, whichever of its turns is taken, and says so', async () => {
    await open();
    const before = plain();
    press(button('Next week'));
    await lift('yoga', '2027-01-01');
    await over('2026-12-31');
    expect(on('2026-12-31')).toEqual(['plants', '----']);
    await drop();
    expect(scheduleOf('yoga')).toMatchObject({ date: '2026-12-24', time: '18:00', repeat: 'weekly', weeklyDays: [4] });
    expect(said.at(-1)!.words).toBe('Every Thursday from now on');
    expect([on('2026-12-31'), on('2027-01-01')]).toEqual([['plants', 'yoga'], ['plants']]);
    await undo();
    expect(plain()).toEqual(before);
  });

  it('says why something cannot stay, has no room for it there, and changes nothing', async () => {
    await open();
    const before = plain();
    await lift('milk', '2026-12-23');
    await over('2026-12-21');
    expect(on('2026-12-21')).toEqual([]);
    expect(card()?.className).toContain('is-no');
    expect(all('.is-under')).toEqual([]);
    await drop();
    await lift('plants', '2026-12-24');
    await over('2026-12-26');
    expect(on('2026-12-26')).toEqual(['plants']);
    await drop();
    expect(said.map(({ words }) => words)).toEqual(['That day is over, so it stays where it was', 'It comes every day anyway']);
    expect(plain()).toEqual(before);
    expect(on('2026-12-23')).toEqual(['dentist', 'milk', 'slides', 'plants'].slice(0, 3));
  });

  it('takes everything back with Escape, beside the page, and where it was before', async () => {
    await open();
    const before = plain();
    await lift('milk', '2026-12-23');
    await over('2026-12-25');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await drop();
    await lift('milk', '2026-12-23');
    await goTo(950, 400);
    expect(all('.cal-gap')).toEqual([]);
    await drop();
    await lift('milk', '2026-12-23');
    await over('2026-12-25');
    await over('2026-12-23', 1);
    expect(on('2026-12-23')).toEqual(['dentist', '----', 'slides']);
    await drop();
    expect(plain()).toEqual(before);
    expect(said).toEqual([]);
    expect(on('2026-12-23')).toEqual(['dentist', 'milk', 'slides']);
  });

  it('leaves a plain press alone, and moves nothing where nothing can be moved', async () => {
    await open();
    at = { x: 450, y: 245 };
    hand('pointerdown', entry('milk', '2026-12-23'));
    hand('pointerup', entry('milk', '2026-12-23'));
    press(entry('milk', '2026-12-23'));
    expect(openLeaves().map(({ key }) => key)).toEqual(['reminder:milk']);
    // The number of a day and the free room in it are only for pressing.
    hand('pointerdown', placeOf('2026-12-24').querySelector('.cal-num')!);
    await goTo(600, 400);
    hand('pointerup');
    expect(onLift).not.toHaveBeenCalled();

    await open(SAVED, false);
    await lift('milk', '2026-12-23');
    expect(card()).toBeNull();
    hand('pointerup');
  });
});

describe('the order in a day', () => {
  it('can be changed for what has no time, and is said and taken back like everything else', async () => {
    await open();
    const before = plain();
    await lift('slides', '2026-12-23');
    await over('2026-12-23', 1);
    expect(on('2026-12-23')).toEqual(['dentist', '----', 'milk']);
    await drop();
    expect(on('2026-12-23')).toEqual(['dentist', 'slides', 'milk']);
    expect(said.at(-1)!.words).toBe('Order changed');
    await undo();
    expect(on('2026-12-23')).toEqual(['dentist', 'milk', 'slides']);
    expect(plain()).toEqual(before);
    await lift('passport', null);
    await over(null, 0);
    await drop();
    expect(on(null)).toEqual(['passport', 'mom']);
  });

  it('is that of the clock for what has a time, wherever it is let go', async () => {
    await open();
    await lift('dentist', '2026-12-23');
    await over('2026-12-23', 3);
    expect(on('2026-12-23')).toEqual(['----', 'milk', 'slides']);
    await drop();
    expect(said).toEqual([]);
  });

  it('is really the one the gap has shown, for each of them on each day', async () => {
    await open();
    const wrong: string[] = [];
    for (const [id, from] of [['milk', '2026-12-23'], ['dentist', '2026-12-23'], ['mom', null], ['yoga', '2026-12-25']] as const) {
      for (const to of ['2026-12-23', '2026-12-24', '2026-12-26', null]) {
        for (const line of [0, 1, 3]) {
          await lift(id, from);
          await over(to, line);
          const shown = on(to).map((title) => (title === '----' ? id : title));
          const count = said.length;
          await drop();
          if (on(to).join() !== shown.join()) wrong.push(`${id} to ${to}, line ${line}: ${shown} became ${on(to)}`);
          if (said.length > count) await undo();
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 30_000);
});

describe('at a side of the calendar', () => {
  const heading = () => all('.cal-num')[0].getAttribute('aria-label');
  const right = 795;

  it('turns to the next week after a moment, and on and on, and the reminder can be put down there', async () => {
    await open();
    const pressed = entry('milk', '2026-12-23');
    await lift('milk', '2026-12-23');
    await goTo(right, 300);
    expect(all('.cal-edge.is-on').map((edge) => edge.className)).toEqual(['cal-edge is-right is-on']);
    await wait(560);
    expect(heading()).toContain('Dec 20');
    await wait(100);
    expect(heading()).toContain('Dec 27');
    // A finger loses what it has pressed when that leaves the page.
    expect(pressed.isConnected).toBe(true);
    expect(pressed.closest('li')!.className).toBe('cal-held');
    await wait(1150);
    expect(heading()).toContain('Dec 27');
    await wait(150);
    expect(heading()).toContain('Jan 3');
    await goTo(105, 300);
    await wait(700);
    expect(heading()).toContain('Dec 27');

    await over('2026-12-30');
    expect(all('.cal-edge.is-on')).toEqual([]);
    await drop();
    expect(scheduleOf('milk')).toMatchObject({ date: '2026-12-30' });
    expect(on('2026-12-30')).toEqual(['plants', 'milk']);
    await wait(3000);
    expect(heading()).toContain('Dec 27');
  });

  it('does not turn while the hand only passes, above the days, or where it was picked up', async () => {
    await open();
    await lift('milk', '2026-12-23');
    for (const [x, y] of [[right, 300], [600, 300], [right, 300], [right, 110]]) {
      await goTo(x, y);
      await wait(400);
    }
    await wait(2000);
    expect(heading()).toContain('Dec 20');
    await over('2026-12-26');
    await drop();

    // Picked up right at the side: nobody meant to turn. A little further out somebody does.
    at = { x: 792, y: 245 };
    hand('pointerdown', entry('milk', '2026-12-26').querySelector('.cal-title')!);
    await goTo(790, 270);
    await goTo(791, 290);
    await wait(3000);
    expect(heading()).toContain('Dec 20');
    await goTo(812, 290);
    await wait(700);
    expect(heading()).toContain('Dec 27');
    await over('2026-12-27');
    await drop();

    at = { x: 106, y: 245 };
    hand('pointerdown', entry('milk', '2026-12-27').querySelector('.cal-title')!);
    await goTo(108, 270);
    await goTo(107, 290);
    await wait(3000);
    expect(heading()).toContain('Dec 27');
    await goTo(88, 290);
    await wait(700);
    expect(heading()).toContain('Dec 20');
    await drop();
  });
});

describe('carrying in a month', () => {
  it('shows the one that was put on a full day, and turns to the next month', async () => {
    await open([...SAVED, ...['a', 'b', 'c', 'd', 'e'].map((id) => reminder(id, '2026-12-29'))]);
    press(button('Month'));
    await lift('milk', '2026-12-23');
    await over('2026-12-29', 2);
    expect(on('2026-12-29')).toEqual(['a', 'b', '----', '4 more']);
    await drop();
    expect(on('2026-12-29')).toEqual(['a', 'b', 'milk', '4 more']);

    await lift('slides', '2026-12-23');
    await goTo(795, 600);
    await wait(700);
    expect(all('.cal-day').map((day) => day.dataset.day)).toContain('2027-01-31');
    await over('2027-01-20');
    await drop();
    expect(scheduleOf('slides')).toMatchObject({ date: '2027-01-20' });
  });
});

describe('carrying with a finger', () => {
  it('begins after a rest, and never while the finger scrolls', async () => {
    await open();
    finger = true;
    at = { x: 450, y: 245 };
    const words = () => entry('milk', '2026-12-23').querySelector('.cal-title')!;
    hand('pointerdown', words());
    await goTo(450, 230);
    await wait(500);
    expect(card()).toBeNull();
    hand('pointerup');

    at = { x: 450, y: 245 };
    hand('pointerdown', words());
    await wait(400);
    expect(card()).not.toBeNull();
    await over('2026-12-25');
    await drop();
    expect(scheduleOf('milk')).toMatchObject({ date: '2026-12-25' });
  });

  it('keeps hold of the only one of a day, and that day is free meanwhile', async () => {
    await open([reminder('milk', '2026-12-23')]);
    const free = () => all('.cal-free').map((words) => words.closest<HTMLElement>('.cal-day')!.dataset.day);
    expect(free()).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
    finger = true;
    at = { x: 450, y: 245 };
    const pressed = entry('milk', '2026-12-23');
    hand('pointerdown', pressed.querySelector('.cal-title')!);
    await wait(400);
    await over('2026-12-25');
    // A finger loses what it has pressed when that leaves the page, also when nothing else stands there.
    expect(pressed.isConnected).toBe(true);
    expect([on('2026-12-23'), on('2026-12-25')]).toEqual([[], ['----']]);
    expect(free()).toEqual(['2026-12-23', '2026-12-24', '2026-12-26']);
    await drop();
    expect(on('2026-12-25')).toEqual(['milk']);
  });
});

describe('for somebody who asked for less movement', () => {
  it('works in the same way, and a still light shows for a moment where it is now', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    await open();
    await lift('milk', '2026-12-23');
    await over('2026-12-25');
    await drop();
    expect(all('.cal-lit').map((line) => line.textContent?.trim())).toEqual(['milk']);
    await wait(3000);
    expect(all('.cal-lit')).toEqual([]);
    expect(on('2026-12-25')).toEqual(['plants', 'yoga', 'milk']);
  });
});
