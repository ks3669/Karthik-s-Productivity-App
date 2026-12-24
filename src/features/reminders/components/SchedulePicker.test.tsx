// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { occursOnDate } from '../../../domain/reminders/occurrence';
import type { ReminderSchedule } from '../../../domain/reminders/types';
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

const show = (value: ReminderSchedule | null, opensWith?: 'calendar') =>
  act(async () =>
    root.render(
      <SchedulePicker value={value} onChange={onChange} onClear={onClear} onClose={onClose} opensWith={opensWith} />
    )
  );
const press = async (target: Element | null | undefined) => {
  expect(target).toBeTruthy();
  await act(async () => (target as HTMLElement).click());
};
const buttonNamed = (text: string) =>
  [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === text);
const words = () => [...container.querySelectorAll('.when-words > button')].map((word) => word.textContent);
const lit = () => container.querySelector('.when-words > [aria-pressed="true"]')?.textContent;
const calendar = () => container.querySelector('.sched-cal');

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
    const next = await click(buttonNamed('9:00 AM'));
    expect(next).toStrictEqual({ ...kept, time: '09:00' });
    expect(occursOnDate(next, new Date(2027, 2, 31))).toBe(true);
    expect(occursOnDate(next, new Date(2027, 2, 28))).toBe(false);
  });

  it('follows the new day when another day is picked', async () => {
    const next = await click(container.querySelector('button[aria-label="2027-02-15"]'));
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
    expect(document.activeElement?.getAttribute('aria-label')).toBe('2026-12-24');
    for (const call of [onChange, onClear, onClose]) expect(call).not.toHaveBeenCalled();
  });

  it('stays open after every press, and shows the month of the day that was chosen in words', async () => {
    await show(once('2027-03-05'));
    await press(buttonNamed('Choose a date'));
    const month = () => container.querySelector<HTMLSelectElement>('[aria-label="Select month"]')!.selectedOptions[0].text;
    expect(month()).toBe('March');
    await press(buttonNamed('Monday'));
    expect(onChange).toHaveBeenLastCalledWith(once('2026-12-28'));
    await show(once('2026-12-28'));
    expect(month()).toBe('December');
    expect(lit()).toBe('Monday');
    await press(buttonNamed('Any day'));
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('is there at once where somebody wants a date', async () => {
    await show(null, 'calendar');
    expect(calendar()).toBeTruthy();
    expect(buttonNamed('Choose a date')).toBeUndefined();
    expect(lit()).toBe('Any day');
  });
});
