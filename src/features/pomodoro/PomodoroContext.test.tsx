// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { putAccountValue } from '../../core/storage/accountStore';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson, getPrivateAccountId, getScopedStorageKey, setActiveUserScopeId } from '../../core/storage/scope';
import { PomodoroProvider, usePomodoroContext } from './PomodoroContext';
import { playCompletionChime } from './utils/sound';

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
  // Never close to midnight by chance: "today" begins again there.
  vi.setSystemTime(new Date(2026, 11, 23, 9, 40));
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

it('finishes a round that was made longer while it ran, at its new end', async () => {
  await mount();
  start('Paint the shed');
  await minutes(20);
  act(() => timer.addMinutes(10));
  await minutes(10);
  expect([timer.isRunning, timer.formattedTime]).toEqual([true, '05:00']);
  await minutes(6);
  expect([timer.isRunning, timer.completedFocusSessions, timer.todayFocusMinutes]).toEqual([false, 1, 35]);
});

/** The other tab of this browser has the turn. What comes back gives this one its turn, as when the other is closed. */
function otherHasTheTurn() {
  const waiting: (() => void)[] = [];
  vi.stubGlobal('navigator', { ...navigator, onLine: true, locks: { request: async (_what: string, run: () => void) => void waiting.push(run) } });
  return () => act(async () => waiting.splice(0).forEach((run) => run()));
}
const todayKey = () => new Date().toLocaleDateString('en-CA');
const otherFinished = () => {
  save(STATE, { ...getLocalStorageJson(STATE, {}), isRunning: false, endTime: null, currentMode: 'short', remainingSeconds: 300, completedFocusSessions: 1 });
  save(HISTORY, { [todayKey()]: { minutes: 25, sessions: 1 } });
};
const seen = () => [timer.isRunning, timer.currentMode, timer.completedFocusSessions, timer.todayFocusMinutes, vi.mocked(playCompletionChime).mock.calls.length];

it.each(['off', 'on'])('counts nothing when another tab ends the round in the same moment, cloud %s', async (cloud) => {
  turnCloud(cloud);
  const giveTurn = otherHasTheTurn();
  await mount();
  start('Paint the shed');
  await minutes(25);
  expect(seen()).toEqual([true, 'focus', 0, 0, 0]);
  otherFinished();
  await act(async () => void vi.advanceTimersByTime(1000));
  expect(seen()).toEqual([false, 'short', 1, 25, 0]);
  await giveTurn();
  expect(seen()).toEqual([false, 'short', 1, 25, 0]);
});

it('ends the round itself when the other tab was closed before it could', async () => {
  const giveTurn = otherHasTheTurn();
  await mount();
  start('Paint the shed');
  await minutes(26);
  expect(seen()).toEqual([true, 'focus', 0, 0, 0]);
  await giveTurn();
  expect(seen()).toEqual([false, 'short', 1, 25, 1]);
});

it('believes the other tab when it slept through the end, but counts a round nobody else has touched', async () => {
  for (const isTouched of [true, false]) {
    await mount();
    start('Paint the shed');
    if (isTouched) otherFinished();
    await sleep(40);
    expect(seen()).toEqual([false, 'short', 1, 25, isTouched ? 0 : 1]);
    act(() => root.unmount());
    localStorage.clear();
  }
  await mount();
});

it('begins today again at zero when it slept past midnight, and keeps the round', async () => {
  vi.setSystemTime(new Date(2026, 11, 23, 23, 30));
  await mount();
  start('Paint the shed');
  otherFinished();
  await sleep(40);
  expect(seen()).toEqual([false, 'short', 1, 0, 0]);
});

/** Asleep: the time goes on, but no clock rings until somebody looks at the tab. */
const sleep = (count: number) => {
  vi.setSystemTime(Date.now() + count * 60_000);
  return act(async () => void document.dispatchEvent(new Event('visibilitychange')));
};

it.each(['awake', 'asleep'])('counts its own round although another tab has saved a different timer, %s', async (how) => {
  for (const end of [Date.now() + 34 * 60_000, null]) {
    vi.mocked(playCompletionChime).mockClear();
    await mount();
    start('Paint the shed');
    await minutes(24);
    save(STATE, { ...getLocalStorageJson(STATE, {}), isRunning: end !== null, endTime: end, ends: end ? [end] : [], taskLabel: 'Paint the fence' });
    await (how === 'awake' ? minutes(1) : sleep(20));
    expect(seen()).toEqual([false, 'short', 1, 25, 1]);
    act(() => root.unmount());
    localStorage.clear();
  }
  await mount();
});

it('counts nothing when the other tab has ended the round and was closed at once', async () => {
  const giveTurn = otherHasTheTurn();
  await mount();
  start('Paint the shed');
  await minutes(25);
  otherFinished();
  // The turn comes before this tab has looked again.
  await giveTurn();
  expect(seen().slice(2)).toEqual([0, 0, 0]);
  await act(async () => void vi.advanceTimersByTime(1000));
  expect(seen()).toEqual([false, 'short', 1, 25, 0]);
});

it('does not end a round that another tab has paused or made longer', async () => {
  await mount();
  start('Paint the shed');
  await minutes(20);
  save(STATE, { ...getLocalStorageJson(STATE, {}), isRunning: false, endTime: null, remainingSeconds: 300 });
  await minutes(6);
  expect([...seen(), timer.formattedTime]).toEqual([false, 'focus', 0, 0, 0, '05:00']);

  act(() => timer.toggleStartPause());
  await minutes(2);
  const before = getLocalStorageJson<{ endTime: number; ends: number[] }>(STATE, { endTime: 0, ends: [] });
  const end = before.endTime + 10 * 60_000;
  save(STATE, { ...before, endTime: end, ends: [...before.ends, end], roundMinutes: 35 });
  await minutes(4);
  expect([...seen(), timer.formattedTime]).toEqual([true, 'focus', 0, 0, 0, '09:00']);
  await minutes(10);
  expect(seen()).toEqual([false, 'short', 1, 35, 1]);
});

it('lets a tab in front go first, also when the clock behind rings twice', async () => {
  const asked: string[] = [];
  vi.stubGlobal('navigator', { ...navigator, onLine: true, locks: { request: async (what: string) => void asked.push(what) } });
  await mount();
  start('Paint the shed');
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  await minutes(25);
  const ring = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await ring();
  await ring();
  expect(asked).toEqual([]);
  await act(async () => void vi.advanceTimersByTime(1000));
  expect(asked).toHaveLength(1);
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

it('takes minutes back again, but only ones that were added, and never the end of the round', async () => {
  await mount();
  let added = 0;
  const add = (minutes: number) => act(() => { added = timer.addMinutes(minutes); });
  add(-5);
  expect([added, timer.totalSeconds]).toEqual([0, 1500]);
  act(() => timer.startRound('Tax papers', 2));
  add(10);
  expect([added, timer.remainingSeconds]).toEqual([10, 720]);
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  add(-10);
  expect([added, timer.remainingSeconds, timer.totalSeconds]).toEqual([-10, 60, 120]);
  add(5);
  await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
  add(-5);
  expect([added, timer.remainingSeconds, timer.isRunning]).toEqual([0, 180, true]);
});

it('makes no round longer than three hours, and adds nothing to a break', async () => {
  await mount();
  const added: number[] = [];
  for (const minutes of [60, 60, 60, 5]) act(() => { added.push(timer.addMinutes(minutes)); });
  expect([added, timer.totalSeconds]).toEqual([[60, 60, 35, 0], 180 * 60]);
  act(() => timer.switchMode('short'));
  act(() => { added.push(timer.addMinutes(5)); });
  expect([added.at(-1), timer.totalSeconds]).toEqual([0, 300]);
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
