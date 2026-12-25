// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useOwnOrder } from './useOwnOrder';

let page: ReturnType<typeof useOwnOrder>;
let root: Root;

const at = (id: string, date: string, time: string): ReminderItem => ({
  id,
  title: id,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule: { date, time, repeat: 'none' }
});
const REMINDERS = [
  at('a', '2026-12-23', '10:00'),
  at('b', '2026-12-23', '15:00'),
  at('c', '2026-12-24', '10:00'),
  at('d', '2026-12-24', '15:00')
];

function Page({ day }: { day: number }) {
  page = useOwnOrder(REMINDERS, new Date(2026, 11, day, 9, 40));
  return null;
}
const open = () => {
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Page day={23} />));
};
const leave = () => act(() => root.unmount());

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => {
  leave();
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
});

it('keeps the order after a visit to another page, but not for the next account', () => {
  setActiveUserScopeId('made-up-1');
  open();
  expect(page.ownOrder).toEqual({});
  act(() => page.giveOrder({ today: ['b', 'a'] }));
  expect(page).toMatchObject({ ownOrder: { today: ['b', 'a'] }, isInOwnOrder: true });

  leave();
  open();
  expect(page.ownOrder).toEqual({ today: ['b', 'a'] });

  act(() => setActiveUserScopeId('made-up-2'));
  expect(page).toMatchObject({ ownOrder: {}, isInOwnOrder: false });
});

it('goes on with the order of tomorrow when the page stays open over midnight', () => {
  open();
  act(() => page.giveOrder({ today: ['b', 'a'], 'day:2026-12-24': ['d', 'c'] }));
  act(() => root.render(<Page day={24} />));
  expect(page.ownOrder).toEqual({ today: ['d', 'c'] });
  act(() => page.giveOrder({}));
});
