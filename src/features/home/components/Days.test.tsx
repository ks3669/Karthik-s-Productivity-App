// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveLeaves, openLeaves } from '../../../core/ui/leaves';
import type { ReminderItem } from '../../../domain/reminders/types';
import { Days } from './Days';

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
/** Wednesday December 23, 2026. */
const NOW = new Date(2026, 11, 23, 10, 15);

const task = (title: string, date: string | null = null, time: string | null = null, more: Partial<ReminderItem> = {}) =>
  ({
    id: title, title, tag: 'General', completed: false, subReminders: [],
    schedule: date === null && time === null ? null : { date, time, repeat: 'none' }, ...more
  }) as ReminderItem;
const LATE = task('Send the invoice', '2026-12-22', '17:00', { tag: 'Urgent' });
const LUNCH = task('Lunch', TODAY, '12:30');
const DENTIST = task('Dentist', TOMORROW, '14:30');

const onOpenAll = vi.fn();
const onNear = vi.fn();
const tick = vi.fn();
let root: Root | null = null;

/** The days with a list that changes when something in it is ticked, as the real one does. */
function Page({ start }: { start: ReminderItem[] }) {
  const [all, setAll] = useState(start);
  const reminders = {
    now: NOW, all, order: {},
    tick: (one: ReminderItem) => {
      tick(one);
      setAll((list) => list.map((other) => (other === one ? { ...one, completed: !one.completed } : other)));
    }
  };
  return <Days reminders={reminders} onOpenAll={onOpenAll} onNear={onNear} />;
}
/** What was opened, and closes it again. */
const opened = () => {
  const keys = openLeaves().map(({ key }) => key);
  act(leaveLeaves);
  return keys;
};
async function show(start: ReminderItem[]) {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(<Page start={start} />));
}
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const list = (name: string) => document.querySelector(`[role="group"][aria-label="${name}"]`);
const rows = (name = 'Today') => [...(list(name)?.querySelectorAll('.row') ?? [])];
const read = (name?: string) => rows(name).map((row) => row.textContent!.trim());
const circle = (title: string) => document.querySelector<HTMLInputElement>(`input[aria-label="Toggle reminder: ${title}"]`);
const words = (title: string) => [...document.querySelectorAll<HTMLElement>('.row-words')].find((one) => one.textContent!.startsWith(title))!;
const headings = () => [...document.querySelectorAll('.day:not(.is-away) h2')].map((one) => one.textContent);
const nextDays = () => [...document.querySelectorAll<HTMLButtonElement>('[aria-label="The next days"] button')];
const look = (at: number) => act(async () => nextDays()[at].click());

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.useFakeTimers();
  [onOpenAll, onNear, tick].forEach((spy) => spy.mockClear());
});
afterEach(async () => {
  act(leaveLeaves);
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('today and the next days on Home', () => {
  it('shows each one with its time, and marks the late ones', async () => {
    await show([LATE, LUNCH, DENTIST, task('Someday')]);
    expect(read()).toEqual(['Send the invoice since yesterday Urgent', 'Lunch 12:30 PM', 'Someday any day']);
    expect([...document.querySelectorAll('.is-late')].map((one) => one.textContent)).toEqual(['since yesterday']);
    expect([headings(), document.querySelector('section')!.getAttribute('aria-label')]).toEqual([
      ['From before', 'Afternoon', 'Any day'], 'Today and the next days'
    ]);
  });

  it('has no empty list when nothing is left for today', async () => {
    await show([DENTIST]);
    expect([list('Today'), headings()]).toEqual([null, []]);
    expect(nextDays()).toHaveLength(6);
  });

  it('opens the note of a reminder from its name, and not the reminder around it', async () => {
    await show([task('Grade homework', TODAY, '15:00', { sourceNoteId: 'rules', sourceNoteTitle: 'Grading rules' })]);
    await act(async () => document.querySelector<HTMLButtonElement>('.day-note')!.click());
    expect(opened()).toEqual(['note:rules']);
  });

  it('names the next six days, and how much is planned for each', async () => {
    await show([DENTIST, task('Pack', TOMORROW), task('Trip', '2026-12-27')]);
    expect(nextDays().map((one) => one.getAttribute('aria-label'))).toEqual([
      'Tomorrow, 2 planned', 'Friday 25, nothing planned', 'Saturday 26, nothing planned',
      'Sunday 27, 1 planned', 'Monday 28, nothing planned', 'Tuesday 29, nothing planned'
    ]);
    expect(nextDays().map((one) => one.querySelectorAll('.dot').length)).toEqual([2, 0, 0, 1, 0, 0]);
  });

  it('shows a day when it is pressed, and today again when it is pressed once more or with the way back', async () => {
    await show([LUNCH, DENTIST, task('Trip', '2026-12-27')]);
    await look(0);
    expect([headings(), read('Tomorrow'), nextDays()[0].getAttribute('aria-pressed')]).toEqual([['Tomorrow'], ['Dentist 2:30 PM'], 'true']);
    // Today keeps its place, so that the days do not jump away from the mouse. It only cannot be seen.
    expect(list('Today')!.closest('.day')!.classList.contains('is-away')).toBe(true);
    await look(3);
    expect([headings(), read('Sunday, December 27')]).toEqual([['Sunday, December 27'], ['Trip']]);
    await look(1);
    expect(read('Friday, December 25')).toEqual(['Nothing planned yet.']);
    await look(1);
    expect(headings()).toEqual(['Afternoon']);
    await look(0);
    await act(async () => document.querySelector<HTMLButtonElement>('.day-head button')!.click());
    expect([headings(), nextDays().some((one) => one.getAttribute('aria-pressed') === 'true')]).toEqual([['Afternoon'], false]);
    // Not even the keyboard gets into the list that nobody sees: it is not drawn at all then.
    expect(document.querySelectorAll('.day')).toHaveLength(1);
  });

  it('lets a tick be seen for a moment, and then the line goes', async () => {
    await show([LUNCH, task('Buy milk', TODAY)]);
    await act(async () => circle('Lunch')!.click());
    expect(tick).toHaveBeenCalledExactlyOnceWith(LUNCH);
    expect(circle('Lunch')!.checked).toBe(true);
    expect(rows()[0].className).toContain('is-ticking');
    expect(read()).toEqual(['Lunch 12:30 PM', 'Buy milk']);

    await passTime(600);
    expect(circle('Lunch')).not.toBeNull();
    await passTime(40);
    expect(read()).toEqual(['Buy milk']);
  });

  it('takes a tick back while it can still be seen', async () => {
    await show([LUNCH, task('Buy milk', TODAY)]);
    await act(async () => circle('Lunch')!.click());
    await passTime(300);
    await act(async () => circle('Lunch')!.click());
    expect(tick).toHaveBeenLastCalledWith({ ...LUNCH, completed: true });
    expect(circle('Lunch')!.checked).toBe(false);
    expect(rows()[0].className).not.toContain('is-ticking');
    await passTime(1000);
    expect(read()).toEqual(['Lunch 12:30 PM', 'Buy milk']);
  });

  it('takes a ticked line away at once for somebody who wants less motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await show([LUNCH, task('Buy milk', TODAY)]);
    await act(async () => circle('Lunch')!.click());
    expect(read()).toEqual(['Buy milk']);
  });

  it('opens a reminder from its words, also a late one and one of tomorrow, by mouse and by keyboard', async () => {
    await show([LATE, LUNCH, DENTIST]);
    act(() => words('Send the invoice').click());
    expect(opened()).toEqual(['reminder:Send the invoice']);
    await look(0);
    act(() => words('Dentist').click());
    expect(opened()).toEqual(['reminder:Dentist']);

    const lunch = words('Lunch').querySelector<HTMLElement>('[role="button"]')!;
    act(() => lunch.focus());
    expect(document.activeElement).toBe(lunch);
    expect(onNear).toHaveBeenCalled();
    act(() => void lunch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(opened()).toEqual(['reminder:Lunch']);
    expect(tick).not.toHaveBeenCalled();
  });

  it('has one that comes every day under both days, opens it from both, and takes both lines away with one tick', async () => {
    await show([task('Vitamins', null, null, { schedule: { date: '2026-12-01', time: '08:00', repeat: 'daily' } })]);
    await look(0);
    expect([read(), read('Tomorrow')]).toEqual([['Vitamins since 8:00 AM'], ['Vitamins 8:00 AM']]);
    for (const line of document.querySelectorAll<HTMLElement>('.row-words')) {
      act(() => line.click());
      expect(opened()).toEqual(['reminder:Vitamins']);
    }
    await act(async () => circle('Vitamins')!.click());
    await passTime(700);
    expect([read(), read('Tomorrow')]).toEqual([[], ['Nothing planned yet.']]);
  });

  it('opens the whole list from a line that only counts, and gives such a line nothing to tick', async () => {
    await show(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name) => task(name)));
    expect(read().at(-1)).toBe('2 more for any day');
    expect(rows().at(-1)!.querySelector('input')).toBeNull();
    act(() => words('2 more').click());
    expect(onOpenAll).toHaveBeenCalledOnce();
    expect(opened()).toEqual([]);
  });

  it('has something to tick for today, and nothing for tomorrow', async () => {
    await show([LUNCH, DENTIST]);
    expect(circle('Lunch')).not.toBeNull();
    await look(0);
    expect(list('Tomorrow')!.querySelector('input')).toBeNull();
  });

  it('draws two saved ones with the same id as two lines', async () => {
    // React says so on the console when two lines of a list have the same key.
    const complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
    await show([task('Morning copy', TODAY, '08:00', { id: 'same' }), task('Afternoon copy', TODAY, '15:00', { id: 'same' })]);
    expect(read()).toEqual(['Morning copy since 8:00 AM', 'Afternoon copy 3:00 PM']);
    expect(complaints).not.toHaveBeenCalled();
    complaints.mockRestore();
  });
});
