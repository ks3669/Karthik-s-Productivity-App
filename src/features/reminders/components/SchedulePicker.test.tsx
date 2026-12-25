// @vitest-environment jsdom
import React, { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { occursOnDate } from '../../../domain/reminders/occurrence';
import { createEmptySchedule } from '../../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { theWord, useSay } from '../../../core/ui/useSay';
import { SchedulePicker } from './SchedulePicker';

// A monthly reminder for the 31st, which "Next" has put on the last day of February. The day it
// is really meant for is kept in `monthDay`, and it only counts while the date stays the same.
const kept: ReminderSchedule = {
  date: '2027-02-28',
  time: null,
  repeat: 'monthly',
  monthDay: { day: 31, date: '2027-02-28' }
};
const once = (date: string, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const item = (id: string, schedule: ReminderSchedule | null, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id,
  title: id,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule,
  ...more
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onChange = vi.fn<(next: ReminderSchedule) => void>();
const onClear = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  // Wednesday December 23, 2026, twenty to ten in the morning.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23, 9, 40) });
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (value: ReminderSchedule | null, opensWith?: 'calendar', reminders?: ReminderItem[]) =>
  act(async () =>
    root.render(
      <SchedulePicker
        value={value}
        onChange={onChange}
        onClear={onClear}
        onClose={onClose}
        opensWith={opensWith}
        reminders={reminders}
        reminderId="this"
      />
    )
  );
/** The same, but what is chosen really counts, as on the page. */
function Live({ start, opensWith, others }: { start: ReminderSchedule | null; opensWith?: 'calendar'; others?: ReminderItem[] }) {
  const [value, setValue] = useState(start);
  return (
    <SchedulePicker
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
      onClear={() => {
        onClear();
        setValue(null);
      }}
      onClose={onClose}
      opensWith={opensWith}
      // In the line to add one it is not there yet.
      reminders={others && (opensWith ? others : [item('this', value), ...others])}
      reminderId={opensWith ? undefined : 'this'}
    />
  );
}
const live = (start: ReminderSchedule | null, opensWith?: 'calendar', others?: ReminderItem[]) =>
  act(async () => root.render(<Live key={JSON.stringify(start)} start={start} opensWith={opensWith} others={others} />));
const press = async (target: Element | null | undefined) => {
  expect(target).toBeTruthy();
  await act(async () => (target as HTMLElement).click());
};
const buttonNamed = (text: string) =>
  [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === text);
const words = () => [...container.querySelectorAll('.when-words > button')].map((word) => word.textContent?.trim());
const lit = () => container.querySelector('.when-words > [aria-pressed="true"]')?.textContent?.trim();
const calendar = () => container.querySelector('[role="grid"]');
const dayCell = (day: string) => container.querySelector<HTMLElement>(`[data-date="${day}"]`)!;
const chosenDays = () => [...container.querySelectorAll('[aria-selected="true"]')].map((day) => day.getAttribute('data-date'));
const pageName = () => container.querySelector('.when-name')?.textContent;
const labelled = (name: string) => container.querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
/** The letters of the weekdays. The heads of the columns in the calendar have the same names. */
const weekday = (name: string) => labelled('Repeat on days').querySelector<HTMLElement>(`[aria-label="${name}"]`)!;
const saved = () => onChange.mock.lastCall?.[0];
const key = (name: string, more: KeyboardEventInit = {}) =>
  act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }));
  });
const focused = () => document.activeElement?.getAttribute('data-date') ?? document.activeElement?.textContent;
const type = async (field: HTMLElement, words: string) => {
  await act(async () => {
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, words);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('the date and time picker, on a reminder whose day of the month "Next" kept', () => {
  beforeEach(async () => {
    await show(kept);
    await press(buttonNamed('Choose a date'));
  });

  const click = async (target: Element | null | undefined) => {
    await press(target);
    expect(onChange).toHaveBeenCalledTimes(1);
    return onChange.mock.calls[0][0];
  };

  it('keeps the 31st when only the time is changed', async () => {
    const next = await click(buttonNamed('9 AM'));
    expect(next).toStrictEqual({ ...kept, time: '09:00' });
    expect(occursOnDate(next, new Date(2027, 2, 31))).toBe(true);
    expect(occursOnDate(next, new Date(2027, 2, 28))).toBe(false);
  });

  it('follows the new day when another day is picked', async () => {
    const next = await click(container.querySelector('button[data-date="2027-02-15"]'));
    expect(next.date).toBe('2027-02-15');
    // What was kept belongs to February 28, so it no longer counts.
    expect(occursOnDate(next, new Date(2027, 2, 15))).toBe(true);
    expect(occursOnDate(next, new Date(2027, 2, 31))).toBe(false);
    expect(occursOnDate(next, new Date(2027, 2, 28))).toBe(false);
  });
});

describe('the days in words', () => {
  it('are there at once, without a calendar, and only the ones that make sense', async () => {
    await show(once('2026-12-24', '10:00'));
    expect(words()).toEqual(['Today', 'Saturday', 'Monday', 'Any day', 'Choose a date']);
    expect(calendar()).toBeNull();
  });

  it('stay as they are while they close, so that nothing jumps under the finger', async () => {
    await show(null);
    await press(buttonNamed('Saturday'));
    await show(once('2026-12-26'));
    expect(words()).toEqual(['Today', 'Tomorrow', 'Saturday', 'Monday', 'Choose a date']);
  });

  it('are the whole answer: one press saves the day and closes, in that order', async () => {
    await show(once('2026-12-22', '17:00'));
    await press(buttonNamed('Tomorrow'));
    expect(onChange.mock.calls).toEqual([[once('2026-12-24', '17:00')]]);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChange.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0]);
  });

  it('take the day away with "Any day", for something that has only a time or a rhythm too', async () => {
    await show({ date: null, time: '09:00', repeat: 'none' });
    await press(buttonNamed('Any day'));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('say which Monday they mean', async () => {
    await show(null);
    expect(buttonNamed('Monday')?.title).toBe('Monday, December 28');
    expect(buttonNamed('Today')?.title).toBe('');
  });
});

describe('the calendar behind "Choose a date"', () => {
  it('opens below the words. Nothing is saved or closed by that, and the day it has is lit', async () => {
    await show(once('2026-12-24'));
    await press(buttonNamed('Choose a date'));
    expect(calendar()).toBeTruthy();
    expect(words()).toEqual(['Today', 'Tomorrow', 'Saturday', 'Monday', 'Any day']);
    expect(lit()).toBe('Tomorrow');
    expect(chosenDays()).toEqual(['2026-12-24']);
    expect(focused()).toBe('2026-12-24');
    for (const call of [onChange, onClear, onClose]) expect(call).not.toHaveBeenCalled();
  });

  it('stays open after every press, and shows the page of the day that was chosen in words', async () => {
    await live(once('2027-03-05'));
    await press(buttonNamed('Choose a date'));
    expect(pageName()).toBe('March 2027');
    await press(buttonNamed('Monday'));
    expect(saved()).toEqual(once('2026-12-28'));
    expect(pageName()).toBe('December and January');
    expect(lit()).toBe('Monday');
    await press(buttonNamed('Any day'));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await press(buttonNamed('Done'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is there at once in the line to add a reminder, where a day in words can be typed', async () => {
    await live(null, 'calendar');
    expect(calendar()).toBeTruthy();
    expect(words()).toEqual([]);
    expect(buttonNamed('Any day')).toBeUndefined();
    await press(dayCell('2026-12-25'));
    // An empty choice is a choice too. Without it "friday" in the typed words would come back.
    buttonNamed('Any day')!.focus();
    await press(document.activeElement);
    expect(saved()).toEqual(createEmptySchedule());
    expect(onClear).not.toHaveBeenCalled();
    // It is gone now, so the keyboard goes on right beside it.
    expect(buttonNamed('Any day')).toBeUndefined();
    expect(focused()).toBe('Done');
  });

  it('begins with this week, and says every day in full with how much is on it', async () => {
    await show(once('2026-12-24'), 'calendar', [
      item('this', once('2026-12-24')),
      item('a', once('2026-12-25')),
      item('b', once('2026-12-25')),
      item('plants', { date: '2026-12-26', time: null, repeat: 'daily' }),
      item('late', once('2026-12-22'))
    ]);
    const first = container.querySelector('[data-date]')!;
    expect(first.getAttribute('data-date')).toBe('2026-12-20');
    expect(container.querySelectorAll('[data-date]')).toHaveLength(42);
    const name = (day: string) => dayCell(day).getAttribute('aria-label');
    // What is late still wants to be done, so it counts for today as it does in the list.
    expect(name('2026-12-23')).toBe('Wednesday, December 23, 1 thing there');
    expect(name('2026-12-24')).toBe('Thursday, December 24, nothing there yet');
    expect(name('2026-12-25')).toBe('Friday, December 25, 2 things there');
    expect(name('2026-12-26')).toBe('Saturday, December 26, only the daily ones');
    // For a day that is over it does not matter any more.
    expect(name('2026-12-22')).toBe('Tuesday, December 22');
    const length = (day: string) => dayCell(day).querySelector('i')?.style.getPropertyValue('--n');
    expect(['2026-12-22', '2026-12-24', '2026-12-25', '2026-12-26'].map(length)).toEqual([undefined, undefined, '2', undefined]);
    expect(dayCell('2026-12-23').getAttribute('aria-current')).toBe('date');
    expect(container.querySelector('.when-tell')?.textContent).toBe('Thursday, December 24 · nothing there yet');
  });

  it('names the day under the mouse. A finger only presses, even if a phone tells of a mouse', async () => {
    const tell = () => container.querySelector('.when-tell')?.textContent;
    const point = (day: string, pointerType: string) =>
      act(async () => {
        // jsdom knows no pointer events. React only looks at the name and at what is in it.
        const event = new MouseEvent('pointerover', { bubbles: true });
        dayCell(day).dispatchEvent(Object.assign(event, { pointerType }));
      });
    const device = (canHover: boolean) =>
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(hover: hover)' && canHover,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn()
      }));

    device(true);
    await show(once('2026-12-24'), 'calendar');
    await point('2027-01-20', 'mouse');
    expect(tell()).toBe('Wednesday, January 20');
    await act(async () => root.render(null));
    // A laptop with a mouse and a screen for fingers.
    await show(once('2026-12-24'), 'calendar');
    await point('2027-01-20', 'touch');
    expect(tell()).toBe('Thursday, December 24');
    await act(async () => root.render(null));
    device(false);
    await show(once('2026-12-24'), 'calendar');
    await point('2027-01-20', 'mouse');
    expect(tell()).toBe('Thursday, December 24');
  });

  it('says only the day where it cannot count', async () => {
    await show(once('2026-12-24'), 'calendar');
    expect(dayCell('2026-12-24').getAttribute('aria-label')).toBe('Thursday, December 24');
    expect(container.querySelector('.when-tell')?.textContent).toBe('Thursday, December 24');
  });

  it('takes the day off when it is pressed again, but not by a double click and not from a rhythm', async () => {
    await live(once('2026-12-24', '10:00'), 'calendar');
    await act(async () => dayCell('2026-12-24').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
    expect(onChange).not.toHaveBeenCalled();
    await press(dayCell('2026-12-24'));
    expect(saved()).toEqual({ date: null, time: '10:00', repeat: 'none' });
    onChange.mockClear();
    await show({ date: '2026-12-24', time: null, repeat: 'daily' }, 'calendar');
    await press(dayCell('2026-12-24'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('turns to other months, one after the other or by name', async () => {
    await show(null, 'calendar');
    await press(labelled('Next month'));
    expect(pageName()).toBe('January 2027');
    await press(labelled('Previous month'));
    await press(labelled('Previous month'));
    expect(pageName()).toBe('December 2026');
    await press(container.querySelector('.when-name'));
    expect(pageName()).toBe('Which month?');
    await press(labelled('Next year'));
    await press(labelled('April 2027'));
    expect(pageName()).toBe('April 2027');
    expect(dayCell('2027-04-30')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('goes back from the months to the days with Escape, and only then lets it close', async () => {
    await show(null, 'calendar');
    const closes = vi.fn();
    document.addEventListener('keydown', closes);
    container.querySelector<HTMLElement>('.when-name')!.focus();
    await press(document.activeElement);
    await key('Escape');
    expect(pageName()).toBe('December and January');
    expect(closes).not.toHaveBeenCalled();
    await key('Escape');
    expect(closes).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', closes);
  });

  it('is walked with the arrows, and turns the page where a day lies on another one', async () => {
    await live(once('2026-12-24'));
    await press(buttonNamed('Choose a date'));
    await key('ArrowRight');
    await key('ArrowDown');
    expect(focused()).toBe('2027-01-01');
    await key('PageDown');
    expect([focused(), pageName()]).toEqual(['2027-02-01', 'February 2027']);
    expect(container.querySelectorAll('[data-date][tabindex="0"]')).toHaveLength(1);
    expect(onChange).not.toHaveBeenCalled();
    await press(document.activeElement);
    expect(saved()).toEqual(once('2027-02-01'));
    expect([focused(), pageName()]).toEqual(['2027-02-01', 'February 2027']);
    await key('ArrowLeft', { metaKey: true });
    expect(focused()).toBe('2027-02-01');
  });

  it('rings the other days of a rhythm', async () => {
    await show({ date: '2026-12-21', time: null, repeat: 'weekly', weeklyDays: [1, 4] }, 'calendar');
    const ringed = [...container.querySelectorAll('.comes-too')].map((day) => day.getAttribute('data-date'));
    // It was missed on Monday, so that is where it stands.
    expect(chosenDays()).toEqual(['2026-12-21']);
    expect(ringed.slice(0, 3)).toEqual(['2026-12-24', '2026-12-28', '2026-12-31']);
  });
});

describe('what the app says by itself', () => {
  /** So many things on a day. */
  const several = (count: number, day: string, time: string | null = null) =>
    Array.from({ length: count }, (_, index) => item(`${day}-${time}-${index}`, once(day, time)));
  /** Three were finished on every day of the last week. */
  const week = Array.from({ length: 21 }, (_, index) =>
    item(`done-${index}`, null, { completed: true, completedAt: new Date(2026, 11, 22 - (index % 7), 12).getTime() })
  );
  const light = () => container.querySelector('.when-words .when-room')?.closest('button') ?? null;
  const said = () => [...container.querySelectorAll('.when-room, .when-tip')].map((hint) => hint.textContent);
  const tip = () => container.querySelector<HTMLElement>('.when-tip');

  it('is which near day has less on it than usual, behind the word of that day', async () => {
    await live(null, undefined, [...week, ...several(3, '2026-12-23'), ...several(2, '2026-12-24')]);
    expect(said()).toEqual(['only 2 things']);
    expect(light()!.textContent).toBe('Tomorrow only 2 things');
    // Its name stays the day, and the rest comes after it.
    expect(light()!.getAttribute('aria-label')).toBe('Tomorrow');
    expect(document.getElementById(light()!.getAttribute('aria-describedby')!)?.textContent).toBe('only 2 things');
    expect(light()!.title).toBe('Counted from your reminders. You usually finish about 3 in a day.');
    await press(light());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(saved()).toMatchObject(once('2026-12-24'));
    expect(onClose).toHaveBeenCalledTimes(1);
    // It is only counted. The stars are for what one of our models decided.
    expect(container.querySelector('.ai, .ai-stars')).toBeNull();
  });

  it('gives a day a word when it has none, in its place, and keeps it there with the calendar', async () => {
    await live(once('2026-12-21'), undefined, [...several(4, '2026-12-23'), ...several(2, '2026-12-24')]);
    const all = ['Today', 'Tomorrow', 'Friday nothing yet', 'Saturday', 'Monday', 'Any day'];
    expect(words()).toEqual([...all, 'Choose a date']);
    expect(light()!.title).toBe('Friday, December 25. Counted from your reminders.');
    await press(buttonNamed('Choose a date'));
    expect(words()).toEqual(all);
  });

  it('is first about the day, then about the first time of it with nothing else near', async () => {
    await live(null, undefined, [...several(1, '2026-12-23'), ...several(1, '2026-12-24', '09:30')]);
    await press(buttonNamed('Choose a date'));
    expect(said()).toEqual(['only 1 thing']);
    await press(dayCell('2026-12-24'));
    expect(said()).toEqual(['only 1 thing', 'nothing else at 1 PM']);
    expect(container.querySelector('.ai, .ai-stars')).toBeNull();
    // Without a day it is the question again.
    await press(dayCell('2026-12-24'));
    expect(said()).toEqual(['only 1 thing']);
    await press(buttonNamed('Tomorrow'));
    tip()!.focus();
    await press(tip());
    expect(saved()).toMatchObject(once('2026-12-24', '13:00'));
    // It has said what it had to say, and the keyboard goes on with the time.
    expect(tip()).toBeNull();
    expect(focused()).toBe('1 PM');
  });

  it('keeps what it said about the day, also when a late one stays on its day', async () => {
    await live(once('2026-12-23', '08:00'), undefined, several(1, '2026-12-23', '13:00'));
    await press(buttonNamed('Choose a date'));
    expect(said()).toEqual(['only 1 thing']);
    await press(light());
    expect(saved()).toEqual(once('2026-12-23'));
    expect(said()).toEqual(['only 1 thing', 'nothing else at 6 PM']);
  });

  it('is nothing for what has its day or comes again and again, and nothing without a reason', async () => {
    const others = [...several(1, '2026-12-23'), ...several(1, '2026-12-24', '09:00')];
    for (const value of [once('2026-12-24'), { date: '2026-12-21', time: null, repeat: 'daily' } as ReminderSchedule]) {
      await live(value, undefined, others);
      await press(buttonNamed('Choose a date'));
      expect(said()).toEqual([]);
    }
    // All near days are alike, and all times of the chosen day are free.
    await live(null, undefined, []);
    await press(buttonNamed('Choose a date'));
    await press(dayCell('2026-12-25'));
    expect(said()).toEqual([]);
    // Without the other reminders there is nothing to count.
    await live(once('2026-12-20'));
    expect(said()).toEqual([]);
  });

  it('is only about the time in the line to add a reminder', async () => {
    await live(null, 'calendar', [...several(1, '2026-12-23'), ...several(1, '2026-12-24', '09:00')]);
    expect(said()).toEqual([]);
    await press(dayCell('2026-12-24'));
    expect(said()).toEqual(['nothing else at 1 PM']);
    await press(tip());
    expect(saved()).toMatchObject(once('2026-12-24', '13:00'));
    expect(said()).toEqual([]);
  });

  it('begins anew when it is left open over night, so that "Today" is never yesterday', async () => {
    vi.setSystemTime(new Date(2026, 11, 23, 23, 50));
    await live(null, undefined, several(1, '2026-12-23'));
    expect(words()).toEqual(['Today', 'Tomorrow nothing yet', 'Saturday', 'Monday', 'Choose a date']);
    vi.setSystemTime(new Date(2026, 11, 24, 7));
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(words()).toEqual(['Today only 1 thing', 'Tomorrow', 'Saturday', 'Monday', 'Choose a date']);
    await press(buttonNamed('Tomorrow'));
    expect(saved()).toMatchObject(once('2026-12-25'));
  });
});

describe('the time', () => {
  const own = () => labelled('Another time') as HTMLInputElement;
  const times = () =>
    [...labelled('Time').querySelectorAll('button')].filter((word) => word.getAttribute('aria-pressed') === 'true').map((word) => word.textContent);

  it('is one press, and pressed again it is taken off', async () => {
    await live(once('2026-12-24'), 'calendar');
    expect(times()).toEqual(['Any time']);
    await press(buttonNamed('9 AM'));
    expect(saved()).toEqual(once('2026-12-24', '09:00'));
    expect(times()).toEqual(['9 AM']);
    await press(buttonNamed('9 AM'));
    expect(saved()).toEqual(once('2026-12-24'));
    await press(buttonNamed('6 PM'));
    await press(buttonNamed('Any time'));
    expect(saved()).toEqual(once('2026-12-24'));
  });

  it('is not offered for today when it is over, and means the next one without a day', async () => {
    const greyed = () => [...labelled('Time').querySelectorAll('button:disabled')].map((word) => word.textContent);
    await live(once('2026-12-23'), 'calendar');
    expect(greyed()).toEqual(['9 AM']);
    // One that is late with that time can still let it go.
    await show(once('2026-12-23', '09:00'), 'calendar');
    expect(greyed()).toEqual([]);
    await show(null, 'calendar');
    expect(greyed()).toEqual([]);
    await press(buttonNamed('9 AM'));
    expect(saved()).toMatchObject({ date: '2026-12-24', time: '09:00' });
  });

  it('can be typed, with Enter or by going on', async () => {
    await live(once('2026-12-24'), 'calendar');
    await type(own(), '3:30 pm');
    expect(onChange).not.toHaveBeenCalled();
    await key('Enter');
    expect(saved()).toEqual(once('2026-12-24', '15:30'));
    expect(own().value).toBe('3:30 PM');
    expect(times()).toEqual([]);
    await type(own(), 'noon');
    await act(async () => own().blur());
    expect(saved()).toEqual(once('2026-12-24', '12:00'));
    // One of the quick ones is lit as a word, and the field is free again.
    await type(own(), '9');
    await key('Enter');
    expect(times()).toEqual(['9 AM']);
    expect(own().value).toBe('');
  });

  it('does not add the reminder with Enter, and an emptied field takes the time off', async () => {
    const isLeft = vi.fn();
    container.addEventListener('keydown', (event) => isLeft(event.defaultPrevented));
    await live(once('2026-12-24', '15:30'), 'calendar');
    await type(own(), '');
    await key('Enter');
    expect(isLeft).toHaveBeenLastCalledWith(true);
    expect(saved()).toEqual(once('2026-12-24'));
  });

  it('says how when it cannot read it, and lets it go when somebody goes on', async () => {
    await live(once('2026-12-24', '15:30'), 'calendar');
    await type(own(), 'soon');
    await key('Enter');
    expect(own().value).toBe('soon');
    expect(own().getAttribute('aria-invalid')).toBe('true');
    const hint = container.querySelector('.when-hint')!;
    expect(hint.textContent).toBe('Like 3:30 pm or 15:30');
    expect(own().getAttribute('aria-describedby')).toBe(hint.id);
    await act(async () => own().blur());
    expect(own().value).toBe('3:30 PM');
    expect(hint.textContent).toBe('');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('gives back with Escape what was there, before Escape closes anything', async () => {
    const closes = vi.fn();
    document.addEventListener('keydown', closes);
    await live(once('2026-12-24', '15:30'), 'calendar');
    await type(own(), '4');
    await key('Escape');
    expect(own().value).toBe('3:30 PM');
    expect(closes).not.toHaveBeenCalled();
    await key('Escape');
    expect(closes).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', closes);
  });
});

describe('how often', () => {
  const often = () => [...labelled('Repeat').querySelectorAll('.when-often > button')].map((word) => word.textContent);
  const pressed = (group: string) =>
    [...labelled(group).querySelectorAll('[aria-pressed="true"]')].map((word) => word.getAttribute('aria-label') ?? word.textContent);

  it('shows the four usual ones first, and all of them when one of the others is chosen', async () => {
    await live(null, 'calendar');
    expect(often()).toEqual(['Once', 'Daily', 'Weekly', 'Monthly', 'More']);
    await press(labelled('More ways to repeat'));
    expect(often()).toEqual(['Once', 'Daily', 'Weekly', 'Monthly', 'Weekdays', 'Yearly', 'Custom']);
    expect(focused()).toBe('Weekdays');
    await press(document.activeElement);
    expect(saved()).toMatchObject({ date: '2026-12-23', repeat: 'weekdays' });
    await show({ date: '2026-12-24', time: null, repeat: 'yearly' }, 'calendar');
    expect(pressed('Repeat')).toEqual(['Yearly']);
  });

  it('saves nothing when nothing changes', async () => {
    await show(null, 'calendar');
    await press(buttonNamed('Once'));
    await press(buttonNamed('Any time'));
    expect(onChange).not.toHaveBeenCalled();
    await show({ date: '2026-12-24', time: null, repeat: 'weekly', weeklyDays: [4] }, 'calendar');
    await press(buttonNamed('Weekly'));
    await press(weekday('Thursday'));
    expect(onChange).not.toHaveBeenCalled();
    // The last weekday stays, and a second one is a change.
    await press(weekday('Friday'));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('is weekly on the weekday of its day, and on more of them', async () => {
    await live(once('2026-12-24'), 'calendar');
    await press(buttonNamed('Weekly'));
    expect(pressed('Repeat on days')).toEqual(['Thursday']);
    await press(weekday('Monday'));
    expect(saved()).toEqual({ date: '2026-12-24', time: null, repeat: 'weekly', weeklyDays: [1, 4] });
    await press(weekday('Thursday'));
    expect(saved()).toEqual({ date: '2026-12-28', time: null, repeat: 'weekly', weeklyDays: [1] });
    expect(chosenDays()).toEqual(['2026-12-28']);
  });

  it('can be every few days, weeks, months or years, with a number from 1 to 365', async () => {
    await live(once('2026-12-24'), 'calendar');
    await press(labelled('More ways to repeat'));
    await press(buttonNamed('Custom'));
    const number = () => labelled('Custom repeat interval') as HTMLInputElement;
    expect([number().value, pressed('Custom repeat unit')]).toEqual(['2', ['days']]);
    await press(buttonNamed('weeks'));
    await press(labelled('One more'));
    expect(saved()).toMatchObject({ date: '2026-12-24', repeat: 'custom', customEvery: 3, customUnit: 'weeks' });
    await type(number(), '40');
    expect(saved()).toMatchObject({ customEvery: 40 });
    await type(number(), '');
    await type(number(), '400');
    expect(saved()).toMatchObject({ customEvery: 40 });
    await act(async () => number().blur());
    expect(number().value).toBe('40');
    await type(number(), '2');
    labelled('One less').focus();
    await press(document.activeElement);
    expect(saved()).toMatchObject({ customEvery: 1 });
    expect(buttonNamed('week')).toBeTruthy();
    // Below one there is nothing. The button stays where the keyboard is, and does nothing.
    onChange.mockClear();
    expect(document.activeElement).toBe(labelled('One less'));
    expect(labelled('One less').getAttribute('aria-disabled')).toBe('true');
    await press(document.activeElement);
    expect(onChange).not.toHaveBeenCalled();
  });
});

it('sends the last word away when it opens, because on a phone that would lie over the times', () => {
  const stop = theWord.listen(() => undefined);
  function Page({ isOpen }: { isOpen: boolean }) {
    const say = useSay();
    useEffect(() => say('Reminder added', { also: { label: 'Show it', run: () => undefined } }), [say]);
    return isOpen && <SchedulePicker value={null} onChange={onChange} onClear={onClear} onClose={onClose} />;
  }
  act(() => root.render(<Page isOpen={false} />));
  expect(theWord.now()?.words).toBe('Reminder added');
  act(() => root.render(<Page isOpen />));
  expect(theWord.now()).toBeNull();
  stop();
});
