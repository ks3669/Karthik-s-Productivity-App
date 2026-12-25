// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useReminderFilters, type ReminderFilters } from './useReminderFilters';

vi.mock('../../../core/search/dejaVuStore', () => ({ listDejaVuVectors: async () => [] }));

const NOW = new Date(2026, 11, 24, 10, 0);
const reminder = (title: string, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  schedule: null,
  subReminders: [],
  ...more
});
const ALL = [
  reminder('Call the dentist', { tag: 'Urgent' }),
  reminder('Water the plants'),
  reminder('Morning walk', { completed: true }),
  // Made on a Thursday, before anybody wrote a day into such a rhythm.
  reminder('Call the club', {
    completed: true,
    createdAt: new Date(2026, 11, 3, 15).getTime(),
    schedule: { date: null, time: null, repeat: 'weekly' }
  })
];
const OPEN = ALL.filter((one) => !one.completed);
const DONE = ALL.filter((one) => one.completed);

let filters: ReminderFilters;
let root: Root;
function Page() {
  filters = useReminderFilters({
    reminders: ALL,
    activeReminders: OPEN,
    completedReminders: DONE,
    now: NOW,
    scopeId: 'guest',
    modelReadyTick: 0
  });
  return null;
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Page />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const search = (query: string) => act(() => filters.setSearchQuery(query));
const found = () => [filters.active, filters.completed].map((all) => all.map((one) => one.id));

it('finds what is done as well', () => {
  search('morning walk');
  expect(found()).toEqual([[], ['Morning walk']]);
  expect(filters.isElsewhere).toBe(false);
});

it('finds what was done today, also of a rhythm that was saved without any day', () => {
  act(() => filters.showFilter('today'));
  expect(found()[1]).toEqual(['Call the club']);
});

it('knows when a match is only outside of what is chosen', () => {
  act(() => filters.showFilter('urgent'));
  search('dentist');
  expect(found()).toEqual([['Call the dentist'], []]);
  expect(filters.isElsewhere).toBe(false);

  search('plants');
  expect(found()).toEqual([[], []]);
  expect(filters.isElsewhere).toBe(true);

  // Everywhere, with the same words.
  act(() => filters.showFilter('all'));
  expect(found()).toEqual([['Water the plants'], []]);
  expect(filters.isElsewhere).toBe(false);

  search('zebra');
  expect(filters.isElsewhere).toBe(false);
  search('');
  expect(filters.isElsewhere).toBe(false);
});
