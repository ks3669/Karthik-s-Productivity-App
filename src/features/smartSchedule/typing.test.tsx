// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SmartScheduleChip } from './SmartScheduleChip';
import { enableLocalMl, predictLocalSchedule } from './registry';
import { getCachedLocalEmbedding } from './engines/bgeEngine';
import { listPersonalMemories } from './memory/personalMemory';
import type { LocalSchedulePrediction } from './types';

vi.mock('./registry', () => ({
  enableLocalMl: vi.fn(),
  isLocalMlEnabled: () => true,
  subscribeBgeState: () => () => {},
  predictLocalSchedule: vi.fn()
}));

vi.mock('./engines/bgeEngine', () => ({
  getCachedLocalEmbedding: vi.fn(() => null)
}));

vi.mock('./memory/personalMemory', async () => {
  const actual = await vi.importActual<typeof import('./memory/personalMemory')>('./memory/personalMemory');
  return {
    ...actual,
    listPersonalMemories: vi.fn(async () => [])
  };
});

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
  vi.mocked(getCachedLocalEmbedding).mockReturnValue(null);
  vi.mocked(listPersonalMemories).mockResolvedValue([]);
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('debounces typing and never suggests a default date/time on generic reminders', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  type('Buy');
  type('Buy groceries');
  await settle();
  expect(predictLocalSchedule).toHaveBeenCalledTimes(1);
  expect(host.textContent).not.toContain('Schedule for');
  expect(host.textContent).toContain('Errands');
  act(() => host.querySelector<HTMLButtonElement>('.smart-sched-apply-btn')!.click());
  expect(apply).toHaveBeenCalledWith({ category: 'errands' });
  type('Clean kitchen');
  expect(host.textContent).not.toContain('Errands');
});

it('shows a live stripped-title preview for explicit date and time phrases', async () => {
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0));
  type('Call dentist tomorrow 3pm');
  expect(host.textContent).toContain('Will save as:');
  expect(host.textContent).toContain('Call dentist');
  expect(host.textContent).toContain('Tomorrow · 3:00 PM');
});

const starred = () => [...host.querySelectorAll('.ai')].map((one) => one.textContent);
it('has the stars on what a model decided: the category, and never the day, which fixed rules read', async () => {
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0));
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  type('Return the parcel tomorrow 3pm');
  // The rules answer at once, the model a moment later.
  expect(host.textContent).toContain('Tomorrow · 3:00 PM');
  expect(starred()).toEqual([]);
  await settle();
  expect(host.textContent).toContain('Tomorrow · 3:00 PM · Errands');
  expect(starred()).toEqual(['Errands']);
});

it('stays silent when a generic reminder only has a confident ML day prediction', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue({
    category: { label: 'errands', confident: false, confidence: 0.45 },
    day: { label: 'weekend', confident: true, confidence: 0.85 }
  } as LocalSchedulePrediction);
  type('Sort things out later');
  await settle();
  expect(host.textContent).toBe('');
});

it('ignores old results after the user edits a title', async () => {
  let finish!: (p: LocalSchedulePrediction) => void;
  vi.mocked(predictLocalSchedule).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  type('Buy groceries');
  await settle();
  type('Submit assignment tomorrow at 5pm');
  await act(async () => finish(prediction));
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

it('overrides V2 category with Learned locally badge from personal memory', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  vi.mocked(getCachedLocalEmbedding).mockReturnValue(Float32Array.from([1, 0, 0]));
  vi.mocked(listPersonalMemories).mockResolvedValue([
    {
      key: 'guest::h1',
      scopeId: 'guest',
      textHash: 'h1',
      vector: Float32Array.from([0.96, 0.28, 0]),
      category: 'health',
      action: 'corrected',
      updatedAt: Date.now()
    }
  ]);
  type('Pick up eczema cream');
  await settle();
  expect(host.textContent).toContain('Health');
  expect(host.textContent).toContain('Learned locally');
  expect(host.textContent).not.toContain('Errands');
  expect(starred()).toEqual(['Health']);
});

it('suppresses rejected category suggestions from personal memory', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  vi.mocked(getCachedLocalEmbedding).mockReturnValue(Float32Array.from([1, 0, 0]));
  vi.mocked(listPersonalMemories).mockResolvedValue([
    {
      key: 'guest::h2',
      scopeId: 'guest',
      textHash: 'h2',
      vector: Float32Array.from([0.96, 0.28, 0]),
      category: 'errands',
      action: 'removed',
      updatedAt: Date.now()
    }
  ]);
  type('Pick up parcel');
  await settle();
  expect(host.textContent).toBe('');
});
