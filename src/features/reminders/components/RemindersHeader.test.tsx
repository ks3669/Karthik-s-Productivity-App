// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import { RemindersHeader } from './RemindersHeader';

vi.mock('./ReminderAlertsContext', () => ({ useReminderAlerts: () => ({ alertsEnabled: true }) }));
vi.mock('./AlertsControls', () => ({ AlertsControls: () => null, DesktopAlertsHelp: () => null }));
vi.mock('../../../core/export/ExportChoices', () => ({ ExportChoices: () => null }));

let root: Root;
let box: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

type View = Parameters<typeof RemindersHeader>[0]['view'];
const show = (binCount: number, onOpenBin = vi.fn(), view: Partial<View> = {}) => {
  act(() =>
    root.render(
      <RemindersHeader
        filters={{ canSearch: false } as ReminderFilters}
        view={{ look: 'list', canSplit: false, show: vi.fn(), filterChoice: undefined, ...view }}
        activeCount={300}
        doneCount={2}
        alertsHelpOpen={false}
        onAlertsHelp={vi.fn()}
        mirrorOpen={false}
        onMirror={vi.fn()}
        binCount={binCount}
        onOpenBin={onOpenBin}
      />
    )
  );
  return onOpenBin;
};
const bin = () => [...box.querySelectorAll('button')].find((one) => one.textContent?.startsWith('Recycle Bin'));

it('leads to the Recycle Bin from the menu, however long the list is', () => {
  const onOpenBin = show(3);
  expect(bin()).toBeUndefined();
  act(() => box.querySelector<HTMLElement>('[aria-label="More"]')!.click());
  expect(bin()?.textContent).toBe('Recycle Bin3');
  act(() => bin()!.click());
  expect(onOpenBin).toHaveBeenCalledOnce();
  expect(bin()).toBeUndefined();

  show(0);
  act(() => box.querySelector<HTMLElement>('[aria-label="More"]')!.click());
  expect(bin()?.textContent).toBe('Recycle Bin');
});

const signs = () => [...box.querySelectorAll('[aria-label="Reminders layout"] > button')].map((one) => one.getAttribute('aria-label'));

it('offers the split screen only where the window has room for it', () => {
  show(0);
  expect(signs()).toEqual(['List', 'Calendar']);
  const choose = vi.fn();
  show(0, undefined, { canSplit: true, look: 'split', show: choose });
  expect(signs()).toEqual(['List', 'Split screen', 'Calendar']);
  expect(box.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Split screen');
  act(() => box.querySelector<HTMLElement>('[aria-label="List"]')!.click());
  expect(choose).toHaveBeenCalledWith('list');
});

it('has the filters in its menu, but not where they always stand above the list', () => {
  const open = vi.fn();
  const entry = () => [...box.querySelectorAll('button')].find((one) => one.textContent === 'Filter and sort');
  show(0, undefined, { filterChoice: { isOpen: false, open } });
  act(() => box.querySelector<HTMLElement>('[aria-label="More"]')!.click());
  act(() => entry()!.click());
  expect(open).toHaveBeenCalledWith(true);
  show(0);
  act(() => box.querySelector<HTMLElement>('[aria-label="More"]')!.click());
  expect(entry()).toBeUndefined();
});
