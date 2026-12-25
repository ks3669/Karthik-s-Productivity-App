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

const show = (binCount: number, onOpenBin = vi.fn()) => {
  act(() =>
    root.render(
      <RemindersHeader
        filters={{ canSearch: false } as ReminderFilters}
        displayMode="list"
        onDisplayMode={vi.fn()}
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
