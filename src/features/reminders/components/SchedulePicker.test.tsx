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

describe('the date and time picker, on a reminder whose day of the month "Next" kept', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const onChange = vi.fn<(next: ReminderSchedule) => void>();

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('React', React);
    onChange.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () =>
      root.render(<SchedulePicker value={kept} onChange={onChange} onClear={() => {}} onClose={() => {}} />)
    );
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const click = async (target: Element | null | undefined) => {
    expect(target).toBeTruthy();
    await act(async () => (target as HTMLElement).click());
    expect(onChange).toHaveBeenCalledTimes(1);
    return onChange.mock.calls[0][0];
  };
  const buttonNamed = (text: string) =>
    [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === text);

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
