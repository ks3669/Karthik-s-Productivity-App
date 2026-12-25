import { record, recordWhenQuiet, safely } from '../../../core/diary/record';
import { tasksNow } from '../../../core/diary/tasks';
import { withRecorders } from '../../../core/diary/useRecorded';
import { justNow, where } from '../../../core/diary/where';
import type { DiaryDetails } from '../../../domain/diary/actions';
import { countWords, taskOfLabel } from '../../../domain/diary/facts';

type Mode = 'focus' | 'short' | 'long';
interface Timer {
  durations: Record<Mode, number>;
  currentMode: Mode;
  totalSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
  completedFocusSessions: number;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean | ((prev: boolean) => boolean)) => void;
  ambientMode: 'off' | 'rain' | 'brown';
  cycleAmbientMode: () => void;
  setAutoStart: (v: boolean) => void;
  taskLabel: string;
  setTaskLabel: (v: string) => void;
  switchMode: (mode: Mode) => void;
  toggleStartPause: () => void;
  resetTimer: () => void;
  advanceSession: (completedNormally: boolean) => void;
  updateDuration: (mode: Mode, rawValue: string, fallback: number) => void;
  lastCompletedSprint: { taskLabel: string; minutes: number } | null;
  clearLastCompletedSprint: () => void;
}

/** What the round is about: a task when the label names one. The label itself stays out. */
const task = (label: string) => taskOfLabel(label, tasksNow())?.id;
const NEXT_SOUND = { off: 'rain', rain: 'brown', brown: 'none' } as const;

/** The length of a round before they began to change it. Each letter or arrow press is a change. */
const lengthWas = new Map<Mode, number>();

/** The time ran out by itself. */
export const recordRoundEnd = safely((mode: Mode, minutes: number, label: string) =>
  record('seen.round_end', task(label), { mode, minutes }));

/** Writes a line for each press on the timer. What the timer does by itself does not come through here. */
export function recordedTimer<T extends Timer>(timer: T): T {
  const { currentMode, durations, remainingSeconds, totalSeconds, taskLabel } = timer;
  const now: DiaryDetails = {
    mode: currentMode, minutes: durations[currentMode], left: remainingSeconds, rounds: timer.completedFocusSessions
  };
  return {
    ...timer,
    ...withRecorders<Timer>(() => timer, {
      toggleStartPause: () => {
        const begun = remainingSeconds > 0 && remainingSeconds < totalSeconds;
        if (timer.isRunning) record('focus.pause', task(taskLabel), now);
        else record('focus.start', task(taskLabel), { ...now, again: begun || undefined });
      },
      resetTimer: () => record('focus.reset', task(taskLabel), now),
      advanceSession: () => record('focus.skip', task(taskLabel), now),
      switchMode: (mode) => {
        if (mode !== currentMode) record('focus.mode', null, { ...now, mode, mode_was: currentMode });
      },
      updateDuration: (mode, rawValue, fallback) => {
        const was = lengthWas.get(mode) ?? durations[mode];
        lengthWas.set(mode, was);
        const typed = Number.parseInt(rawValue, 10);
        const minutes = Number.isFinite(typed) ? Math.min(Math.max(typed, 1), 90) : fallback;
        recordWhenQuiet(`length-${mode}`, () => {
          lengthWas.delete(mode);
          if (minutes !== was) record('focus.length', null, { mode, minutes, minutes_was: was });
        });
      },
      setTaskLabel: (label) =>
        recordWhenQuiet('focus-name', () => record('focus.name', task(label), { words: countWords(label) }), 3000),
      cycleAmbientMode: () => record('focus.sound', null, { sound: NEXT_SOUND[timer.ambientMode] }),
      setSoundEnabled: (value) => {
        const on = typeof value === 'function' ? value(timer.soundEnabled) : value;
        record('focus.sound', null, { sound: 'chime', to: on ? 'on' : 'off' });
      },
      setAutoStart: (on) => record('focus.auto', null, { to: on ? 'on' : 'off' }),
      // The question goes away with either answer. With a yes, the round is in their notes by now.
      clearLastCompletedSprint: () => {
        const round = timer.lastCompletedSprint;
        if (!round) return;
        record('focus.keep', task(round.taskLabel), {
          minutes: round.minutes, to: justNow(where.roundKeptAt) ? 'on' : 'off'
        });
      }
    })
  };
}
