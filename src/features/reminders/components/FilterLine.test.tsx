// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchCluster } from '../../../domain/reminders/batchMode';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import { FilterLine } from './FilterLine';

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

const group = (label: string, count: number, kind: BatchCluster['kind']): BatchCluster => ({
  id: label,
  label,
  count,
  kind,
  matchedIds: new Set()
});
const GROUPS = [
  group('Finance', 9, 'category'),
  group('Quick Calls', 6, 'place'),
  group('Bank & Bills', 5, 'place'),
  group('Similar: Book', 2, 'fuzzy')
];

const show = (more: Partial<ReminderFilters> = {}, onForgetOrder?: () => void) => {
  const filters = {
    filter: 'all',
    sort: 'day',
    category: null,
    categoryCounts: new Map([['finance', 3], [null, 2]]),
    openCount: 12,
    energyMatches: null,
    batches: [],
    selectedBatchId: null,
    showFilter: vi.fn(),
    showBatch: vi.fn(),
    showCategory: vi.fn(),
    sortBy: vi.fn(),
    dismissBatches: vi.fn(),
    ...more
  } as unknown as ReminderFilters;
  act(() => root.render(<FilterLine filters={filters} onForgetOrder={onForgetOrder} />));
  return filters;
};
const words = (within = '') => [...box.querySelectorAll(`${within} button`)].map((one) => one.textContent);
const press = (name: string) =>
  act(() => [...box.querySelectorAll('button')].find((one) => one.textContent === name)!.click());

describe('the line of filters', () => {
  it('shows what can be chosen, and which one is', () => {
    const { showFilter } = show({ filter: 'urgent' });
    expect(words('[role=tablist]')).toEqual(['All', 'Today', 'Urgent', 'Scheduled']);
    expect(box.querySelector('[aria-selected=true]')?.textContent).toBe('Urgent');
    press('Today');
    expect(showFilter).toHaveBeenCalledWith('today');
  });

  it('has "Match my energy" as one more word, only when something fits', () => {
    const energy = { matchedIds: new Set(['a']), windowLabel: 'morning', topLabels: ['Work'], sampleCount: 8 };
    show({ energyMatches: energy as never });
    expect(words('[role=tablist]')).toContain('Match my energy');
    expect(box.querySelector('[title="Your morning sweet spot: Work"]')?.textContent).toBe('Match my energy');
    show({ energyMatches: { ...energy, matchedIds: new Set() } as never });
    expect(words('[role=tablist]')).not.toContain('Match my energy');
  });

  it('shows a category alone as one more word, and a press on it shows everything again', () => {
    const { showFilter } = show({ filter: 'category', category: 'finance', batches: GROUPS });
    expect(words('[role=tablist]').at(-1)).toBe('Finance');
    expect(box.querySelector('[role=region]')).toBeNull();
    press('Finance');
    expect(showFilter).toHaveBeenCalledWith('all');
  });

  it('keeps two groups in the line, what one can do before a category, and the others behind "more"', () => {
    const { showBatch } = show({ batches: GROUPS });
    expect(words('[role=region]')).toEqual(['6 Quick Calls', '5 Bank & Bills', '2 more', '']);
    press('2 more');
    expect(words('.menu')).toEqual(['Similar: Book2', 'Finance9']);
    press('Finance9');
    expect(showBatch).toHaveBeenCalledWith('Finance');
    expect(box.querySelector('.menu')).toBeNull();
  });

  it('has the stars only on a group that the model found by meaning', () => {
    const starred = (within: string) =>
      [...box.querySelectorAll(`${within} button`)].filter((one) => one.querySelector('.ai-stars')).map((one) => one.textContent);
    show({ batches: GROUPS });
    expect(box.querySelector('.ai-stars')).toBeNull();
    show({ batches: [group('Similar: Visa', 2, 'semantic'), ...GROUPS, group('Similar: Garden', 3, 'semantic')] });
    expect(starred('[role=region]')).toEqual(['2 Similar: Visa']);
    press('4 more');
    expect(starred('.menu')).toEqual(['Similar: Garden3']);
  });

  it('shows the chosen group in the line, wherever it was, and lets go of it with a second press', () => {
    const { showFilter } = show({ batches: GROUPS, filter: 'batch', selectedBatchId: 'Finance' });
    expect(words('[role=region]')).toEqual(['6 Quick Calls', '5 Bank & Bills', '9 Finance', '1 more', '']);
    press('9 Finance');
    expect(showFilter).toHaveBeenCalledWith('all');
  });

  it('sorts by day or by category, and shows how many each category has', () => {
    const { sortBy, showCategory } = show();
    press('Sort');
    expect(words('.menu').slice(0, 4)).toEqual(['All, by day12', 'All, by category', 'Work', 'Finance3']);
    expect(words('.menu').at(-1)).toBe('No category2');
    press('All, by category');
    expect(sortBy).toHaveBeenCalledWith('category');
    press('Sort');
    press('No category2');
    expect(showCategory).toHaveBeenCalledWith(null);
  });

  it('offers to forget the own order only when there is one', () => {
    show();
    press('Sort');
    expect(words('.menu')).not.toContain('Forget my own order');
    const forget = vi.fn();
    show({}, forget);
    press('Forget my own order');
    expect(forget).toHaveBeenCalledOnce();
    expect(box.querySelector('.menu')).toBeNull();
  });

  it('takes the keyboard when what was pressed is gone, but never by itself', () => {
    show();
    show({ openCount: 11 });
    expect(document.activeElement).toBe(document.body);
    show({ filter: 'today' });
    expect(document.activeElement?.textContent).toBe('Today');
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    show({ filter: 'urgent' });
    expect(document.activeElement).toBe(field);
    field.remove();
  });
});
