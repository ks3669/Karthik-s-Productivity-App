// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WEEKS_KEY } from '../../../core/storage/keys';
import { askForDay } from '../../../core/bridge/playgroundBridge';
import { forgetPlanned, rememberPlanned } from '../../../core/bridge/plannedDay';
import { LeafPlaces } from '../../../core/ui/LeafPlaces';
import { leaveLeaves, openLeaves } from '../../../core/ui/leaves';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { useCalendarOnShow } from '../hooks/useCalendarOnShow';
import { CalendarHeader } from './CalendarHeader';
import { WeekAgendaView } from './WeekAgendaView';

/** Wednesday December 23, 2026, 9:40. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (title: string, date: string | null = null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule: date ? { date, time: null, repeat: 'none' } : null,
  ...more
});
const at = (title: string, date: string | null, time: string, more: Partial<ReminderSchedule> = {}) =>
  reminder(title, null, { schedule: { date, time, repeat: 'none', ...more } });
const daily = (title: string, time: string) => at(title, '2026-12-01', time, { repeat: 'daily' });

let root: Root;
let box: HTMLElement;
let isPhone: boolean;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // The names of days and months follow the language of the browser. Here it is always the same one.
  const real = Date.prototype.toLocaleDateString;
  vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (this: Date, language, options) {
    return real.call(this, language ?? 'en-US', options);
  });
  isPhone = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: isPhone && query.includes('max-width: 700px'), addEventListener() {}, removeEventListener() {} }));
  window.localStorage.clear();
  forgetPlanned();
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(leaveLeaves);
  act(() => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Props = Partial<Parameters<typeof WeekAgendaView>[0]>;

/** As on the page: it keeps what the calendar shows, has the ways to other days in its top line, and draws the rows. */
function Page({ reminders, ...more }: Props) {
  const calendar = useCalendarOnShow(NOW);
  return (
    <>
      <CalendarHeader calendar={calendar} now={NOW} isAdding={false} onAdd={() => {}}>{null}</CalendarHeader>
      <WeekAgendaView
        reminders={reminders ?? []}
        now={NOW}
        calendar={calendar}
        renderReminderCard={(item, place: ListedReminder, above) => (
          <div key={item.id} className="row" data-late={place.late} data-above={above}>
            {item.title}
          </div>
        )}
        {...more}
      />
      <LeafPlaces page="Calendar" />
    </>
  );
}
const show = (reminders: ReminderItem[], more: Props = {}) => act(() => root.render(<Page reminders={reminders} {...more} />));
/** The same as a week, as somebody has chosen it on this device. */
const showWeek = (reminders: ReminderItem[], more?: Props) => {
  window.localStorage.setItem(WEEKS_KEY, '1');
  show(reminders, more);
};

const all = (selector: string, within: ParentNode = box) => [...within.querySelectorAll<HTMLElement>(selector)];
const button = (name: string | RegExp) =>
  all('button').find((one) => {
    const its = one.getAttribute('aria-label') ?? one.textContent ?? '';
    return typeof name === 'string' ? its === name : name.test(its);
  });
const press = (part: Element | null | undefined, detail = 0) => {
  expect(part).toBeTruthy();
  act(() => void part!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail })));
};
/** The names of all days, as a screen reader hears them. */
const days = () => all('.cal-num').map((one) => one.getAttribute('aria-label'));
/** What can be read on a day of the calendar, line by line. */
const on = (iso: string) => all(`[data-day="${iso}"] li`).map((line) => line.textContent?.trim().replace(/\s+/g, ' '));
const heading = () => box.querySelector('.page-title')?.textContent;
/** The card of one day: its name for a screen reader, and its rows. */
const card = () => {
  const part = box.querySelector('.cal-card')!;
  return [part.getAttribute('aria-label'), ...all('.row, .rem-quiet', part).map((row) => row.textContent)];
};
/** Its headings and the line below the first one. */
const headings = () => all('.cal-card :is(h2, h3, p:not(.rem-quiet))').map((one) => one.textContent);
/** Somebody has pressed a day, so it can be closed. */
const isChosen = () => button('Close day reminders') !== undefined;
const TODAY = 'Reminders for Wednesday, December 23';

describe('the calendar as a week', () => {
  it('opens with the week of today and names each day, with how much is on it', () => {
    showWeek([reminder('Buy milk', '2026-12-23'), at('Call the dentist', '2026-12-23', '15:00'), reminder('Read', '2026-12-24')]);
    expect(box.querySelector('.cal-shell')?.getAttribute('aria-label')).toBe('Current Week Calendar');
    expect(heading()).toMatch(/ 2026$/);
    expect(days()).toEqual([
      'Sun Dec 20, 0 tasks',
      'Mon Dec 21, 0 tasks',
      'Tue Dec 22, 0 tasks',
      'Today Wed · Dec 23, 2 tasks',
      'Tomorrow Thu · Dec 24, 1 task',
      'Fri Dec 25, 0 tasks',
      'Sat Dec 26, 0 tasks'
    ]);
    expect(all('.is-today').map((day) => day.dataset.day)).toEqual(['2026-12-23']);
    expect(on('2026-12-23')).toEqual(['3 PM Call the dentist', 'Buy milk']);
  });

  it('goes to other weeks and back again, and "Today" is only there to be pressed when it leads somewhere', () => {
    showWeek([daily('Water the plants', '08:00')]);
    expect(button('Today')).toBeUndefined();
    press(button('Next week'));
    press(button('Next week'));
    expect(days()[0]).toBe('Sun Jan 3, 1 task');
    expect(heading()).toMatch(/ 2027$/);
    press(button('Today'));
    expect(button('Today')).toBeUndefined();
    expect(days()[3]).toBe('Today Wed · Dec 23, 1 task');
    press(button('Previous week'));
    expect(days()[0]).toBe('Sun Dec 13, 1 task');
  });

  it('says that nothing is planned on a day, but not on one that is over', () => {
    showWeek([reminder('Buy milk', '2026-12-23')]);
    const free = all('.cal-free').map((word) => [word.closest<HTMLElement>('[data-day]')!.dataset.day, word.textContent]);
    expect(free).toEqual([['2026-12-24', 'Free'], ['2026-12-25', 'Free'], ['2026-12-26', 'Free']]);
  });

  it('shows all of a normal day, and of a very full one how many more there are', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => reminder(`Page ${i + 1}`, '2026-12-24'));
    showWeek(many(12));
    expect(on('2026-12-24')).toHaveLength(12);
    showWeek(many(14));
    expect(on('2026-12-24').slice(-2)).toEqual(['Page 11', '3 more']);
    press(button('3 more'));
    expect(card()).toHaveLength(1 + 14);
  });

  it('marks what is late once, with its time or with a word, and what repeats with its sign', () => {
    showWeek([
      at('Send the invoice', '2026-12-22', '17:00', {}),
      reminder('Return the books', '2026-12-21'),
      daily('Water the plants', '08:00'),
      at('Call the dentist', '2026-12-23', '15:00')
    ]);
    const late = all('.is-late').map((part) => [part.closest<HTMLElement>('[data-day]')!.dataset.day, part.textContent]);
    expect(late).toEqual([['2026-12-21', 'late'], ['2026-12-22', '5 PM'], ['2026-12-23', '8 AM']]);
    expect(all('[aria-label="repeats"]')).toHaveLength(7);
  });

  it('can be asked where a reminder is, on each of its days', () => {
    showWeek([daily('Water the plants', '08:00'), reminder('Call mom')]);
    const words = all('[data-reminder-id]').map((one) => [one.dataset.reminderId, one.textContent?.trim().replace(/\s+/g, ' ')]);
    expect(words).toEqual([['Call mom', 'Call mom'], ...Array(7).fill(['Water the plants', '8 AM Water the plants'])]);
  });

  it('says in a hint what cannot be seen, and nothing where all of it can', () => {
    showWeek([
      reminder('Return the books', '2026-12-21', { postponeCount: 3 }),
      reminder('Buy milk', '2026-12-24'),
      reminder('Prepare everything for the long journey with the night train', '2026-12-25')
    ]);
    const hints = all('.cal-ev').map((entry) => entry.dataset.tooltip);
    expect(hints).toEqual([
      'Since Dec 21. Moved 3 times so far',
      undefined,
      'Prepare everything for the long journey with the night train'
    ]);
    expect(all('.cal-num').map((number) => number.dataset.tooltip).slice(0, 3)).toEqual([undefined, '1 task', undefined]);
  });
});

describe('the calendar as a month', () => {
  it('shows the whole month, paler days around it, and moves by itself', () => {
    show([reminder('Pay rent', '2027-01-01')]);
    expect(box.querySelector('.cal-shell')?.getAttribute('aria-label')).toBe('Month Calendar');
    expect(heading()).toBe('December 2026');
    expect(all('.cal-dow').map((name) => name.textContent)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(days()).toHaveLength(35);
    expect(days().at(-2)).toBe('Friday, January 1, 1 task');
    expect(all('.is-outside').map((day) => day.dataset.day)).toEqual(['2026-11-29', '2026-11-30', '2027-01-01', '2027-01-02']);
    // A day without anything only shows its number.
    expect(box.querySelector('[data-day="2026-12-24"]')?.textContent).toBe('24');

    press(button('Next month'));
    expect(heading()).toBe('January 2027');
    press(button('Previous month'));
    press(button('Previous month'));
    expect(heading()).toBe('November 2026');
    press(button('Today'));
    expect(heading()).toBe('December 2026');
    // Each of the two stays where it was left.
    press(button('Week'));
    press(button('Next week'));
    press(button('Month'));
    expect(heading()).toBe('December 2026');
    press(button('Week'));
    expect(days()[0]).toBe('Sun Dec 27, 0 tasks');
  });

  it('has room for four on a day, what comes daily last, and says the whole title in the hint', () => {
    const some = [
      daily('Water the plants', '08:00'),
      at('Train', '2026-12-24', '10:00'),
      reminder('Read', '2026-12-24'),
      reminder('Call the plumber', '2026-12-24')
    ];
    show(some);
    expect(on('2026-12-24')).toEqual(['10 AM Train', 'Read', 'Call the plumber', '8 AM Water the plants']);
    show([...some, reminder('Pack', '2026-12-24')]);
    expect(on('2026-12-24')).toEqual(['10 AM Train', 'Read', 'Call the plumber', '2 more']);
    expect(on('2026-12-25')).toEqual(['8 AM Water the plants']);
    expect(all('[data-day="2026-12-24"] .cal-ev').map((entry) => entry.dataset.tooltip)).toEqual(['Train · 10:00 AM', 'Read', 'Call the plumber']);
  });

  it('says which of the two is on show', () => {
    show([]);
    const pressed = () => all('[aria-label="Calendar range"] > button').map((one) => [one.textContent, one.ariaPressed]);
    expect(pressed()).toEqual([['Week', 'false'], ['Month', 'true']]);
    press(button('Week'));
    expect(pressed()).toEqual([['Week', 'true'], ['Month', 'false']]);
  });

  it('is what somebody sees first, and a week for whoever has chosen that on this device', () => {
    show([]);
    press(button('Week'));
    act(() => root.unmount());
    root = createRoot(box);
    show([]);
    expect(box.querySelector('.cal-week')).not.toBeNull();
    press(button('Month'));
    act(() => root.unmount());
    root = createRoot(box);
    show([]);
    expect(box.querySelector('.cal-month')).not.toBeNull();
  });
});

describe('the card of one day', () => {
  const some = [
    reminder('Buy milk', '2026-12-23'),
    daily('Water the plants', '08:00'),
    reminder('Read', '2026-12-24'),
    reminder('Pay rent', '2027-01-01')
  ];

  it('is today, until somebody presses another day, and then it can be closed again', () => {
    show(some);
    expect([card(), isChosen()]).toEqual([[TODAY, 'Water the plants', 'Buy milk'], false]);
    expect(headings()).toEqual(['Today', 'Wednesday, 2 tasks', 'Morning', 'Any time']);
    // The row knows where it stands, so it can say that it is late.
    expect(all('.cal-card .row').map((row) => row.dataset.late)).toEqual(['true', 'false']);
    expect(all('.cal-num[aria-pressed="true"]')).toHaveLength(0);

    press(button(/^Thursday, December 24,/));
    expect([card(), isChosen()]).toEqual([['Reminders for Thursday, December 24', 'Water the plants', 'Read'], true]);
    expect(headings().slice(0, 2)).toEqual(['Tomorrow', 'Thursday, 2 tasks']);
    expect(all('.cal-num[aria-pressed="true"]')).toHaveLength(1);
    press(button(/^Thursday, December 24,/));
    expect([card()[0], isChosen()]).toEqual([TODAY, false]);
    expect(all('.cal-num[aria-pressed="true"]')).toHaveLength(0);
  });

  it('has what is left from before with today, where it is waiting, so it says the same number as Home', () => {
    show([...some, reminder('Return the books', '2026-12-21'), reminder('Old', '2026-12-20', { completed: true })].filter((one) => !one.completed));
    expect(card()).toEqual([TODAY, 'Return the books', 'Water the plants', 'Buy milk']);
    expect(headings()).toEqual(['Today', 'Wednesday, 3 tasks', 'From before', 'Morning', 'Any time']);
    // Only below that heading does the row have to say since when.
    expect(all('.cal-card .row').map((row) => row.dataset.above)).toEqual([undefined, 'thisDay', 'thisDay']);
    // On the day that it was for it stands as well, and there it is one of the day's own.
    press(button(/^Monday, December 21,/));
    expect(card()).toContain('Return the books');
    expect(headings()).not.toContain('From before');
  });

  it('can be asked for anywhere on a day, and says so when nothing is there', () => {
    show([reminder('Buy milk', '2026-12-23')]);
    press(box.querySelector('[data-day="2026-12-25"]'));
    expect(card()).toEqual(['Reminders for Friday, December 25', 'Nothing planned yet.']);
    expect(headings()).toEqual(['December 25', 'Friday']);
    press(button('Close day reminders'));
    expect(card()[0]).toBe(TODAY);
    press(box.querySelector('[data-day="2026-12-22"]'));
    expect(card()[1]).toBe('Nothing was planned here.');
  });

  it('stays as it is when one reminder is pressed, because that one opens on its own', () => {
    show(some);
    const entry = (words: string) => all('[data-day="2026-12-24"] .cal-ev').find((one) => one.textContent?.includes(words));
    press(entry('Read'));
    expect(openLeaves().map(({ key }) => key)).toEqual(['reminder:Read']);
    expect(card()[0]).toBe(TODAY);
    // A second press of a double click opens it only once.
    press(entry('Read'), 2);
    expect(openLeaves()).toHaveLength(1);
  });

  it('closes for good when another month, or the other view, no longer shows its day', () => {
    show(some);
    press(button(/^Thursday, December 24,/));
    press(button('Next month'));
    expect(isChosen()).toBe(false);
    press(button('Previous month'));
    expect(isChosen()).toBe(false);
    press(button(/^Thursday, December 24,/));
    press(button('Week'));
    expect(isChosen()).toBe(false);
    press(button('Month'));
    // January 1 is in the last week of December as well, so it stays open there.
    press(button(/^Friday, January 1,/));
    press(button('Next month'));
    expect(card()[0]).toMatch(/January 1/);
  });

  it('shows at once when a reminder was given another day, or is gone', () => {
    show(some);
    show([reminder('Buy milk', '2026-12-25'), ...some.slice(1)]);
    expect(card()).toEqual([TODAY, 'Water the plants']);
    expect(on('2026-12-23')).toEqual(['8 AM Water the plants']);
    expect(on('2026-12-25')).toEqual(['Buy milk', '8 AM Water the plants']);
  });

  it('begins a new one for its day, where that is still possible', () => {
    const onAddOn = vi.fn();
    show(some, { onAddOn });
    press(button('Friday, December 25, 1 task'));
    press(button('Add something'));
    expect(onAddOn.mock.calls).toEqual([['2026-12-25', 'page']]);
    press(button('Tuesday, December 22, 1 task'));
    expect(card()[0]).toBe('Reminders for Tuesday, December 22');
    expect(button('Add something')).toBeUndefined();
  });

  it('has no button for a new one where the page cannot begin one', () => {
    show(some);
    press(button('Friday, December 25, 1 task'));
    expect(button('Add something')).toBeUndefined();
  });
});

describe('what has no day', () => {
  it('waits on top, says when it matters, and opens like a day', () => {
    const onAddOn = vi.fn();
    show([reminder('Renew my passport', null, { tag: 'Urgent' }), at('Call Ana', null, '15:30'), reminder('Read', '2026-12-24')], {
      onAddOn
    });
    const waiting = box.querySelector('[aria-label="Unscheduled reminders"]')!;
    expect(all('li', waiting).map((line) => line.textContent?.trim().replace(/\s+/g, ' '))).toEqual([
      'Renew my passport Urgent',
      '3:30 PM Call Ana'
    ]);
    press(button(/^Any day/));
    expect(card()).toEqual(['Reminders for any day', 'Renew my passport', 'Call Ana']);
    expect(headings()).toEqual(['Any day', '2 tasks without a day']);
    press(button('Add something'));
    expect(onAddOn).toHaveBeenCalledWith(null, 'page');
    press(all('.cal-ev', waiting)[1]);
    expect(openLeaves().map(({ key }) => key)).toEqual(['reminder:Call Ana']);
    // It is not a day, so it stays open when the month turns.
    press(button('Next month'));
    expect(card()[0]).toBe('Reminders for any day');
  });

  it('keeps its room when nothing waits, because something can be put there', () => {
    show([reminder('Read', '2026-12-24')]);
    const waiting = box.querySelector('[aria-label="Unscheduled reminders"]')!;
    expect([all('li', waiting), waiting.className]).toEqual([[], 'cal-any is-empty']);
  });

  it('is never cut without a word, and a month has less room for it than a week', () => {
    const ideas = Array.from({ length: 20 }, (_, i) => reminder(`Idea ${i + 1}`));
    show(ideas);
    expect(all('.cal-any li')).toHaveLength(6);
    press(button('Week'));
    expect(all('.cal-any li')).toHaveLength(16);
    press(button('5 more'));
    expect(card()).toHaveLength(1 + 20);
  });
});

describe('what was done', () => {
  const at9 = (day: string) => new Date(`${day}T09:00:00`).getTime();
  const finished = [
    reminder('Homework 2', '2026-12-02', { completed: true, completedAt: at9('2026-12-03') }),
    reminder('Laundry', null, { completed: true, completedAt: at9('2026-12-05') }),
    reminder('Stretch', '2026-12-23', { completed: true, completedAt: at9('2026-12-23') })
  ];
  const quiet = () => all('.cal-ev.is-done').map((entry) => [entry.closest<HTMLElement>('.cal-day')!.dataset.day, entry.textContent?.trim()]);

  it('stays on its day to look back, below what is open, and is not counted as a task', () => {
    show([reminder('Buy milk', '2026-12-23')], { finished });
    expect(quiet()).toEqual([['2026-12-02', 'Homework 2'], ['2026-12-05', 'Laundry'], ['2026-12-23', 'Stretch']]);
    expect(on('2026-12-23')).toEqual(['Buy milk', 'Stretch']);
    expect(button('Wednesday, December 23, 1 task, 1 done')).toBeDefined();
    expect(headings()).toEqual(['Today', 'Wednesday, 1 task', 'Any time', 'Done']);
    press(button('Wednesday, December 2, 0 tasks, 1 done'));
    expect(headings()).toEqual(['December 2', 'Wednesday, 1 done', 'Done']);
    expect(card()).toEqual(['Reminders for Wednesday, December 2', 'Homework 2']);
  });

  it('says when it was done, and opens like any other', () => {
    show([], { finished });
    const [homework] = all('.cal-ev.is-done');
    expect(homework.dataset.tooltip).toMatch(/^Homework 2 · done Dec 3/);
    press(homework);
    expect(openLeaves().map(({ key }) => key)).toEqual(['reminder:Homework 2']);
  });

  it('gives its room to what is open', () => {
    show(['a', 'b', 'c', 'd'].map((id) => reminder(id, '2026-12-23')), { finished });
    expect(on('2026-12-23')).toEqual(['a', 'b', 'c', '2 more']);
  });
});

describe('with the keyboard', () => {
  it('goes from day to day, and not through every reminder of a month', () => {
    show([daily('Water the plants', '08:00'), reminder('Renew my passport'), ...Array.from({ length: 4 }, (_, i) => reminder(`Page ${i}`, '2026-12-24'))]);
    const stops = all('button').filter((one) => one.tabIndex >= 0 && !(one as HTMLButtonElement).disabled);
    expect(stops.map((one) => one.getAttribute('aria-label') ?? one.textContent).slice(0, 7)).toEqual([
      'Week',
      'Month',
      'Previous month',
      'Next month',
      'Add a reminder',
      'Any day, 1 without a date',
      'Sunday, November 29, 0 tasks'
    ]);
    expect(stops).toHaveLength(6 + 35);
  });

  it('is back at its day when what was open is closed', () => {
    show([reminder('Read', '2026-12-24'), reminder('Renew my passport')]);
    for (const day of [/^Thursday, December 24,/, /^Any day/]) {
      press(button(day));
      act(() => button('Close day reminders')!.focus());
      press(button('Close day reminders'));
      expect(isChosen()).toBe(false);
      expect(document.activeElement).toBe(button(day));
    }
  });
});

describe('on a phone', () => {
  const some = [
    at('Dentist', '2026-12-23', '14:00'),
    reminder('Buy milk', '2026-12-23'),
    at('Print worksheets', '2026-12-24', '09:00'),
    reminder('Return the books', '2026-12-21'),
    reminder('Renew my passport')
  ];
  const lines = () => all('.cal-below .cal-line').map((line) => [...line.children].slice(1).map((one) => one.textContent).join(', '));
  /** The page of one day that lies on the month. */
  const page = () => {
    const part = box.querySelector('.leaf-place.is-top .cal-page');
    return part && [part.getAttribute('aria-label'), ...all('.row, .rem-quiet', part).map((row) => row.textContent)];
  };
  beforeEach(() => {
    isPhone = true;
  });

  it('has today in short lines below the month, and one line for all without a day', () => {
    show(some);
    expect(box.querySelector('.cal-card')).toBeNull();
    expect(all('.cal-dow').map((name) => name.textContent).join('')).toBe('SMTWTFS');
    expect(button(/^Today/)?.textContent).toBe('Today 3 tasks');
    expect(lines()).toEqual(['Return the books, since Dec 21', 'Dentist, 2:00 PM', 'Buy milk, any time']);
    press(all('.cal-line')[1]);
    expect(openLeaves().map(({ key }) => key)).toEqual(['reminder:Dentist']);
    act(leaveLeaves);
    press(button('1 for any day'));
    expect(page()).toEqual(['Reminders for any day', 'Renew my passport']);
  });

  it('opens a day on a page of its own, with the way back to the month and a button to add something there', () => {
    const onAddOn = vi.fn();
    show(some, { onAddOn });
    press(box.querySelector('[data-day="2026-12-24"]'));
    expect(page()).toEqual(['Reminders for Thursday, December 24', 'Print worksheets']);
    const top = box.querySelector('.leaf-place.is-top')!;
    expect(top.querySelector('.cal-page-head')?.textContent).toBe('24 ThursdayTomorrow, 1 task');
    expect(top.querySelector('.leaf-back')?.getAttribute('aria-label')).toBe('Back to December');
    press(top.querySelector('[aria-label="Add something"]'));
    expect(onAddOn).toHaveBeenCalledExactlyOnceWith('2026-12-24', 'day:2026-12-24');
    // The line to add one stands on the page of the day then, and nowhere else.
    show(some, { onAddOn, addingAt: 'day:2026-12-24', addLine: <p className="line">Line</p> });
    expect(all('.line').map((line) => line.closest('.cal-page') !== null)).toEqual([true]);
    press(top.querySelector('.leaf-back'));
    expect(openLeaves()).toEqual([]);
  });

  it('has at most three dots on a day, open ones first, and no number', () => {
    show(['a', 'b', 'c', 'd', 'e'].map((id) => reminder(id, '2026-12-24')));
    expect(all('[data-day="2026-12-24"] .dot')).toHaveLength(3);
    expect(box.querySelector('.cal-more')).toBeNull();
    expect(button('Thursday, December 24, 5 tasks')).toBeDefined();
  });

  it('has nothing to add on a day that is over', () => {
    show(some, { onAddOn: vi.fn() });
    press(box.querySelector('[data-day="2026-12-21"]'));
    expect(page()).toEqual(['Reminders for Monday, December 21', 'Return the books']);
    expect(box.querySelector('.leaf-place.is-top [aria-label="Add something"]')).toBeNull();
  });

  it('turns to the next month with a push of the finger, but not when the page is scrolled', () => {
    show(some);
    const days = box.querySelector('.cal-in')!;
    const push = (from: [number, number], to: [number, number]) =>
      act(() => {
        for (const [type, [clientX, clientY]] of [['touchstart', from], ['touchend', to]] as const) {
          const finger = [{ clientX, clientY }];
          days.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), type === 'touchstart' ? { touches: finger } : { changedTouches: finger }));
        }
      });
    push([300, 300], [200, 310]);
    expect(heading()).toBe('January 2027');
    push([100, 300], [260, 290]);
    expect(heading()).toBe('December 2026');
    push([300, 300], [230, 420]);
    push([300, 300], [280, 300]);
    // From the very edge a push belongs to the phone, which goes back with it.
    push([8, 300], [200, 300]);
    expect(heading()).toBe('December 2026');
  });
});

describe('what comes from another page', () => {
  it('opens the day somebody wants to plan, with the line to add something', () => {
    const onAddOn = vi.fn();
    askForDay('2027-01-04');
    show([], { onAddOn });
    expect([heading(), card()[0]]).toEqual(['January 2027', 'Reminders for Monday, January 4, 2027']);
    expect(onAddOn).toHaveBeenCalledExactlyOnceWith('2027-01-04', 'page');
  });

  it('does the same on a phone, on the page of that day', () => {
    isPhone = true;
    const onAddOn = vi.fn();
    askForDay('2026-12-24');
    show([], { onAddOn });
    expect(openLeaves().map(({ key }) => key)).toEqual(['day:2026-12-24']);
    expect(onAddOn).toHaveBeenCalledExactlyOnceWith('2026-12-24', 'day:2026-12-24');
  });

  it('turns to what got its day in a note a moment ago, and lights it', () => {
    rememberPlanned('Email the group', '2027-01-06');
    show([reminder('Email the group', '2027-01-06'), reminder('Rest', '2027-01-06')]);
    expect(heading()).toBe('January 2027');
    expect(all('.cal-lit').map((line) => line.textContent?.trim())).toEqual(['Email the group']);
    // The next look is a usual one.
    act(() => root.unmount());
    root = createRoot(box);
    show([]);
    expect(heading()).toBe('December 2026');
  });
});

describe('one that somebody looks for', () => {
  const found = { id: 'Call mom', day: '2026-12-29' };
  const some = [reminder('Call mom', '2026-12-29'), reminder('Rest', '2026-12-29'), reminder('Pack', '2026-12-28')];
  const lit = () => all('.cal-lit').map((line) => line.textContent?.trim());
  const calendar = (more: object) => ({
    view: 'month', offset: 0, chosen: found.day, show() {}, turnTo() {}, turn() {}, choose() {}, goTo() {}, find() {}, found, ...more
  } as Props['calendar']);

  it('has a light on its day, and among the others of a full day it is always there', () => {
    const full = ['A', 'B', 'C', 'D', 'E'].map((title) => at(title, '2026-12-29', '08:00'));
    show([...full, reminder('Call mom', '2026-12-29')], { calendar: calendar({}) });
    expect(lit()).toEqual(['Call mom']);
    // Without it nothing new gets a light.
    show([...full, reminder('Call mom', '2026-12-29')], { calendar: calendar({ found: null }) });
    expect(all('[data-day="2026-12-29"] .cal-title').map((title) => title.textContent)).toContain('Call mom');
  });

  it('has it on a phone in the lines below the month, and comes into sight there', () => {
    isPhone = true;
    const sight = vi.fn();
    Element.prototype.scrollIntoView = sight;
    show(some, { calendar: calendar({}) });
    expect(all('.cal-line.cal-lit [data-leaf-words]').map((words) => words.textContent)).toEqual(['Call mom']);
    expect(sight.mock.contexts).toEqual([box.querySelector('.cal-line.cal-lit')]);
  });
});

describe('a search', () => {
  it('has all that was found in one list, wherever it is, and says when there is nothing', () => {
    show([reminder('Call mom', '2026-12-23'), reminder('Call the bank', '2027-03-02'), reminder('Call Ana')], { query: 'call' });
    expect(box.querySelector('.cal-found h2')?.textContent).toBe('3 tasks found');
    expect(all('.cal-found .cal-line-when').map((when) => when.textContent)).toEqual(['any time', 'Any day', 'Mar 2']);
    show([], { query: 'call', nothingFound: <button type="button">Add it</button> });
    expect(box.querySelector('.cal-found')?.textContent).toBe('Nothing foundAdd it');
  });
});
