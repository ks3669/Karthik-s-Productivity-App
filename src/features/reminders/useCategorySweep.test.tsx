// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../domain/reminders/types';
import { useCategorySweep, type CategoryModel } from './hooks/useCategorySweep';
import { useOverdueTogether } from './hooks/useOverdueTogether';

let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 11) });
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

const reminder = (id: string, more: Partial<ReminderItem> = {}): ReminderItem => ({
  id,
  title: `Task ${id}`,
  tag: 'General',
  completed: false,
  createdAt: 1,
  schedule: null,
  subReminders: [],
  ...more
});

/** A model that knows one thing: "a" is work. It writes down which accounts it has sorted. */
const makeModel = () => {
  let listener: (state: { status: string }) => void = () => {};
  let isOn = true;
  const sorted = new Set<string>();
  const model: CategoryModel = {
    isOn: () => isOn,
    watch: (next) => {
      listener = next;
      return () => {};
    },
    hasSorted: (scopeId) => sorted.has(scopeId),
    markSorted: (scopeId) => void sorted.add(scopeId),
    findUnsorted: (all) => all.filter((one) => !one.category),
    sort: vi.fn(async (candidates: ReminderItem[], shouldStop: () => boolean) => ({
      applied: candidates.filter(({ id }) => id === 'a').map(({ id }) => ({ id, category: 'work' as const })),
      unsureIds: candidates.filter(({ id }) => id !== 'a').map(({ id }) => id),
      failedAll: false,
      aborted: shouldStop()
    })),
    learnFrom: vi.fn(async () => 0)
  };
  return {
    model,
    sorted,
    turnOn: () => (isOn = true),
    turnOff: () => (isOn = false),
    becomeReady: () => listener({ status: 'ready' })
  };
};

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('sorting what has no category yet', () => {
  let shown: ReturnType<typeof useCategorySweep>;
  const apply = vi.fn();
  function Page({ model, scopeId, list }: { model: CategoryModel; scopeId: string; list: ReminderItem[] }) {
    shown = useCategorySweep(model, list, scopeId, apply);
    return null;
  }
  const show = (model: CategoryModel, scopeId: string, list: ReminderItem[]) =>
    act(() => root.render(<Page model={model} scopeId={scopeId} list={list} />));
  beforeEach(() => apply.mockClear());

  it('happens once for each account, and says how many it was sure about', async () => {
    const { model, sorted } = makeModel();
    show(model, 'guest', [reminder('a'), reminder('b'), reminder('c', { category: 'home' })]);
    await later(700);
    expect(apply).toHaveBeenCalledExactlyOnceWith([{ id: 'a', category: 'work' }]);
    expect(shown.sweepNotice).toEqual({ appliedCount: 1, unsureIds: ['b'] });
    expect(sorted.has('guest')).toBe(true);
    show(model, 'guest', [reminder('a'), reminder('new')]);
    await later(700);
    expect(model.sort).toHaveBeenCalledTimes(1);
  });

  it('waits until the model is there', async () => {
    const { model, turnOn, turnOff, becomeReady } = makeModel();
    turnOff();
    show(model, 'guest', [reminder('a')]);
    await later(2000);
    expect(model.sort).not.toHaveBeenCalled();
    expect(model.learnFrom).not.toHaveBeenCalled();
    turnOn();
    act(becomeReady);
    await later(2000);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(model.learnFrom).toHaveBeenCalledTimes(1);
  });

  it('changes nothing in the next account when somebody signs in meanwhile', async () => {
    const { model, sorted } = makeModel();
    show(model, 'guest', [reminder('a')]);
    await later(300);
    show(model, 'somebody', [reminder('x', { category: 'home' })]);
    await later(2000);
    expect(apply).not.toHaveBeenCalled();
    expect(sorted.has('guest')).toBe(false);
    expect(shown.sweepNotice).toBeNull();
  });
});

describe('all that are late together', () => {
  it('move with one press, and one press brings them back', () => {
    const snapshot = [{ id: 'late' }] as never;
    const saved = { rescheduleReminders: vi.fn(() => snapshot), undoReschedule: vi.fn() };
    let late!: ReturnType<typeof useOverdueTogether>;
    const at = (date: string) => ({ schedule: { date, time: null, repeat: 'none', weekdays: [] } }) as Partial<ReminderItem>;
    const list = [reminder('late', at('2026-12-21')), reminder('today', at('2026-12-23'))];
    function Page() {
      late = useOverdueTogether(list, saved);
      return null;
    }
    act(() => root.render(<Page />));
    expect(late.overdueIds).toEqual(['late']);
    act(() => late.moveAll('tomorrow'));
    expect(saved.rescheduleReminders).toHaveBeenCalledWith(['late'], 'tomorrow');
    expect(late.movedNotice).toEqual({ count: 1, targetLabel: 'Tomorrow' });
    act(() => late.undoMoved());
    expect(saved.undoReschedule).toHaveBeenCalledWith(snapshot);
    expect(late.movedNotice).toBeNull();
  });
});
