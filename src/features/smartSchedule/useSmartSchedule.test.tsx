// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetActivePredictorCache, setActivePredictorOverride } from './registry';
import type { LocalSchedulePrediction } from './types';
import { useSmartSchedule, type SmartScheduleState } from './useSmartSchedule';

let root: Root;
let now: SmartScheduleState;
let answer: { yes: (value: LocalSchedulePrediction) => void; no: (reason: Error) => void };

function Line({ title }: { title: string }) {
  now = useSmartSchedule(title, true);
  return null;
}
const type = (title: string) => act(() => root.render(<Line title={title} />));
const think = () => act(() => vi.advanceTimersByTimeAsync(300));
const guess = { category: { label: 'finance', confidence: 0.9, confident: true } } as LocalSchedulePrediction;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  setActivePredictorOverride({
    id: 'made up', engine: 'made up',
    predict: () => new Promise((yes, no) => { answer = { yes, no }; })
  });
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  setActivePredictorOverride(null);
  resetActivePredictorCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(['File the taxes', 'File the taxes tomorrow 3pm'])('says that it is still thinking about "%s", until there is an answer', async title => {
  type('');
  expect(now.isGuessing).toBe(false);
  type(title);
  expect(now.isGuessing).toBe(true);
  await think();
  expect(now.isGuessing).toBe(true);
  await act(async () => answer.yes(guess));
  expect(now).toMatchObject({ isGuessing: false, status: 'ready', suggestion: { category: 'finance' } });
  type(`${title} again`);
  expect(now.isGuessing).toBe(true);
});

it.each(['File the taxes', 'File the taxes tomorrow 3pm'])('has stopped thinking about "%s" when the model fails', async title => {
  type(title);
  await think();
  await act(async () => answer.no(new Error('no model')));
  expect(now.isGuessing).toBe(false);
  expect(now.suggestion?.category ?? null).toBeNull();
});

it('does not think when the model is off', () => {
  setActivePredictorOverride(null);
  type('File the taxes');
  expect(now).toMatchObject({ isGuessing: false, status: 'needs-opt-in' });
});
