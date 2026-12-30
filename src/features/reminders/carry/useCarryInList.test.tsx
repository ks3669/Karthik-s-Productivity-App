// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import type { CalendarOnShow } from '../hooks/useCalendarOnShow';
import { ReminderResults } from '../components/ReminderResults';
import type { RenderRow } from '../components/listLayouts';

const NOW = new Date(2026, 11, 23, 9, 40);
const NONE = new Set<string>();
const TODAY = '2026-12-23';

const reminder = (title: string, date: string | null = null, time: string | null = null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule: date ? ({ date, time, repeat: 'none' } as ReminderSchedule) : null,
  ...more
});

/** The least a row needs to be carried: its words, its day to press, and a step below. */
const renderRow: RenderRow = ({ id, title }, mode, _place, _above, isInHand) => (
  <div key={id} className={`row${mode === 'active' ? ' is-movable' : ''}${isInHand ? ' is-in-hand' : ''}`} data-reminder-id={id}>
    <div className="row-line">
      <span className="row-title" tabIndex={0}>{title}</span>
      <button type="button" className="row-when">any time</button>
      <button type="button" className="row-more">⋯</button>
    </div>
    <div className="sub"><span>A step</span></div>
  </div>
);

const carrying = { onLift: vi.fn(), onPutDown: vi.fn(), show: vi.fn(), say: vi.fn() };
let root: Root;
let stage: HTMLElement;
let page: { current: HTMLElement };
/** Two pages next to each other, or one list below the other. */
let sideBySide: boolean;

const HIGH = 40;
const heightOf = (part: Element) => (part.matches('.is-in-hand') ? 0 : HIGH);
const lists = () => [...page.current.children].filter((part) => part.matches('.rows'));
const heightOfAll = (parts: Element[]) => parts.reduce((sum, part) => sum + heightOf(part), 0);
/** jsdom does not lay anything out. Here every line is 40 high, and what is in the hand takes no room. */
function boxOf(this: Element) {
  const index = lists().indexOf(this);
  if (index < 0) return new DOMRect(0, 0, 1000, 2000);
  const above = lists().slice(0, index).reduce((sum, list) => sum + heightOfAll([...list.children]), 0);
  return new DOMRect(sideBySide ? index * 500 : 0, sideBySide ? 0 : above, sideBySide ? 480 : 980, heightOfAll([...this.children]));
}

/** What the calendar shows. Only the calendar itself reads it. */
const MONTH: CalendarOnShow = {
  view: 'month', offset: 0, chosen: null, show: vi.fn(), turnTo: vi.fn(), turn: vi.fn(), choose: vi.fn(), goTo: vi.fn(), found: null, find: vi.fn()
};
const show = (active: ReminderItem[], more: Partial<Parameters<typeof ReminderResults>[0]> = {}) =>
  act(() =>
    root.render(
      <ReminderResults
        page={page}
        carrying={carrying}
        look="split"
        calendar={MONTH}
        addingAt={null}
        addLine={null}
        onAddOn={vi.fn()}
        now={NOW}
        active={active}
        completed={[]}
        layout="days"
        ownOrder={{}}
        onShowCategory={vi.fn()}
        alwaysToday
        needsDay={false}
        onShowParts={vi.fn()}
        query=""
        onAddQuery={vi.fn()}
        openCount={active.length}
        keep={NONE}
        revealed={NONE}
        completedOpen={false}
        onToggleCompleted={vi.fn()}
        renderRow={renderRow}
        {...more}
      />
    )
  );

const line = (title: string) =>
  [...stage.querySelectorAll<HTMLElement>('.rows > *')].find(
    (part) => (part.querySelector('h2, .row-title')?.textContent ?? '') === title
  )!;
/** The page from top to bottom, with "----" where the others make room. */
const read = () =>
  [...stage.querySelectorAll('.rows > :not(.is-in-hand)')].map((part) =>
    part.matches('.rem-gap') ? '----' : part.matches('.grp') ? `# ${part.querySelector('h2')!.textContent}` : (part.querySelector('.row-title') ?? part).textContent
  );

let at = { x: 0, y: 0 };
const hand = (type: string, on: Element, finger = false) =>
  act(() => void on.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, isPrimary: true, pointerId: 1, pointerType: finger ? 'touch' : 'mouse'
  })));
const frame = () => act(async () => { await vi.advanceTimersByTimeAsync(20); });

const lift = (title: string, part = '.row-title') => {
  const on = line(title).querySelector(part)!;
  at = { x: 100, y: 1 };
  hand('pointerdown', on);
  at = { x: 100, y: 9 };
  hand('pointermove', on);
};
/** Over the upper or the lower half of a line. */
const over = async (title: string, half: 'upper' | 'lower' = 'lower', x?: number) => {
  const { left, top } = line(title).parentElement!.getBoundingClientRect();
  at = { x: x ?? left + 100, y: top + line(title).offsetTop + (half === 'upper' ? 8 : 32) };
  hand('pointermove', document.body);
  await frame();
};
const drop = () => hand('pointerup', document.body);
const says = () => document.querySelector('.carry small')?.textContent;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.clearAllMocks();
  sideBySide = false;
  stage = document.body.appendChild(document.createElement('div'));
  stage.className = 'ws-stage-body';
  page = { current: stage.appendChild(document.createElement('section')) };
  root = createRoot(page.current);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(boxOf);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return heightOf(this);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    const all = [...this.parentElement!.children];
    return heightOfAll(all.slice(0, all.indexOf(this)));
  });
});
afterEach(() => {
  act(() => root.unmount());
  vi.advanceTimersByTime(100);
  stage.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('carrying by day', () => {
  const some = [
    reminder('Milk', TODAY),
    reminder('Dentist', TODAY, '15:00'),
    reminder('Read', '2026-12-24'),
    reminder('Party', '2026-12-26')
  ];

  it('leaves a gap where it was, shows the empty group too, and closes what is open', () => {
    show(some);
    expect(read()).toEqual(['# Today', 'Dentist', 'Milk', '# You can forget these for now', 'Read', 'Party']);
    lift('Milk');
    expect(read()).toEqual(['# Today', 'Dentist', '----', '# Any day', '# You can forget these for now', 'Read', 'Party']);
    expect(carrying.onLift).toHaveBeenCalledOnce();
    drop();
    expect(read()).toHaveLength(6);
    expect(carrying.onPutDown).not.toHaveBeenCalled();
  });

  it('makes room at every place, and says which day it would be', async () => {
    show(some);
    lift('Milk');
    await over('Dentist', 'upper');
    expect(read().slice(0, 3)).toEqual(['# Today', '----', 'Dentist']);
    expect(says()).toBe('');
    await over('Any day');
    expect(read().slice(2, 4)).toEqual(['# Any day', '----']);
    expect(says()).toBe('any day');
    await over('Party');
    expect(read().slice(-2)).toEqual(['Party', '----']);
    expect(says()).toBe('Saturday');

    drop();
    expect(carrying.onPutDown).toHaveBeenCalledExactlyOnceWith(
      'Milk',
      { change: { schedule: expect.objectContaining({ date: '2026-12-26' }) }, key: 'day:2026-12-26', words: 'Saturday' },
      { above: 'Party', below: null }
    );
    expect(read()).not.toContain('----');
  });

  it('is at the top of today above the first heading, and nowhere beside the page', async () => {
    show(some);
    lift('Read');
    await over('Today', 'upper');
    expect(read().slice(0, 3)).toEqual(['# Today', '----', 'Dentist']);
    await over('Dentist', 'lower', 1200);
    expect(read()).not.toContain('----');
    drop();
    expect(carrying.onPutDown).not.toHaveBeenCalled();
  });

  it('offers no "Any day" where only what has a day is shown', () => {
    show(some, { needsDay: true, alwaysToday: false });
    lift('Milk');
    expect(read()).not.toContain('# Any day');
  });

  it('opens no gap where it cannot stay, and says why', async () => {
    show([reminder('Invoice', null, null, { tag: 'Urgent' }), reminder('Mom')]);
    lift('Invoice');
    await over('Mom', 'upper');
    expect(read()).toEqual(['# Today', '# Any day', 'Mom', '# You can forget these for now']);
    // The list has closed up below the hand. That must not give it another place.
    await frame();
    drop();
    expect(carrying.say).toHaveBeenCalledExactlyOnceWith('Urgent ones without a day stay in Today');
    expect(carrying.onPutDown).not.toHaveBeenCalled();
  });

  it('looks only at the page the hand is on when there are two', async () => {
    sideBySide = true;
    show(some);
    lift('Milk');
    // As high as "Party" is on the right page, on the left one there is only the end of "Any day".
    const { offsetTop } = line('Party');
    at = { x: 600, y: offsetTop + 32 };
    hand('pointermove', document.body);
    await frame();
    expect(read().slice(-1)).toEqual(['----']);
    at = { x: 100, y: offsetTop + 32 };
    hand('pointermove', document.body);
    await frame();
    expect(read().slice(2, 4)).toEqual(['# Any day', '----']);
  });
});

describe('carrying between other groups', () => {
  it('stands where its time puts it in a part of the day, wherever the hand is', async () => {
    show([reminder('Milk', TODAY), reminder('Dentist', TODAY, '12:30'), reminder('Gym', TODAY, '16:30')], { layout: 'parts', alwaysToday: false });
    lift('Milk');
    for (const half of ['upper', 'lower'] as const) {
      await over('Dentist', half);
      expect(read()).toEqual([
        '# This morning', '# Do these anytime today', '# This afternoon', 'Dentist', '----', 'Gym', '# This evening', '# Tonight'
      ]);
    }
    expect(says()).toBe('1 PM');
    drop();
    expect(carrying.onPutDown.mock.calls[0][1]).toMatchObject({ change: { schedule: { date: TODAY, time: '13:00' } }, key: null });
  });

  it('has the whole list below the hand while there is nothing on the other page', async () => {
    sideBySide = true;
    // Late at night every part of the day has begun, so none of them stands on the right page.
    const night = new Date(2026, 11, 23, 22, 30);
    show([reminder('Milk', TODAY), reminder('Dentist', TODAY, '09:00')], { now: night, layout: 'parts', alwaysToday: false });
    lift('Dentist');
    expect(lists()[1].children).toHaveLength(0);
    await over('Milk', 'lower', 700);
    expect(read().slice(-2)).toEqual(['Milk', '----']);
  });

  it('can go to another category, also to one that is empty', async () => {
    show([reminder('Milk'), reminder('Rent', null, null, { category: 'finance' })], { layout: 'categories' });
    expect(read()).toEqual(['# Finance', 'Rent', '# No category', 'Milk']);
    lift('Milk');
    expect(read().slice(0, 4)).toEqual(['# Finance', 'Rent', '# No category', '----']);
    expect(read()).toContain('# Travel');
    await over('Travel');
    expect(says()).toBe('Travel');
    drop();
    expect(carrying.onPutDown).toHaveBeenCalledExactlyOnceWith(
      'Milk',
      { change: { category: 'travel' }, key: 'category:travel', words: 'Travel' },
      { above: null, below: null }
    );
  });
});

describe('what can be picked up', () => {
  const lifted = () => stage.querySelector('.is-in-hand') !== null;

  it('is a row with an order, but not its buttons, its steps, a search or what is done', () => {
    show([reminder('Milk', TODAY)], { completed: [reminder('Walk', null, null, { completed: true })], completedOpen: true });
    for (const part of ['.row-when', '.row-more', '.sub span']) {
      lift('Milk', part);
      expect(lifted()).toBe(false);
      drop();
    }
    lift('Walk');
    expect(lifted()).toBe(false);
    drop();
    lift('Milk', '.row-line');
    expect(lifted()).toBe(true);
    drop();
    show([reminder('Milk', TODAY)], { layout: 'flat', alwaysToday: false, query: 'mi' });
    lift('Milk');
    expect(read()).not.toContain('----');
  });

  it('also begins on the day with a finger that rests, but not on the menu', async () => {
    show([reminder('Milk', TODAY)]);
    for (const [part, isLifted] of [['.row-more', false], ['.row-when', true]] as const) {
      const on = line('Milk').querySelector(part)!;
      hand('pointerdown', on, true);
      await act(async () => { await vi.advanceTimersByTimeAsync(400); });
      expect(lifted()).toBe(isLifted);
      hand('pointerup', on, true);
    }
  });

  it('moves with Alt and the arrow keys through all the groups, and the empty ones too', () => {
    const alt = (title: string, key: string) =>
      act(() => void line(title).querySelector('.row-title')!.dispatchEvent(new KeyboardEvent('keydown', { key, altKey: true, bubbles: true, cancelable: true })));
    const last = () => carrying.onPutDown.mock.calls.at(-1)?.slice(1);
    show([reminder('Dentist', TODAY, '15:00'), reminder('Milk', TODAY), reminder('Read', '2026-12-24')]);
    alt('Milk', 'ArrowUp');
    expect(last()).toEqual([{ change: {}, key: 'today', words: '' }, { above: null, below: 'Dentist' }]);
    alt('Milk', 'ArrowDown');
    expect(last()).toEqual([{ change: { schedule: null }, key: 'anyDay', words: 'any day' }, { above: null, below: null }]);
    alt('Read', 'ArrowUp');
    expect(last()?.[0]).toMatchObject({ key: 'anyDay' });
    carrying.onPutDown.mockClear();
    alt('Read', 'ArrowDown');
    alt('Dentist', 'ArrowUp');
    expect(carrying.onPutDown).not.toHaveBeenCalled();
    expect(lifted()).toBe(false);

    // It cannot stand under "Any day", so it goes past it.
    show([reminder('Invoice', null, null, { tag: 'Urgent' }), reminder('Mom')]);
    alt('Invoice', 'ArrowDown');
    expect(last()?.[0]).toMatchObject({ change: { schedule: { date: '2026-12-24' } }, words: 'tomorrow' });
  });
});
