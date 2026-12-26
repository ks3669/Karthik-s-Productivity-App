// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { putAccountValue } from '../../core/storage/accountStore';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson, getPrivateAccountId, getScopedStorageKey, setActiveUserScopeId } from '../../core/storage/scope';
import { PomodoroProvider, usePomodoroContext } from './PomodoroContext';

vi.mock('../../core/storage/localStore', () => ({
  localStore: {
    get: async (key: string, fallback: unknown) => getLocalStorageJson(key, fallback),
    set: vi.fn((key: string, value: unknown) => save(key, value))
  }
}));
vi.mock('../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('./utils/sound', () => ({ playCompletionChime: vi.fn() }));
const sound = vi.hoisted(() => ({ plays: 'off' }));
vi.mock('./utils/ambient', () => ({ getAmbientSound: () => sound.plays, setAmbientSound: (mode: string) => void (sound.plays = mode) }));

/** Saves where the app does: in memory for a cloud account, otherwise in this browser. */
function save(key: string, value: unknown) {
  const uid = getPrivateAccountId(key);
  if (uid) putAccountValue(uid, key, value);
  else localStorage.setItem(getScopedStorageKey(key), JSON.stringify(value));
}
function turnCloud(cloud: string) {
  if (cloud !== 'on') return;
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
}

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
  setActiveUserScopeId(null);
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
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

/** What another tab of the same account does: change storage, then tell this tab. */
async function fromOtherTab(change: object, tell = true) {
  save(STORAGE_KEYS.POMODORO_STATE, { ...getLocalStorageJson(STORAGE_KEYS.POMODORO_STATE, {}), ...change });
  if (tell) await act(async () => { window.dispatchEvent(new Event('playground:storage-scope-changed')); });
}

it.each(['off', 'on'])('stops when the same account pauses in another tab, with cloud sync %s', async (cloud) => {
  turnCloud(cloud);
  setActiveUserScopeId('synthetic');
  await mount();
  act(() => timer.toggleStartPause());
  await fromOtherTab({ isRunning: false, endTime: null, remainingSeconds: 1200 });
  expect(timer.isRunning).toBe(false);
  expect(timer.remainingSeconds).toBe(1200);
  await act(async () => { vi.advanceTimersByTime(30 * 60000); });
  expect(timer.completedFocusSessions).toBe(0);
  expect(writes()).toHaveLength(1);
});

it.each(['off', 'on'])('counts a session once when another tab finished it first, with cloud sync %s', async (cloud) => {
  turnCloud(cloud);
  setActiveUserScopeId('synthetic');
  await mount();
  act(() => timer.toggleStartPause());
  await fromOtherTab({ isRunning: false, endTime: null, currentMode: 'short', remainingSeconds: 300, completedFocusSessions: 1 }, false);
  for (let i = 0; i < 26; i++) await act(async () => { vi.advanceTimersByTime(60000); });
  expect(timer.currentMode).toBe('short');
  expect(timer.completedFocusSessions).toBe(1);
  expect(getLocalStorageJson(STORAGE_KEYS.POMODORO_HISTORY, null)).toBeNull();
});

it('still saves the first change after a refresh that changed nothing', async () => {
  await mount();
  await act(async () => { window.dispatchEvent(new Event('playground:storage-scope-changed')); });
  act(() => timer.toggleStartPause());
  expect(writes()).toHaveLength(1);
});

const STATE = STORAGE_KEYS.POMODORO_STATE;
const HISTORY = STORAGE_KEYS.POMODORO_HISTORY;
const changed = () => act(async () => void window.dispatchEvent(new Event('playground:storage-scope-changed')));
const minutes = async (count: number) => {
  for (let i = 0; i < count; i++) await act(async () => { vi.advanceTimersByTime(60000); });
};
const start = (words: string) => {
  act(() => timer.setTaskLabel(words));
  act(() => timer.toggleStartPause());
};

it.each(['off', 'on'])('keeps out of the workspace of the next person while that opens, with cloud sync %s', async (cloud) => {
  turnCloud(cloud);
  vi.setSystemTime(new Date(2026, 11, 23, 9));
  await mount();
  start('Paint the shed');
  const kept = localStorage.getItem(STATE);
  const theirs = {
    durations: { focus: 50, short: 10, long: 30 }, currentMode: 'focus', remainingSeconds: 3000, isRunning: false,
    endTime: null, completedFocusSessions: 7, soundEnabled: true, autoStart: false, taskLabel: 'Their words'
  };
  const theirMinutes = { '2026-12-23': { minutes: 50, sessions: 1 } };
  setActiveUserScopeId('synthetic');
  save(STATE, theirs);
  save(HISTORY, theirMinutes);
  await changed();
  expect([timer.taskLabel, timer.isRunning, timer.todayFocusMinutes]).toEqual(['Paint the shed', true, 0]);
  // Signing in is slow, and the round ends meanwhile.
  await minutes(26);
  act(() => timer.setTaskLabel('Paint the fence'));
  expect(timer.completedFocusSessions).toBe(1);
  expect(getLocalStorageJson(STATE, null)).toEqual(theirs);
  expect(getLocalStorageJson(HISTORY, null)).toEqual(theirMinutes);

  // Signing in did not work. The timer goes on where it was saved last, and saves again.
  await act(async () => setActiveUserScopeId(null));
  expect(localStorage.getItem(STATE)).toBe(kept);
  act(() => timer.setTaskLabel('Paint the gate'));
  expect(getLocalStorageJson(STATE, null)).toMatchObject({ taskLabel: 'Paint the gate' });
});

it('never mixes the minutes of two people when reading is slow', async () => {
  const answers: (() => void)[] = [];
  const answer = () => act(async () => answers.splice(0).forEach((send) => send()));
  vi.spyOn(localStore, 'get').mockImplementation((key, fallback) => {
    const found = getLocalStorageJson(key, fallback);
    return new Promise((resolve) => answers.push(() => resolve(found)));
  });
  const theirMinutes = { '2026-12-01': { minutes: 50, sessions: 1 } };
  await mount();
  await answer();
  start('Paint the shed');
  await minutes(26);
  // The minutes of this round are still being read when the next workspace opens.
  setActiveUserScopeId('synthetic');
  save(HISTORY, theirMinutes);
  await answer();
  expect(getLocalStorageJson(HISTORY, null)).toEqual(theirMinutes);
  // The break and another round end in there, and then signing in does not work.
  for (let i = 0; i < 2; i++) {
    act(() => timer.toggleStartPause());
    await minutes(26);
  }
  await act(async () => setActiveUserScopeId(null));
  await answer();
  expect(getLocalStorageJson(HISTORY, null)).toBeNull();
});

it('starts afresh when what it had saved is deleted, here or in another tab', async () => {
  const deleted = [changed, () => act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: STATE, newValue: null })))];
  const now = () => [timer.isRunning, timer.formattedTime, timer.taskLabel, timer.completedFocusSessions, timer.todayFocusMinutes, timer.lastCompletedSprint];
  for (const tell of deleted) {
    await mount();
    start('Paint the shed');
    // Another tab that saves something is no reason to stop.
    await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: STATE, newValue: '{}' })));
    expect(timer.isRunning).toBe(true);
    localStorage.clear();
    await tell();
    expect(now()).toEqual([false, '25:00', '', 0, 0, null]);

    // After a round there is a question, and a number for today.
    start('Paint the fence');
    await minutes(26);
    expect(now()).toEqual([false, '05:00', 'Paint the fence', 1, 25, { taskLabel: 'Paint the fence', minutes: 25 }]);
    localStorage.clear();
    await tell();
    expect(now()).toEqual([false, '25:00', '', 0, 0, null]);
    expect(localStorage).toHaveLength(0);
    act(() => root.unmount());
  }
  await mount();
});

it('takes its message back when it goes, and shows the background sound that still plays', async () => {
  const messages: { words: string; close: () => void }[] = [];
  vi.stubGlobal('Notification', class {
    static permission = 'granted';
    close = vi.fn();
    constructor(_title: string, { body }: { body: string }) {
      messages.push({ words: body, close: this.close });
    }
  });
  await mount();
  act(() => timer.cycleAmbientMode());
  start('Paint the shed');
  await minutes(26);
  expect(messages.map(({ words }) => words)).toEqual(['Finished: Paint the shed. Time for a break.']);
  expect(messages[0].close).not.toHaveBeenCalled();
  act(() => root.unmount());
  expect(messages[0].close).toHaveBeenCalledOnce();
  await mount();
  expect(timer.ambientMode).toBe('rain');
  act(() => timer.cycleAmbientMode());
  act(() => timer.cycleAmbientMode());
  expect([timer.ambientMode, sound.plays]).toEqual(['off', 'off']);
});

const today = () => Object.values(getLocalStorageJson<Record<string, unknown>>(STORAGE_KEYS.POMODORO_HISTORY, {}))[0];

it('gives one round a length of its own, and the length from the settings stays', async () => {
  await mount();
  act(() => timer.startRound('Tax papers', 15));
  expect(timer).toMatchObject({ isRunning: true, currentMode: 'focus', taskLabel: 'Tax papers', totalSeconds: 900, remainingSeconds: 900 });
  act(() => { vi.advanceTimersByTime(60_000); });
  act(() => root.unmount());
  await mount();
  expect(timer).toMatchObject({ isRunning: true, totalSeconds: 900, remainingSeconds: 840 });
  act(() => timer.addMinutes(5));
  expect(timer).toMatchObject({ totalSeconds: 1200, remainingSeconds: 1140 });
  await act(async () => { await vi.advanceTimersByTimeAsync(1140_000); });
  expect(timer).toMatchObject({ isRunning: false, currentMode: 'short', completedFocusSessions: 1 });
  expect(timer.lastCompletedSprint).toEqual({ taskLabel: 'Tax papers', minutes: 20 });
  expect(today()).toEqual({ minutes: 20, sessions: 1 });
  act(() => timer.switchMode('focus'));
  expect(timer.totalSeconds).toBe(1500);
});

it('counts the minutes of a short start, but neither a round nor a break', async () => {
  await mount();
  act(() => timer.startRound('Tax papers', 2));
  await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  expect(timer).toMatchObject({ isRunning: false, currentMode: 'focus', completedFocusSessions: 0, totalSeconds: 1500, remainingSeconds: 1500 });
  expect(today()).toEqual({ minutes: 2, sessions: 0 });
});

it('makes a paused round longer and lets a reset forget its length', async () => {
  await mount();
  act(() => timer.startRound('Tax papers', 5));
  act(() => { vi.advanceTimersByTime(60_000); });
  act(() => timer.toggleStartPause());
  act(() => timer.addMinutes(5));
  expect(timer).toMatchObject({ isRunning: false, remainingSeconds: 540, totalSeconds: 600 });
  act(() => timer.resetTimer());
  expect(timer).toMatchObject({ remainingSeconds: 1500, totalSeconds: 1500 });
});

it('ignores a damaged length', async () => {
  localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.POMODORO_STATE), JSON.stringify({
    durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 1500, roundMinutes: -4
  }));
  await mount();
  expect(timer.totalSeconds).toBe(1500);
});

it('shows the plain clock until somebody chooses the scene, and keeps the choice', async () => {
  await mount();
  expect(timer.view).toBe('plain');
  await act(async () => timer.setTaskLabel('Slides'));
  expect(writes().at(-1)![1]).not.toHaveProperty('view');
  await act(async () => timer.setView('scene'));
  expect(writes().at(-1)![1]).toMatchObject({ view: 'scene', taskLabel: 'Slides' });

  act(() => root.unmount());
  await mount();
  expect(timer.view).toBe('scene');
  await act(async () => timer.setView('plain'));
  expect(writes().at(-1)![1]).not.toHaveProperty('view');
});

it('shows the plain clock when the saved view is unknown', async () => {
  save(STORAGE_KEYS.POMODORO_STATE, { durations: { focus: 25, short: 5, long: 15 }, view: 'volcano' });
  await mount();
  expect(timer.view).toBe('plain');
});

it('does not hand the scene of one account to the next', async () => {
  setActiveUserScopeId('one');
  await mount();
  await act(async () => timer.setView('scene'));
  act(() => root.unmount());
  setActiveUserScopeId('two');
  await mount();
  expect(timer.view).toBe('plain');
});
