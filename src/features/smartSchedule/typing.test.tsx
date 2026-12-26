// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SuggestionLine } from './SuggestionLine';
import { enableLocalMl, predictLocalSchedule } from './registry';
import { getCachedLocalEmbedding } from './engines/bgeEngine';
import { listPersonalMemories } from './memory/personalMemory';
import type { useDejaVuMatches } from './memory/useDejaVuMatches';
import type { LocalSchedulePrediction } from './types';

vi.mock('./registry', () => ({
  loadActivePredictor: vi.fn(async () => {}),
  enableLocalMl: vi.fn(),
  isLocalMlEnabled: () => true,
  subscribeBgeState: () => () => {},
  predictLocalSchedule: vi.fn()
}));

vi.mock('./engines/bgeEngine', () => ({
  getCachedLocalEmbedding: vi.fn(() => null)
}));

let alike: ReturnType<typeof useDejaVuMatches>;
vi.mock('./memory/useDejaVuMatches', () => ({ useDejaVuMatches: () => alike }));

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
const take = vi.fn();
const type = (title: string) => act(() => root.render(
  <SuggestionLine title={title} reminders={[]} schedule={null} category={null} onTakeCategory={take} />
));
const press = (name: string) =>
  [...host.querySelectorAll('button')].find((button) => button.textContent === name)!.click();
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(250); });
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  alike = { matches: [], answered: true };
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
  act(() => press('Apply'));
  expect(take).toHaveBeenCalledWith('errands');
  type('Clean kitchen');
  expect(host.textContent).not.toContain('Errands');
});

it('says nothing about words that are gone, not even for a moment', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  type('Buy groceries');
  await settle();
  expect(host.textContent).toContain('Errands');
  type('');
  expect(host.textContent).toBe('');
});

it('gives the similar ones their chance again after each letter, although the category stays', async () => {
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  type('Buy groceries');
  // Somebody stops to think, and then types on.
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(host.textContent).toContain('Errands might fit');
  alike = { matches: [], answered: false };
  type('Buy groceries today');
  await settle();
  expect(host.textContent).toBe('');
  alike = { matches: [{ kind: 'reminder', itemId: 'r1', title: 'Get food', score: 0.9 }], answered: true };
  type('Buy groceries today');
  expect(host.textContent).toContain('Similar task: Get food');
});

it('leaves the day to the line to add, which says it at once', async () => {
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0));
  vi.mocked(predictLocalSchedule).mockResolvedValue({
    category: { label: 'health', confident: false, confidence: 0.4 }
  } as LocalSchedulePrediction);
  type('Call dentist tomorrow 3pm');
  expect(host.textContent).toBe('');
  await settle();
  expect(host.textContent).toBe('');
});

const starred = () => [...host.querySelectorAll('.ai')].map((one) => one.textContent);
it('has the stars on what a model decided: the category, and never the day, which fixed rules read', async () => {
  vi.setSystemTime(new Date(2026, 11, 22, 10, 0));
  vi.mocked(predictLocalSchedule).mockResolvedValue(prediction);
  type('Return the parcel tomorrow 3pm');
  expect(starred()).toEqual([]);
  await settle();
  expect(host.textContent).toContain('Errands might fit');
  expect(host.textContent).not.toMatch(/tomorrow|3:00/i);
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
  vi.mocked(predictLocalSchedule)
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({ category: { label: 'study', confident: true, confidence: 0.9 } } as LocalSchedulePrediction);
  type('Buy groceries');
  await settle();
  type('Submit assignment tomorrow at 5pm');
  await act(async () => finish(prediction));
  expect(host.textContent).not.toContain('Errands');
  await settle();
  expect(host.textContent).toContain('Study');
  expect(host.textContent).not.toContain('Errands');
});

it('offers manual recovery after a failed prediction and retries the current title', async () => {
  vi.mocked(predictLocalSchedule).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(prediction);
  vi.mocked(enableLocalMl).mockResolvedValue();
  type('Buy groceries');
  await settle();
  expect(host.textContent).toContain('Retry');
  await act(async () => press('Retry'));
  await settle();
  expect(host.textContent).toContain('Errands');
});

it('takes the category somebody chose for the same kind of thing before, and says so', async () => {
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
  expect(host.textContent).toContain('Health, as you chose before');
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
