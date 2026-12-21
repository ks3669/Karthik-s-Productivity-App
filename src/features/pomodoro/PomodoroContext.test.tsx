// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { PomodoroProvider, usePomodoroContext } from './PomodoroContext';

vi.mock('../../core/storage/localStore', () => ({
  localStore: {
    get: async () => ({}),
    set: vi.fn((key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value)))
  }
}));
vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('./utils/sound', () => ({ playCompletionChime: vi.fn() }));

let timer: ReturnType<typeof usePomodoroContext>;
let root: ReturnType<typeof createRoot>;
function Display() {
  timer = usePomodoroContext();
  return null;
}
const writes = () => vi.mocked(localStore.set).mock.calls.filter(([key]) => key === STORAGE_KEYS.POMODORO_STATE);
async function mount() {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<PomodoroProvider><Display /></PomodoroProvider>));
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('restores from the deadline and saves paused seconds without per-tick writes', async () => {
  await mount();
  act(() => timer.toggleStartPause());
  act(() => { vi.advanceTimersByTime(10500); });
  expect(timer.remainingSeconds).toBe(1490);
  expect(writes()).toHaveLength(1);
  act(() => root.unmount());
  vi.advanceTimersByTime(5000);
  await mount();
  expect(timer.remainingSeconds).toBe(1485);
  act(() => { vi.advanceTimersByTime(500); });
  expect(timer.remainingSeconds).toBe(1484);
  act(() => timer.toggleStartPause());
  expect(writes()).toHaveLength(2);
  expect(writes()[1][1]).toMatchObject({ remainingSeconds: 1484, isRunning: false, endTime: null });
  act(() => { vi.advanceTimersByTime(3000); });
  expect(timer.remainingSeconds).toBe(1484);
  act(() => timer.resetTimer());
  expect(timer.remainingSeconds).toBe(1500);
});

it('saves a full focus interval only at start and completion and advances exactly once', async () => {
  await mount();
  act(() => timer.toggleStartPause());
  for (let i = 0; i < 25; i++) {
    await act(async () => { vi.advanceTimersByTime(60000); });
  }
  expect(timer.currentMode).toBe('short');
  expect(timer.completedFocusSessions).toBe(1);
  expect(writes()).toHaveLength(2);
});
