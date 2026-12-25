// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setDiaryKeeper } from '../../../core/diary/record';
import { where } from '../../../core/diary/where';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { getScopedStorageKey, setActiveUserScopeId } from '../../../core/storage/scope';
import { recordedTimer, recordRoundEnd } from './recordedTimer';

let lines: [string, string | undefined, unknown][];
const timer = (more: object = {}) => ({
  durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus' as const, totalSeconds: 1500, remainingSeconds: 1500, isRunning: false,
  completedFocusSessions: 2, soundEnabled: true, ambientMode: 'off' as 'off' | 'rain' | 'brown', taskLabel: 'Write the report: first page',
  setSoundEnabled: vi.fn(), cycleAmbientMode: vi.fn(), setAutoStart: vi.fn(), setTaskLabel: vi.fn(), switchMode: vi.fn(),
  toggleStartPause: vi.fn(), resetTimer: vi.fn(), advanceSession: vi.fn(), updateDuration: vi.fn(),
  lastCompletedSprint: null as { taskLabel: string; minutes: number } | null, clearLastCompletedSprint: vi.fn(), ...more
});
const NOW = { mode: 'focus', minutes: 25, left: 1500, rounds: 2 };

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 5) });
  localStorage.clear();
  setActiveUserScopeId('ann');
  localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.REMINDERS), JSON.stringify([
    { id: 'report1', title: 'Write the report', tag: 'General', completed: false, subReminders: [] }
  ]));
  lines = [];
  setDiaryKeeper({ take: (_uid, { action, item, details }) => { lines.push([action, item, details]); }, settle: async () => {} });
});
afterEach(() => {
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
  where.roundKeptAt = 0;
  vi.useRealTimers();
});

it('tells the story of a round, and which task it was about', () => {
  const running = { isRunning: true, remainingSeconds: 900 };
  recordedTimer(timer()).toggleStartPause();
  recordedTimer(timer(running)).toggleStartPause();
  recordedTimer(timer({ remainingSeconds: 900 })).toggleStartPause();
  recordedTimer(timer(running)).resetTimer();
  recordedTimer(timer({ ...running, taskLabel: 'Something else' })).advanceSession(false);
  recordRoundEnd('focus', 25, 'Write the report');
  expect(lines).toEqual([
    ['focus.start', 'report1', NOW],
    ['focus.pause', 'report1', { ...NOW, left: 900 }],
    ['focus.start', 'report1', { ...NOW, left: 900, again: true }],
    ['focus.reset', 'report1', { ...NOW, left: 900 }],
    ['focus.skip', undefined, { ...NOW, left: 900 }],
    ['seen.round_end', 'report1', { mode: 'focus', minutes: 25 }]
  ]);
});

it('knows if they had a round written into their notes', () => {
  const real = timer({ lastCompletedSprint: { taskLabel: 'Write the report', minutes: 25 } });
  recordedTimer(real).clearLastCompletedSprint();
  where.roundKeptAt = Date.now();
  recordedTimer(real).clearLastCompletedSprint();
  recordedTimer(timer()).clearLastCompletedSprint(); // There is no round to ask about.
  expect(lines).toEqual([
    ['focus.keep', 'report1', { minutes: 25, to: 'off' }], ['focus.keep', 'report1', { minutes: 25, to: 'on' }]
  ]);
  expect(real.clearLastCompletedSprint).toHaveBeenCalledTimes(2);
});

it('passes every press on, once', () => {
  const real = timer();
  const pressed = recordedTimer(real);
  pressed.switchMode('short');
  pressed.updateDuration('focus', '30', 25);
  pressed.setTaskLabel('Read');
  pressed.cycleAmbientMode();
  pressed.setSoundEnabled(false);
  pressed.setAutoStart(true);
  expect(real.switchMode).toHaveBeenCalledExactlyOnceWith('short');
  expect(real.updateDuration).toHaveBeenCalledExactlyOnceWith('focus', '30', 25);
  expect(real.setTaskLabel).toHaveBeenCalledExactlyOnceWith('Read');
  expect(real.cycleAmbientMode).toHaveBeenCalledOnce();
  expect(real.setSoundEnabled).toHaveBeenCalledExactlyOnceWith(false);
  expect(real.setAutoStart).toHaveBeenCalledExactlyOnceWith(true);
  expect(lines).toEqual([
    ['focus.mode', undefined, { ...NOW, mode: 'short', mode_was: 'focus' }],
    // What was still being typed comes before the next press.
    ['focus.length', undefined, { mode: 'focus', minutes: 30, minutes_was: 25 }],
    ['focus.name', undefined, { words: 1 }],
    ['focus.sound', undefined, { sound: 'rain' }],
    ['focus.sound', undefined, { sound: 'chime', to: 'off' }],
    ['focus.auto', undefined, { to: 'on' }]
  ]);
  lines = [];
  pressed.switchMode('focus' as never); // The one that is on already.
  expect(lines).toEqual([]);
});

it('writes one line for a length or a name that was typed letter by letter', () => {
  // Each letter comes from a page that was drawn again, with the length so far.
  recordedTimer(timer()).updateDuration('focus', '4', 25);
  recordedTimer(timer({ durations: { focus: 4, short: 5, long: 15 } })).updateDuration('focus', '45', 25);
  vi.advanceTimersByTime(1200);
  for (const name of ['W', 'Wr', 'Write the report']) recordedTimer(timer()).setTaskLabel(name);
  vi.advanceTimersByTime(3000);
  // Back to the old length is no change.
  recordedTimer(timer()).updateDuration('short', '9', 5);
  recordedTimer(timer()).updateDuration('short', '5', 5);
  vi.advanceTimersByTime(1200);
  expect(lines).toEqual([
    ['focus.length', undefined, { mode: 'focus', minutes: 45, minutes_was: 25 }],
    ['focus.name', 'report1', { words: 3 }]
  ]);
});
