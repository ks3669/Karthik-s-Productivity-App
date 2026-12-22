// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SmartScheduleChip } from './SmartScheduleChip';
import { categoryCue } from './categoryCue';
import { enableLocalMl, predictLocalSchedule } from './registry';
import type { LocalSchedulePrediction } from './types';

vi.mock('./registry', () => ({
  enableLocalMl: vi.fn(),
  isLocalMlEnabled: () => true,
  subscribeBgeState: () => () => {},
  predictLocalSchedule: vi.fn()
}));

const prediction = {
  category: { label: 'errands', confident: true, confidence: 0.9 },
  day: { label: 'weekday', confident: true, confidence: 0.8 }
} as LocalSchedulePrediction;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const apply = vi.fn();
const type = (title: string) => act(() => root.render(
  <SmartScheduleChip title={title} currentSchedule={null} onApply={apply} />
));
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(250); });
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('recognizes clear categories without overriding unrelated or conflicting text', () => {
  expect(categoryCue('Pay my electricity bill')).toBe('finance');
  expect(categoryCue('Prepare for history quiz')).toBe('study');
  expect(categoryCue('Review class notes')).toBe('study');
  expect(categoryCue('Discuss the bill with Congress')).toBeNull();
  expect(categoryCue('Pay rent and study for exam')).toBeNull();
});

it('debounces typing and never bundles an inferred day with a category', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  type('Buy');
  type('Buy groceries');
  await settle();
  expect(predictLocalSchedule).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain('Schedule for');
  act(() => host.querySelector<HTMLButtonElement>('.smart-sched-apply-btn')!.click());
  expect(apply).toHaveBeenCalledWith({ category: 'errands' });
  type('Clean kitchen');
  expect(host.textContent).not.toContain('Errands');
});

it('ignores old results after the user edits a title', async () => {
  let finish!: (p: LocalSchedulePrediction) => void;
  vi.mocked(predictLocalSchedule).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  type('Buy groceries');
  await settle();
  type('Submit assignment tomorrow at 5pm');
  await act(async () => finish(prediction));
  expect(host.textContent).toContain('Study');
  expect(host.textContent).toContain('5:00 PM');
  expect(host.textContent).not.toContain('Errands');
});

it('offers manual recovery after a failed prediction and retries the current title', async () => {
  vi.mocked(predictLocalSchedule).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(prediction);
  vi.mocked(enableLocalMl).mockResolvedValue();
  type('Buy groceries');
  await settle();
  expect(host.textContent).toContain('Retry');
  await act(async () => host.querySelector<HTMLButtonElement>('.smart-sched-apply-btn')!.click());
  await settle();
  expect(host.textContent).toContain('Errands');
});
