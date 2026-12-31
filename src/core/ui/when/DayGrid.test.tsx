// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderSchedule } from '../../../domain/reminders/types';
import { DayGrid } from './DayGrid';

const NOW = new Date(2026, 11, 30, 19, 4);
let root: Root;
let host: HTMLElement;
const onChange = vi.fn<(next: ReminderSchedule) => void>();
const show = (more: { month?: string; isAsking?: boolean }) =>
  act(async () => root.render(<DayGrid key={more.month} value={null} now={NOW} onChange={onChange} {...more} />));
const name = () => host.querySelector('.when-name')!.textContent;
const entry = () => [...host.querySelectorAll<HTMLElement>('.when-day')].filter((day) => day.tabIndex === 0).map((day) => day.dataset.date);
const first = () => host.querySelector<HTMLElement>('[data-first-answer]')?.dataset.date;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('begins with this week, and with the month that somebody named when it is a later one', async () => {
  await show({});
  expect([name(), entry(), first()]).toEqual(['December to February', ['2026-12-30'], undefined]);
  await show({ month: '2027-01', isAsking: true });
  expect([name(), entry(), first()]).toEqual(['January 2027', ['2027-01-01'], '2027-01-01']);
  await show({ month: '2027-04', isAsking: true });
  expect([name(), entry(), first()]).toEqual(['April 2027', ['2027-04-01'], '2027-04-01']);
  // Most of this month is over.
  await show({ month: '2026-12', isAsking: true });
  expect([name(), entry(), first()]).toEqual(['December to February', ['2026-12-30'], '2026-12-30']);
});
