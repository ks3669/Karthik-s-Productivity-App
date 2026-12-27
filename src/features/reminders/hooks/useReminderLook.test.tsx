// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useReminderLook } from './useReminderLook';

const hasRoom = vi.hoisted(() => ({ now: true }));
vi.mock('../../../core/ui/useTwoPages', () => ({ useTwoPages: () => hasRoom.now }));

let root: Root;
let view: ReturnType<typeof useReminderLook>;
type Filters = Parameters<typeof useReminderLook>[1];
function Page({ filters }: { filters: Filters }) {
  view = useReminderLook({ current: null }, filters);
  return null;
}
const NOTHING_CHOSEN: Filters = { filter: 'all', sort: 'day' };
const open = (filters = NOTHING_CHOSEN) => act(() => root.render(<Page filters={filters} />));
const openAgain = () => {
  act(() => root.unmount());
  root = createRoot(document.createElement('div'));
  open();
};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  hasRoom.now = true;
  window.localStorage.clear();
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it('begins with the plain list, and remembers the split screen on this device until the list is chosen again', () => {
  open();
  expect(view.look).toBe('list');
  act(() => view.show('split'));
  expect(view.look).toBe('split');
  act(() => view.show('agenda'));
  expect(view.look).toBe('agenda');
  openAgain();
  expect(view.look).toBe('split');
  act(() => view.show('list'));
  openAgain();
  expect(view.look).toBe('list');
});

it('shows the plain list in a small window, and the split screen again once there is room', () => {
  open();
  act(() => view.show('split'));
  hasRoom.now = false;
  open();
  expect(view.look).toBe('list');
  hasRoom.now = true;
  open();
  expect(view.look).toBe('split');
});

it('keeps the filters away from the plain list until somebody wants them or has chosen something', () => {
  open();
  expect(view.showsFilters).toBe(false);
  act(() => view.filterChoice!.open(true));
  expect(view.showsFilters).toBe(true);
  act(() => view.filterChoice!.open(false));
  open({ filter: 'urgent', sort: 'day' });
  expect(view.showsFilters).toBe(true);
  expect(view.filterChoice).toBeUndefined();
  open({ filter: 'all', sort: 'category' });
  expect(view.showsFilters).toBe(true);
  open();
  expect(view.showsFilters).toBe(false);
  act(() => view.show('split'));
  expect(view.showsFilters).toBe(true);
});
