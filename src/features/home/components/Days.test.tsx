// @vitest-environment jsdom
import { act, useState, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const onOpen = vi.fn();
const onNear = vi.fn();
const tick = vi.fn();
let root: Root | null = null;

/** The two days with a list that changes when something in it is ticked, as the real one does. */
function Page({ start, ...more }: { start: ReminderItem[] } & Partial<ComponentProps<typeof Days>> & { canChange?: boolean }) {
  const [all, setAll] = useState(start);
  const reminders = {
    now: NOW, all, order: {}, canChange: more.canChange ?? true,
    tick: (one: ReminderItem) => {
      tick(one);
      setAll((list) => list.map((other) => (other === one ? { ...one, completed: !one.completed } : other)));
    }
  };
  return <Days reminders={reminders} onCard={more.onCard ?? null} onOpen={onOpen} onNear={onNear} />;
}
async function show(start: ReminderItem[], more: Partial<ComponentProps<typeof Page>> = {}) {
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root!.render(<Page start={start} {...more} />));
}
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const list = (name: string) => document.querySelector(`[role="list"][aria-label="${name}"]`)!;
const rows = (name = 'Today') => [...list(name).querySelectorAll('[role="listitem"]')];
const read = (name?: string) => rows(name).map((row) => row.textContent!.trim());
const circle = (title: string) => document.querySelector<HTMLInputElement>(`input[aria-label="Toggle reminder: ${title}"]`);
const words = (title: string) => [...document.querySelectorAll<HTMLElement>('.row-words')].find((one) => one.textContent!.startsWith(title))!;
const said = () => document.querySelector('.day-said');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.useFakeTimers();
  [onOpen, onNear, tick].forEach((spy) => spy.mockClear());
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('today and tomorrow on Home', () => {
  it('shows each one with its time, marks the late ones, and says beside the heading what comes next', async () => {
    await show([LATE, LUNCH, DENTIST, task('Someday')]);
    expect(read()).toEqual(['Send the invoice since yesterday Urgent', 'Lunch 12:30 PM', 'Someday any day']);
    expect(read('Tomorrow')).toEqual(['Dentist 2:30 PM']);
    expect([...document.querySelectorAll('.is-late')].map((one) => one.textContent)).toEqual(['since yesterday']);
    expect(said()!.textContent).toBe('Next at 12:30 PM: Lunch');
    expect(said()!.closest('.day-head')).not.toBeNull();
    expect(document.querySelector('section')!.getAttribute('aria-label')).toBe('Today and Tomorrow Summary');
  });

  it('leaves out the one on the start card, and says so calmly when nothing else is left', async () => {
    await show([LUNCH], { onCard: LUNCH });
    expect(read()).toEqual([]);
    // Below the heading, where the lines would be.
    expect([said()!.textContent, said()!.closest('.day-head')]).toEqual(['Nothing else for today.', null]);
    expect(read('Tomorrow')).toEqual(['Nothing planned yet.']);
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
    expect(onOpen).toHaveBeenLastCalledWith('Send the invoice');
    act(() => words('Dentist').click());
    expect(onOpen).toHaveBeenLastCalledWith('Dentist');

    act(() => words('Lunch').focus());
    expect(document.activeElement).toBe(words('Lunch'));
    expect(onNear).toHaveBeenCalled();
    act(() => void words('Lunch').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(onOpen).toHaveBeenLastCalledWith('Lunch');
    expect(tick).not.toHaveBeenCalled();
  });

  it('opens the whole list from a line that only counts, and gives such a line nothing to tick', async () => {
    await show(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name) => task(name)));
    expect(read().at(-1)).toBe('2 more for any day');
    expect(rows().at(-1)!.querySelector('input')).toBeNull();
    act(() => words('2 more').click());
    expect(onOpen).toHaveBeenLastCalledWith(undefined);
  });

  it('has nothing to tick for tomorrow, and nowhere when the list can only be looked at', async () => {
    await show([LUNCH, DENTIST]);
    expect(list('Tomorrow').querySelector('input')).toBeNull();
    await act(async () => root!.unmount());
    document.body.innerHTML = '';
    await show([LUNCH, DENTIST], { canChange: false });
    expect(read()).toEqual(['Lunch 12:30 PM']);
    expect(document.querySelector('input')).toBeNull();
    act(() => words('Lunch').click());
    expect(onOpen).toHaveBeenLastCalledWith('Lunch');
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
