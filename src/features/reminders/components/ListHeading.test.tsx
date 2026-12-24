// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import { ListHeading } from './ListHeading';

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

const ENERGY = { windowLabel: 'Morning', topLabels: ['Work', 'Calls'], sampleCount: 14, matchedIds: new Set(['a']) };
const show = (more: Partial<ReminderFilters>, onDoTogether = vi.fn()) => {
  const filters = { active: [], batches: [], energyMatches: null, selectedBatchId: null, ...more } as unknown as ReminderFilters;
  act(() => root.render(<ListHeading filters={filters} onDoTogether={onDoTogether} />));
  return onDoTogether;
};

describe('the words above a list that the app put together', () => {
  it('say out loud what the choice by energy rests on', () => {
    show({ energyMatches: ENERGY } as Partial<ReminderFilters>);
    expect(box.querySelector('h2')?.textContent).toBe('Match my energy');
    // A screen reader hears this one by itself, also when the keyboard is still on the filter.
    expect(box.querySelector('[role="status"]')?.textContent).toBe(
      'Your Morning sweet spot: Work & Calls (based on 14 completed tasks)'
    );
  });

  it('name what goes together, and offer to do it now', () => {
    const batches = [{ id: 'bank', label: 'Bank & Bills' }] as ReminderFilters['batches'];
    const active = [{ id: 'rent' }, { id: 'power' }] as ReminderFilters['active'];
    const onDoTogether = show({ batches, active, energyMatches: ENERGY, selectedBatchId: 'bank' } as Partial<ReminderFilters>);
    expect(box.textContent).toBe('Bank & BillsDo these now');
    act(() => box.querySelector('button')!.click());
    expect(onDoTogether).toHaveBeenCalledExactlyOnceWith(['rent', 'power']);
  });
});
