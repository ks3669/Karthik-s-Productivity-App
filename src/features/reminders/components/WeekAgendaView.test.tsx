// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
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
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // The names of days and months follow the language of the browser. Here it is always the same one.
  const real = Date.prototype.toLocaleDateString;
  vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (this: Date, language, options) {
    return real.call(this, language ?? 'en-US', options);
  });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.restoreAllMocks();
});

type Props = Partial<Parameters<typeof WeekAgendaView>[0]>;

/** As on the page: the page keeps the week, and draws the rows. */
function Page({ reminders, onChangeWeekOffset, ...more }: Props) {
  const [weekOffset, setWeekOffset] = useState(0);
  return (
    <WeekAgendaView
      reminders={reminders ?? []}
      now={NOW}
      weekOffset={weekOffset}
      onChangeWeekOffset={(next) => {
        setWeekOffset(next);
        onChangeWeekOffset?.(next);
      }}
      renderReminderCard={(item, place: ListedReminder) => (
        <div key={item.id} className="row" data-late={place.late}>
          {item.title}
        </div>
      )}
      {...more}
    />
  );
}
const show = (reminders: ReminderItem[], more: Props = {}) => act(() => root.render(<Page reminders={reminders} {...more} />));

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
const heading = () => box.querySelector('.cal-head h2')?.textContent;
/** The day that is open below: its name for a screen reader, its heading and its rows. */
const opened = () => {
  const part = box.querySelector('.cal-opened.is-on .cal-picked');
  return part && [part.getAttribute('aria-label'), ...all('.row, .rem-quiet', part).map((row) => row.textContent)];
};

describe('the calendar as a week', () => {
  it('opens with the week of today and names each day, with how many reminders it has', () => {
    show([reminder('Buy milk', '2026-12-23'), at('Call the dentist', '2026-12-23', '15:00'), reminder('Read', '2026-12-24')]);
    expect(box.querySelector('.cal-shell')?.getAttribute('aria-label')).toBe('Current Week Calendar');
    expect(heading()).toMatch(/, 2026$/);
    expect(days()).toEqual([
      'Sun Dec 20, 0 reminders',
      'Mon Dec 21, 0 reminders',
      'Tue Dec 22, 0 reminders',
      'Today Wed · Dec 23, 2 reminders',
      'Tomorrow Thu · Dec 24, 1 reminder',
      'Fri Dec 25, 0 reminders',
      'Sat Dec 26, 0 reminders'
    ]);
    expect(all('.is-today').map((day) => day.dataset.day)).toEqual(['2026-12-23']);
    expect(on('2026-12-23')).toEqual(['3 PM Call the dentist', 'Buy milk']);
  });

  it('goes to other weeks and back again, and "Today" is only there to be pressed when it leads somewhere', () => {
    show([daily('Water the plants', '08:00')]);
    expect(button('Today')).toHaveProperty('disabled', true);
    press(button('Next week'));
    press(button('Next week'));
    expect(days()[0]).toBe('Sun Jan 3, 1 reminder');
    expect(heading()).toMatch(/, 2027$/);
    press(button('Today'));
    expect(days()[3]).toBe('Today Wed · Dec 23, 1 reminder');
    press(button('Previous week'));
    expect(days()[0]).toBe('Sun Dec 13, 1 reminder');
  });

  it('says that nothing is planned on a day, but not on one that is over', () => {
    show([reminder('Buy milk', '2026-12-23')]);
    const free = all('.cal-free').map((word) => [word.closest<HTMLElement>('[data-day]')!.dataset.day, word.textContent]);
    expect(free).toEqual([['2026-12-24', 'Free'], ['2026-12-25', 'Free'], ['2026-12-26', 'Free']]);
  });

  it('shows all of a normal day, and of a very full one how many more there are', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => reminder(`Page ${i + 1}`, '2026-12-24'));
    show(many(12));
    expect(on('2026-12-24')).toHaveLength(12);
    show(many(14));
    expect(on('2026-12-24').slice(-2)).toEqual(['Page 11', '3 more']);
    press(button('3 more'));
    expect(opened()).toHaveLength(1 + 14);
  });

  it('marks what is late once, with its time or with a word, and what repeats with its sign', () => {
    show([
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
    show([daily('Water the plants', '08:00'), reminder('Call mom')]);
    const words = all('[data-reminder-id]').map((one) => [one.dataset.reminderId, one.textContent?.trim().replace(/\s+/g, ' ')]);
    expect(words).toEqual([['Call mom', 'Call mom'], ...Array(7).fill(['Water the plants', '8 AM Water the plants'])]);
  });

  it('says in a hint what cannot be seen, and nothing where all of it can', () => {
    show([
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
    expect(all('.cal-num').map((number) => number.dataset.tooltip).slice(0, 3)).toEqual([undefined, '1 reminder', undefined]);
  });
});

describe('the calendar as a month', () => {
  it('shows the whole month, paler days around it, and moves by itself', () => {
    show([reminder('Pay rent', '2027-01-01')]);
    press(button('Next week'));
    press(button('Month'));
    expect(box.querySelector('.cal-shell')?.getAttribute('aria-label')).toBe('Month Calendar');
    expect(heading()).toBe('December 2026');
    expect(all('.cal-dow').map((name) => name.textContent)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(days()).toHaveLength(35);
    expect(days().at(-2)).toBe('Friday, January 1, 1 reminder');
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
    // The week is still where it was left.
    press(button('Week'));
    expect(days()[0]).toBe('Sun Dec 27, 0 reminders');
  });

  it('has room for three on a day, what comes daily last, and says the whole title in the hint', () => {
    show([
      daily('Water the plants', '08:00'),
      at('Train', '2026-12-24', '10:00'),
      reminder('Read', '2026-12-24'),
      reminder('Call the plumber', '2026-12-24')
    ]);
    press(button('Month'));
    expect(on('2026-12-24')).toEqual(['10 AM Train', 'Read', '2 more']);
    expect(on('2026-12-25')).toEqual(['8 AM Water the plants']);
    expect(all('[data-day="2026-12-24"] .cal-ev').map((entry) => entry.dataset.tooltip)).toEqual(['Train · 10:00 AM', 'Read']);
  });

  it('says which of the two is on show', () => {
    show([]);
    const pressed = () => all('[aria-label="Calendar range"] > button').map((one) => [one.textContent, one.ariaPressed]);
    expect(pressed()).toEqual([['Week', 'true'], ['Month', 'false']]);
    press(button('Month'));
    expect(pressed()).toEqual([['Week', 'false'], ['Month', 'true']]);
  });
});

describe('a day that is pressed', () => {
  const some = [
    reminder('Buy milk', '2026-12-23'),
    daily('Water the plants', '08:00'),
    reminder('Read', '2026-12-24'),
    reminder('Pay rent', '2027-01-01')
  ];

  it('opens below with full rows, and closes when it is pressed again', () => {
    show(some);
    expect(opened()).toBeNull();
    press(button(/^Today Wed/));
    expect(opened()).toEqual(['Reminders for Wednesday, December 23', 'Water the plants', 'Buy milk']);
    expect(box.querySelector('.cal-picked')?.textContent).toContain('2 reminders');
    // The row knows where it stands, so it can say that it is late.
    expect(all('.cal-picked .row').map((row) => row.dataset.late)).toEqual(['true', 'false']);
    expect(button(/^Today Wed/)?.ariaPressed).toBe('true');

    press(button(/^Tomorrow Thu/));
    expect(opened()).toEqual(['Reminders for Thursday, December 24', 'Water the plants', 'Read']);
    expect(all('.cal-num[aria-pressed="true"]')).toHaveLength(1);
    press(button(/^Tomorrow Thu/));
    expect(opened()).toBeNull();
    expect(all('.cal-num[aria-pressed="true"]')).toHaveLength(0);
  });

  it('can be pressed anywhere, and says so when nothing is there', () => {
    show([reminder('Buy milk', '2026-12-23')]);
    press(box.querySelector('[data-day="2026-12-25"]'));
    expect(opened()).toEqual(['Reminders for Friday, December 25', 'Nothing scheduled on this day yet.']);
    press(button('Close day reminders'));
    expect(opened()).toBeNull();
  });

  it('opens with a press on one of its reminders too, and lights the row of that one', () => {
    const onLight = vi.fn();
    show(some, { onLight });
    const entry = (words: string) => all('[data-day="2026-12-24"] .cal-ev').find((one) => one.textContent?.includes(words));
    press(entry('Read'));
    expect(opened()?.[0]).toBe('Reminders for Thursday, December 24');
    // Another one of the same day only moves the light. The same one again closes the day.
    press(entry('Water'));
    expect(opened()?.[0]).toBe('Reminders for Thursday, December 24');
    expect(onLight.mock.calls).toEqual([['Read'], ['Water the plants']]);
    press(entry('Water'));
    expect(opened()).toBeNull();
    expect(onLight).toHaveBeenCalledTimes(2);
  });

  it('stays open after a double click', () => {
    show(some);
    const entry = all('.cal-ev')[0];
    press(entry, 1);
    press(entry, 2);
    expect(opened()).not.toBeNull();
  });

  it('closes for good when another week, or the other view, no longer shows it', () => {
    show(some);
    press(button(/^Today Wed/));
    press(button('Next week'));
    expect(opened()).toBeNull();
    press(button('Previous week'));
    expect(opened()).toBeNull();
    press(button(/^Today Wed/));
    press(button('Month'));
    expect(opened()).toBeNull();
    // January 1 is in the last week of December as well, so it stays open there.
    press(button(/^Friday, January 1,/));
    press(button('Next month'));
    expect(opened()?.[0]).toMatch(/January 1/);
  });

  it('shows at once when a reminder was given another day, or is gone', () => {
    show(some);
    press(button(/^Today Wed/));
    show([reminder('Buy milk', '2026-12-25'), ...some.slice(1)]);
    expect(opened()).toEqual(['Reminders for Wednesday, December 23', 'Water the plants']);
    expect(on('2026-12-23')).toEqual(['8 AM Water the plants']);
    expect(on('2026-12-25')).toEqual(['8 AM Water the plants', 'Buy milk']);
  });

  it('begins a new one for this day, where that is still possible', () => {
    const onAddOn = vi.fn();
    show(some, { onAddOn });
    press(button('Fri Dec 25, 1 reminder'));
    press(button('Add something'));
    expect(onAddOn.mock.calls).toEqual([['2026-12-25']]);
    press(button('Tue Dec 22, 1 reminder'));
    expect(opened()?.[0]).toBe('Reminders for Tuesday, December 22');
    expect(button('Add something')).toBeUndefined();
  });

  it('has no button for a new one where the page cannot begin one', () => {
    show(some);
    press(button('Fri Dec 25, 1 reminder'));
    expect(button('Add something')).toBeUndefined();
  });
});

describe('what has no day', () => {
  it('waits on top, says when it matters, and opens like a day', () => {
    const onAddOn = vi.fn();
    const onLight = vi.fn();
    show([reminder('Renew my passport', null, { tag: 'Urgent' }), at('Call Ana', null, '15:30'), reminder('Read', '2026-12-24')], {
      onAddOn,
      onLight
    });
    const waiting = box.querySelector('[aria-label="Unscheduled reminders"]')!;
    expect(all('li', waiting).map((line) => line.textContent?.trim().replace(/\s+/g, ' '))).toEqual([
      'Renew my passport Urgent',
      '3:30 PM Call Ana'
    ]);
    press(button(/^Any day/));
    expect(opened()).toEqual(['Reminders for any day', 'Renew my passport', 'Call Ana']);
    expect(box.querySelector('.cal-picked')?.textContent).toContain('2 reminders, no date set yet');
    press(button('Add something'));
    expect(onAddOn).toHaveBeenCalledWith(null);
    press(all('.cal-ev', waiting)[1]);
    expect(onLight).toHaveBeenCalledWith('Call Ana');
    // It is not a day, so it stays open when the week turns.
    press(button('Next week'));
    expect(opened()?.[0]).toBe('Reminders for any day');
  });

  it('keeps its place when nothing waits, because something can be put there', () => {
    show([reminder('Read', '2026-12-24')]);
    const waiting = box.querySelector('[aria-label="Unscheduled reminders"]')!;
    expect(all('li', waiting)).toEqual([]);
    press(button('Any day, 0 without a date'));
    expect(opened()).toEqual(['Reminders for any day', 'Everything has its day.']);
  });

  it('is never cut without a word', () => {
    show(Array.from({ length: 20 }, (_, i) => reminder(`Idea ${i + 1}`)));
    expect(all('.cal-any li')).toHaveLength(16);
    press(button('5 more'));
    expect(opened()).toHaveLength(1 + 20);
  });
});

describe('with the keyboard', () => {
  it('goes from day to day, and not through every reminder of a month', () => {
    show([daily('Water the plants', '08:00'), reminder('Renew my passport'), ...Array.from({ length: 4 }, (_, i) => reminder(`Page ${i}`, '2026-12-24'))]);
    press(button('Month'));
    const stops = all('button').filter((one) => one.tabIndex >= 0 && !(one as HTMLButtonElement).disabled);
    expect(stops.map((one) => one.getAttribute('aria-label') ?? one.textContent).slice(0, 6)).toEqual([
      'Week',
      'Month',
      'Previous month',
      'Next month',
      'Any day, 1 without a date',
      'Sunday, November 29, 0 reminders'
    ]);
    expect(stops).toHaveLength(5 + 35);
  });

  it('is back at its day when what was open is closed', () => {
    show([reminder('Read', '2026-12-24'), reminder('Renew my passport')]);
    for (const day of [/^Tomorrow Thu/, /^Any day/]) {
      press(button(day));
      act(() => button('Close day reminders')!.focus());
      press(button('Close day reminders'));
      expect(opened()).toBeNull();
      expect(document.activeElement).toBe(button(day));
    }
  });
});
