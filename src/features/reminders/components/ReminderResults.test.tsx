// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettlingList } from '../../../core/ui/SettlingList';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { ReminderCard } from './ReminderCard';
import type { CalendarOnShow } from '../hooks/useCalendarOnShow';
import { ReminderResults } from './ReminderResults';
import type { RenderRow } from './listLayouts';

const NOW = new Date(2026, 11, 23, 9, 40);
const NONE = new Set<string>();

const reminder = (title: string, date: string | null = null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule: date ? ({ date, time: null, repeat: 'none' } as ReminderSchedule) : null,
  ...more
});

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

const nothing = vi.fn();
const carrying = { onLift: vi.fn(), onPutDown: vi.fn(), show: vi.fn(), say: vi.fn() };
const row = (more: Partial<Parameters<typeof ReminderCard>[0]> = {}): RenderRow =>
  function Row(item, _mode, place, above) {
    return (
      <ReminderCard
        key={item.id}
        reminder={item}
        now={NOW}
        place={place}
        above={above}
        isSubComposerOpen={false}
        isScheduleOpen={false}
        onTogglePrimary={nothing}
        onEditPrimaryTitle={nothing}
        onDeletePrimary={nothing}
        onToggleSubComposer={nothing}
        onCloseSubComposer={nothing}
        newStep={{ words: () => '', write: nothing }}
        onToggleSchedule={nothing}
        onCloseSchedule={nothing}
        onUpdateSchedule={nothing}
        onAdvanceRecurring={nothing}
        onAddSub={nothing}
        onToggleSub={nothing}
        onDeleteSub={nothing}
        {...more}
      />
    );
  };

/** What the calendar shows. Only the calendar itself reads it. */
const MONTH: CalendarOnShow = {
  view: 'month', offset: 0, chosen: null, show: vi.fn(), turnTo: vi.fn(), turn: vi.fn(), choose: vi.fn(), goTo: vi.fn(), found: null, find: vi.fn()
};
const show = (active: ReminderItem[], more: Partial<Parameters<typeof ReminderResults>[0]> = {}) =>
  act(() =>
    root.render(
      <ReminderResults
        page={{ current: box }}
        carrying={carrying}
        look="split"
        calendar={MONTH}
        addingAt={null}
        addLine={null}
        onAddOn={nothing}
        now={NOW}
        active={active}
        completed={[]}
        layout="days"
        ownOrder={{}}
        onShowCategory={vi.fn()}
        alwaysToday
        needsDay={false}
        onShowParts={nothing}
        query=""
        onAddQuery={nothing}
        openCount={active.length}
        keep={NONE}
        revealed={NONE}
        completedOpen={false}
        onToggleCompleted={nothing}
        renderRow={row()}
        {...more}
      />
    )
  );

/** Headings and titles in the order they are read, with what stands right behind each title. */
const read = (within: Element = box) =>
  [...within.querySelectorAll('h2, .row-line')].map((line) =>
    line.matches('h2')
      ? `# ${line.textContent}`
      : [line.querySelector('.row-title'), line.querySelector('.row-when')].map((part) => part?.textContent ?? '').join(' | ')
  );

const press = (part: Element | null | undefined) =>
  act(() => part?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

/** The same for each of the two lists, which are two pages in a wide window. */
const readPages = () => [...box.querySelectorAll('.rows')].map((list) => [list.className.includes('on-right'), read(list)]);

describe('the split screen, with its three groups', () => {
  it('shows today with what is late first, right behind it any day, then the rest', () => {
    show([
      reminder('Read', '2026-12-24'),
      reminder('Call mom'),
      reminder('Buy milk', '2026-12-23'),
      reminder('Send the invoice', '2026-12-22'),
      reminder('Renew my passport')
    ]);
    expect(read()).toEqual([
      '# Today',
      'Send the invoice | since yesterday',
      'Buy milk | any time',
      '# Any day',
      'Call mom | ',
      'Renew my passport | pick a day',
      '# You can forget these for now',
      'Read | tomorrow'
    ]);
    expect(box.querySelector('.row-when.is-late')?.textContent).toBe('since yesterday');
  });

  it('says so when there is nothing for today, and leaves out empty groups', () => {
    show([reminder('Read', '2026-12-24')]);
    expect(box.textContent).toContain('Nothing for today. Enjoy the quiet.');
    expect(read()).toEqual(['# Today', '# You can forget these for now', 'Read | tomorrow']);
  });

  it('folds away what is far off, says when the next one is, and opens with one press', () => {
    const many = Array.from({ length: 12 }, (_, index) => reminder(`Later ${index + 1}`, `2027-02-${10 + index}`));
    show(many);
    expect(read().at(-1)).toBe('7 more, the next one on February 15 | ');
    expect(read()).toHaveLength(8);
    press(box.querySelector('.row-dash + .row-words > .row-title'));
    expect(read()).toHaveLength(14);
    show(many, { layout: 'categories' });
    show(many);
    expect(read()).toHaveLength(8);
  });

  it('keeps one unfolded that somebody just moved or looks for', () => {
    const many = Array.from({ length: 12 }, (_, index) => reminder(`Later ${index + 1}`, `2027-02-${10 + index}`));
    show(many, { keep: new Set(['Later 12']) });
    expect(read()).toContain('Later 12 | Feb 21');
  });

  it('shows more of what comes later, because it has a whole page for it', () => {
    const many = Array.from({ length: 13 }, (_, index) => reminder(`Soon ${index + 1}`, `2026-12-${24 + (index % 7)}`));
    show([...many, ...['2027-02-01', '2027-02-02', '2027-02-03'].map((day) => reminder(day, day))]);
    expect(read().at(-1)).toBe('3 more, the next one on February 1 | ');
  });

  it('is one list without headings for a search, and each line says its day', () => {
    show([reminder('Read', '2026-12-24'), reminder('Call mom')], { layout: 'flat', alwaysToday: false, query: 'x' });
    expect(read()).toEqual(['Call mom | any day', 'Read | tomorrow']);
  });

  it('shows a group in the order somebody gave it, and a search by the clock', () => {
    const two = [reminder('Milk', '2026-12-23'), reminder('Invoice', '2026-12-22'), reminder('Read', '2026-12-24')];
    const ownOrder = { today: ['Milk', 'Invoice'] };
    show(two, { ownOrder });
    expect(read().slice(0, 3)).toEqual(['# Today', 'Milk | any time', 'Invoice | since yesterday']);
    show(two, { ownOrder, layout: 'flat', query: 'i' });
    expect(read()).toEqual(['Invoice | since yesterday', 'Milk | today', 'Read | tomorrow']);
  });

  it('has friendly words when there is nothing', () => {
    show([], { alwaysToday: true });
    expect(box.textContent).toBe('Nothing here. Enjoy the quiet.');
    const add = vi.fn();
    show([], { query: ' tea ', alwaysToday: false, openCount: 3, onAddQuery: add });
    expect(box.textContent).toBe('No reminder with “tea” yet.Add it');
    act(() => box.querySelector('button')!.click());
    expect(add).toHaveBeenCalledOnce();
  });

  it('never says that there is none when it is only done, or outside of what is shown', () => {
    const done = reminder('Morning walk', null, { completed: true });
    const onAddQuery = vi.fn();
    const onLookEverywhere = vi.fn();
    const search = (more: Partial<Parameters<typeof ReminderResults>[0]>) =>
      show([], { layout: 'flat', alwaysToday: false, query: 'morning', openCount: 5, onAddQuery, onLookEverywhere, ...more });

    search({ completed: [done], completedOpen: true });
    expect(box.querySelector('.empty')).toBeNull();
    expect(box.querySelector('.completed-drawer')?.textContent).toContain('Morning walk');

    search({ isElsewhere: true });
    expect(box.querySelector('.empty p')?.textContent).toBe('“morning” is not in this part of your list.');
    act(() => box.querySelector<HTMLElement>('.empty button')!.click());
    expect(onLookEverywhere).toHaveBeenCalledOnce();
    expect(onAddQuery).not.toHaveBeenCalled();

    search({});
    expect(box.querySelector('.empty')?.textContent).toBe('No reminder with “morning” yet.Add it');
  });

  it('stays the same two lists when nothing is found, so that the rows leave and come back softly', () => {
    const lists = () => [...box.querySelectorAll('.rem-now, .rem-rest')];
    show([reminder('Milk', '2026-12-23')]);
    const same = lists();
    expect(same).toHaveLength(2);
    show([], { layout: 'flat', alwaysToday: false, query: 'tea', openCount: 1 });
    expect(lists()).toEqual(same);
    expect(same[0].textContent).toBe('No reminder with “tea” yet.Add it');
    show([], { layout: 'flat', alwaysToday: false, query: 'tea', completed: [reminder('Tea', null, { completed: true })] });
    expect(lists()).toEqual(same);
    expect(same[0].childNodes).toHaveLength(0);
    show([reminder('Milk', '2026-12-23')]);
    expect(lists()).toEqual(same);
  });

  it('keeps what can be done with a chosen group above the calendar too', () => {
    const heading = <button type="button">Do these now</button>;
    show([reminder('Pay rent', '2026-12-23')], { look: 'agenda', heading });
    expect(box.querySelector('.rem-calendar > .grp')?.textContent).toBe('Do these now');
    show([reminder('Pay rent', '2026-12-23')], { look: 'agenda' });
    expect(box.querySelector('.rem-calendar > .grp')).toBeNull();
  });

  it('offers to see today from morning to night, once there is more than one thing to do', () => {
    const parts = () => [...box.querySelectorAll('button')].find((one) => one.textContent === 'Morning to night');
    const onShowParts = vi.fn();
    show([reminder('Milk', '2026-12-23')], { onShowParts });
    expect(parts()).toBeUndefined();
    show([reminder('Milk', '2026-12-23'), reminder('Bread', '2026-12-23')], { onShowParts });
    press(parts());
    expect(onShowParts).toHaveBeenCalledOnce();
    show([reminder('Milk', '2026-12-23'), reminder('Bread', '2026-12-23')], { onShowParts, alwaysToday: false });
    expect(parts()).toBeUndefined();
  });

  it('keeps what is done in a drawer', () => {
    const onToggleCompleted = vi.fn();
    const completed = [reminder('Walk', null, { completed: true, completedAt: NOW.getTime() - 3_600_000 })];
    show([], { completed, onToggleCompleted });
    expect(read()).toEqual([]);
    press(box.querySelector('.completed-drawer button'));
    expect(onToggleCompleted).toHaveBeenCalledOnce();
    show([], { completed, completedOpen: true });
    expect(read()).toEqual(['Walk | done today']);
  });
});

describe('the list, where what can wait folds when there is no room', () => {
  const at = (title: string, time: string | null, date = '2026-12-23') =>
    reminder(title, date, { schedule: { date, time, repeat: 'none' } as ReminderSchedule });
  const list = (active: ReminderItem[], more: Parameters<typeof show>[1] = {}) => show(active, { look: 'list', ...more });
  const some = (count: number, name: string, date: string | null = null) =>
    Array.from({ length: count }, (_, index) => reminder(`${name} ${index + 1}`, date));
  const folded = () => [...box.querySelectorAll('.rem-fold')].map((line) => [...line.children].slice(0, 3).map((part) => part.textContent));
  const button = (words: string) => [...box.querySelectorAll('button')].find((one) => one.textContent === words);
  const lookOfWindow = (height: number) => vi.stubGlobal('innerHeight', height);
  afterEach(() => void vi.unstubAllGlobals());

  const A_LOT = [
    at('Vitamins', '08:00'), at('Slides', '11:00'), at('Milk', null),
    at('Lunch', '12:30'), at('Landlord', '13:30'), at('Dentist', '15:00'),
    at('Parcel', '18:00'), at('Call grandpa', '19:30'),
    ...some(19, 'Idea'),
    ...some(29, 'Swim', '2026-12-24')
  ];

  it('shows everything open to somebody who has only a few', () => {
    lookOfWindow(300);
    list([at('Milk', null), at('Dentist', '15:00'), reminder('Present'), reminder('Rent', '2026-12-25')]);
    expect(read()).toEqual([
      '# This morning', 'Milk | any time',
      '# This afternoon', 'Dentist | 3:00 PM',
      '# Any day', 'Present | ',
      '# You can forget these for now', 'Rent | Friday'
    ]);
    expect(folded()).toEqual([]);
    expect(box.querySelector('.shore')).not.toBeNull();
  });

  it('makes one line of each part that can wait when there is a lot, and keeps some without a day in sight', () => {
    lookOfWindow(800);
    list(A_LOT);
    expect(read()).toEqual([
      '# This morning', 'Vitamins | since 8:00 AM', 'Slides | 11:00 AM', 'Milk | any time',
      '# This afternoon', '# This evening',
      '# Any day', 'Idea 1 | ', 'Idea 2 | ', 'Idea 3 | ', '16 more without a day | ',
      '# You can forget these for now'
    ]);
    expect(folded().slice(0, 2)).toEqual([
      ['This afternoon', '3', 'Lunch, 12:30 PM\u2002·\u2002Landlord, 1:30 PM\u2002·\u2002Dentist, 3:00 PM'],
      ['This evening', '2', 'Parcel, 6:00 PM\u2002·\u2002Call grandpa, 7:30 PM']
    ]);
    expect(folded()[2].slice(0, 2)).toEqual(['You can forget these for now', '29']);
    expect(folded()[2][2]).toMatch(/^Swim 1, tomorrow\u2002·\u2002/);
  });

  it('opens and closes a part with one press, and says so to a screen reader', () => {
    lookOfWindow(900);
    list(A_LOT);
    expect(button('This afternoon')?.getAttribute('aria-expanded')).toBe('false');
    press(button('This afternoon'));
    expect(button('This afternoon')?.getAttribute('aria-expanded')).toBe('true');
    expect(read()).toContain('Dentist | 3:00 PM');
    press(button('This afternoon'));
    expect(read()).not.toContain('Dentist | 3:00 PM');
    press(box.querySelector('.row-dash + .row-words > .row-title'));
    expect(read()).toContain('Idea 19 | ');
  });

  it('folds nothing where the same ones fit', () => {
    lookOfWindow(5000);
    list(A_LOT.slice(0, 20));
    expect(folded()).toEqual([]);
  });

  it('opens nothing by itself while somebody ticks one after the other', () => {
    lookOfWindow(900);
    list(A_LOT);
    const before = folded().length;
    list(A_LOT.slice(2));
    expect(folded()).toHaveLength(before);
  });

  it('decides again when the window gets larger, and never folds while the letters of a phone cover it', () => {
    lookOfWindow(900);
    const some20 = A_LOT.slice(0, 20);
    list(some20);
    const before = folded().length;
    expect(before).toBeGreaterThan(0);
    lookOfWindow(400);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(folded()).toHaveLength(before);
    lookOfWindow(2500);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(folded()).toEqual([]);
  });

  it('opens the group of one that somebody asks for, also after it was closed by hand', () => {
    lookOfWindow(900);
    list(A_LOT);
    const asked = (...ids: string[]) => ({ keep: new Set(ids), revealed: new Set(ids) });
    list(A_LOT, asked('Dentist'));
    expect(read()).toContain('Dentist | 3:00 PM');
    press(button('This afternoon'));
    expect(read()).not.toContain('Dentist | 3:00 PM');
    list(A_LOT, asked('Dentist', 'Idea 19', 'Swim 29'));
    expect(read()).toEqual(expect.arrayContaining(['Dentist | 3:00 PM', 'Idea 19 | ', 'Swim 29 | tomorrow']));
  });

  it('does not open a long group only because one was added to it', () => {
    lookOfWindow(900);
    list(A_LOT, { keep: new Set(['Swim 29']) });
    expect(button('You can forget these for now')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('names the last one of a folded group too', () => {
    lookOfWindow(900);
    list(A_LOT);
    list(A_LOT.filter(({ id }) => id !== 'Parcel'));
    expect(folded()).toContainEqual(['This evening', '1', 'Call grandpa, 7:30 PM']);
  });

  it('says when the next one is where nothing has to be done now', () => {
    list([at('Dentist', '15:00')]);
    expect(box.textContent).toContain('Nothing you have to do right now. The next one is at 3 PM.');
    list([reminder('Read', '2026-12-24')]);
    expect(box.textContent).toContain('Nothing for today. Enjoy the quiet.');
  });
});

describe('the two pages', () => {
  const lists = () => [...box.querySelectorAll('.rows')];
  const rowOf = (title: string) => box.querySelector(`[data-reminder-id="${title}"]`);
  const today = [reminder('Slides', '2026-12-23', { category: 'work' }), reminder('Milk', '2026-12-23', { category: 'errands' })];

  it('stay the same two lists whichever way they are filled, so a row can be seen to move', () => {
    show(today);
    const [left, right] = lists();
    const slides = rowOf('Slides');
    for (const layout of ['categories', 'flat', 'parts', 'days'] as const) {
      show(today, { layout });
      expect(lists()[0], layout).toBe(left);
      expect(lists()[1], layout).toBe(right);
      expect(rowOf('Slides'), layout).toBe(slides);
    }
  });

  it('also move when the same rows get a heading above them, or lose it', () => {
    const oldPlaces = vi.spyOn(SettlingList.prototype, 'getSnapshotBeforeUpdate');
    show(today, { layout: 'flat' });
    show(today, { layout: 'flat', heading: <h2>Match my energy</h2> });
    expect(oldPlaces.mock.results[0].value).not.toBeNull();
    oldPlaces.mockRestore();
  });

  it('are both there before the first one comes later, and after the last one has gone', () => {
    show(today);
    const [, right] = lists();
    expect(right.childNodes).toHaveLength(0);
    show([...today, reminder('Read', '2026-12-24')]);
    expect(right.contains(rowOf('Read'))).toBe(true);
    show(today);
    expect(right.isConnected).toBe(true);
    expect(right.childNodes).toHaveLength(0);
  });
});

describe('today from morning to night', () => {
  const at = (title: string, time: string | null, date = '2026-12-23', more: Partial<ReminderItem> = {}) =>
    reminder(title, date, { schedule: { date, time, repeat: 'none' } as ReminderSchedule, ...more });
  const parts = (active: ReminderItem[], more = {}) => show(active, { layout: 'parts', alwaysToday: false, ...more });

  it('shows what can be done now first, and the rest of the day on the second page', () => {
    parts([
      at('Dentist', '15:00'),
      at('Milk', null),
      at('Film', '20:30'),
      at('Plants', '08:00'),
      at('Invoice', '17:00', '2026-12-22'),
      at('Gym', '11:00')
    ]);
    expect(readPages()).toEqual([
      [
        false,
        [
          '# This morning',
          'Plants | since 8:00 AM',
          'Gym | 11:00 AM',
          '# Do these anytime today',
          'Invoice | since yesterday, 5:00 PM',
          'Milk | '
        ]
      ],
      [true, ['# This afternoon', 'Dentist | 3:00 PM', '# This evening', 'Film | 8:30 PM']]
    ]);
  });

  it('hides nothing that is marked Today but planned for another day', () => {
    parts([reminder('Chargers', '2026-12-25', { tag: 'Today' })]);
    expect(read()).toEqual(['# Do these anytime today', 'Chargers | Friday']);
  });

  it('says when the next one is, or that the day is free', () => {
    parts([at('Dentist', '15:00')]);
    expect(box.textContent).toMatch(/^Nothing you have to do right now\. The next one is at 3 PM\./);
    parts([], { openCount: 4 });
    expect(box.textContent).toBe('Nothing for today. Enjoy the quiet.');
  });
});

describe('the list by category', () => {
  it('has one group for each category that is used, over two pages of about the same length', () => {
    const onShowCategory = vi.fn();
    show(
      [
        reminder('Rent', '2026-12-31', { category: 'finance' }),
        reminder('Bill', null, { category: 'finance' }),
        reminder('Slides', '2026-12-23', { category: 'work' }),
        reminder('Mom')
      ],
      { layout: 'categories', onShowCategory }
    );
    expect(readPages()).toEqual([
      [false, ['# Work', 'Slides | today', '# Finance', 'Bill | any day', 'Rent | Dec 31']],
      [true, ['# No category', 'Mom | any day']]
    ]);
    press(box.querySelector('h2 > button'));
    expect(onShowCategory).toHaveBeenCalledWith('work');
  });

  it('gives each category the order somebody gave it, and not the one of the day', () => {
    const rows = [
      reminder('Rent', '2026-12-23', { category: 'finance' }),
      reminder('Bill', '2026-12-22', { category: 'finance' }),
      reminder('Mom', '2026-12-23')
    ];
    show(rows, { layout: 'categories', ownOrder: { today: ['Mom', 'Rent', 'Bill'] } });
    expect(read()).toEqual(['# Finance', 'Bill | since yesterday', 'Rent | today', '# No category', 'Mom | today']);
    show(rows, { layout: 'categories', ownOrder: { 'category:finance': ['Rent', 'Bill'] } });
    expect(read()).toEqual(['# Finance', 'Rent | today', 'Bill | since yesterday', '# No category', 'Mom | today']);
  });
});

describe('one row', () => {
  it('keeps its title in place while it is changed, and gives back the new words', () => {
    const onEditPrimaryTitle = vi.fn();
    show([reminder('Buy milk')], { renderRow: row({ onEditPrimaryTitle }) });
    press(box.querySelector('.row-title'));
    const field = box.querySelector<HTMLElement>('[aria-label="Edit reminder title"]')!;
    expect(field.textContent).toBe('Buy milk');
    field.textContent = '  Buy oat\n milk ';
    act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect(onEditPrimaryTitle).toHaveBeenCalledExactlyOnceWith('Buy milk', 'Buy oat milk');
    expect(document.activeElement).toBe(box.querySelector('.row-title'));
  });

  it('changes nothing with Escape, without words, or when they are the same', () => {
    const onEditPrimaryTitle = vi.fn();
    show([reminder('Buy milk')], { renderRow: row({ onEditPrimaryTitle }) });
    for (const [words, key] of [['Something else', 'Escape'], ['   ', 'Enter'], ['Buy milk', 'Enter']]) {
      press(box.querySelector('.row-title'));
      const field = box.querySelector<HTMLElement>('[role="textbox"]')!;
      field.textContent = words;
      act(() => field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
      expect(box.querySelector('.row-title')?.textContent).toBe('Buy milk');
    }
    expect(onEditPrimaryTitle).not.toHaveBeenCalled();
  });

  it('has a space between its words and what stands behind them, for copying and for a screen reader', () => {
    show([reminder('Invoice', '2026-12-22')]);
    expect(box.querySelector('.row-words')?.textContent).toMatch(/^Invoice since yesterday/);
    const completed = [reminder('Walk', null, { completed: true, completedAt: NOW.getTime() - 3_600_000 })];
    show([], { completed, completedOpen: true });
    expect(box.querySelector('.completed-drawer .row-words')?.textContent).toMatch(/^Walk done today/);
  });

  it('says how often it was moved, and how far its steps are', () => {
    const steps = [true, false].map((completed, index) => ({ id: `s${index}`, title: `Step ${index}`, completed }));
    show([reminder('Slides', '2026-12-23', { postponeCount: 2, subReminders: steps })]);
    expect(box.querySelector('.row-when')?.getAttribute('title')).toBe('Today. Moved 2 times so far. Press to change');
    expect(box.querySelector('.row-info')?.textContent).toContain('1 of 2 done');
  });

  it('says the time of a late one by itself, and how often it was moved only once it is pressed', () => {
    const late = reminder('Invoice', null, {
      schedule: { date: '2026-12-22', time: '17:00', repeat: 'none' },
      postponeCount: 2
    });
    const info = () => [...box.querySelectorAll('.row-info > :is(.row-when, .tag)')].map((part) => part.textContent);
    // A screen reader says all three: the words, that they open something, and what else there is to know.
    const heard = () => {
      const when = box.querySelector('button.row-when')!;
      return [when.textContent, when.getAttribute('aria-expanded'), when.getAttribute('title')];
    };
    const more = 'Moved 2 times so far. Press to change';
    show([late]);
    expect(info()).toEqual(['since yesterday, 5:00 PM']);
    expect(heard()).toEqual(['since yesterday, 5:00 PM', 'false', more]);
    show([late], { renderRow: row({ isScheduleOpen: true }) });
    expect(info()).toEqual(['since yesterday, 5:00 PM', 'moved 2 times so far']);
    expect(heard()).toEqual(['since yesterday, 5:00 PM', 'true', more]);
  });

  it('says since when a late one has waited in every way the list can be put together', () => {
    const at = (title: string, date: string, time: string | null) =>
      reminder(title, null, { schedule: { date, time, repeat: 'none' } });
    const late = [at('Rent', '2026-12-01', '08:00'), at('Bill', '2026-12-20', null), at('Plants', '2026-12-23', '08:00')];
    for (const layout of ['days', 'parts', 'categories', 'flat'] as const) {
      show(late, { layout });
      expect(read().filter((line) => !line.startsWith('#')).sort(), layout).toEqual([
        'Bill | since Dec 20',
        'Plants | since 8:00 AM',
        'Rent | since Dec 1, 8:00 AM'
      ]);
    }
  });
});
