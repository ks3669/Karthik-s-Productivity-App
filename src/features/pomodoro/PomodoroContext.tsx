import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { localBridgeFetch } from '../../core/bridge/localBridge';
import { consumePendingFocusTask } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getActiveUserScopeId, getLocalStorageJson, getScopedStorageKey } from '../../core/storage/scope';
import { LONGEST_ROUND } from '../../domain/round';
import { getAmbientSound, setAmbientSound, type AmbientSoundMode } from './utils/ambient';
import { playCompletionChime } from './utils/sound';
import { steadyClock, takeTurn } from './utils/steady';

export type PomodoroMode = 'focus' | 'short' | 'long';

export const MODE_LABELS: Record<PomodoroMode, string> = {
  focus: 'Focus',
  short: 'Short break',
  long: 'Long break'
};

const POMODORO_STORAGE_KEY = STORAGE_KEYS.POMODORO_STATE;
const POMODORO_HISTORY_KEY = STORAGE_KEYS.POMODORO_HISTORY;

/** Less than this is a start, not a round: its minutes count, but it brings no break and no dot for a round. */
const ROUND_FROM = 15;

type DailyHistoryMap = Record<string, { minutes: number; sessions: number }>;

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Only the clock, or the clock above a boat that sails while the round goes on. */
export type TimerView = 'plain' | 'scene';

interface PersistedPomodoroState {
  durations: Record<PomodoroMode, number>;
  currentMode: PomodoroMode;
  remainingSeconds: number;
  isRunning: boolean;
  endTime: number | null;
  completedFocusSessions: number;
  soundEnabled: boolean;
  autoStart: boolean;
  taskLabel: string;
  /** How long only this one focus round is, in minutes. Without it the length from the settings counts. */
  roundMinutes?: number | null;
  /** How the page of the timer looks. Only written down when somebody chose the scene. */
  view?: TimerView;
  /**
   * When the last rounds of this timer were going to end, also those that were paused or made longer. By this a tab
   * knows whether another one went on with the same round, or only runs a different one.
   */
  ends?: number[];
}

/** So many ends are kept. Two tabs differ by one round, or by a few changes to it. */
const KEPT_ENDS = 8;
const endsIn = (saved: unknown): number[] => (Array.isArray(saved) ? saved.filter(Number.isFinite).slice(-KEPT_ENDS) : []);

const DEFAULT_PERSISTED: PersistedPomodoroState = {
  durations: { focus: 25, short: 5, long: 15 },
  currentMode: 'focus',
  remainingSeconds: 25 * 60,
  isRunning: false,
  endTime: null,
  completedFocusSessions: 0,
  soundEnabled: true,
  autoStart: false,
  taskLabel: ''
};

export function formatTime(secs: number): string {
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function loadInitialPomodoroState(saved?: PersistedPomodoroState): PersistedPomodoroState {
  try {
    const parsed = saved ?? getLocalStorageJson<Partial<PersistedPomodoroState> | null>(POMODORO_STORAGE_KEY, null);
    if (!parsed) return DEFAULT_PERSISTED;
    const durations: Record<PomodoroMode, number> = {
      focus: Number(parsed.durations?.focus) || 25,
      short: Number(parsed.durations?.short) || 5,
      long: Number(parsed.durations?.long) || 15
    };
    const currentMode: PomodoroMode =
      parsed.currentMode === 'short' || parsed.currentMode === 'long'
        ? parsed.currentMode
        : 'focus';

    let isRunning = Boolean(parsed.isRunning);
    let endTime = typeof parsed.endTime === 'number' ? parsed.endTime : null;
    let remainingSeconds =
      typeof parsed.remainingSeconds === 'number'
        ? parsed.remainingSeconds
        : durations[currentMode] * 60;
    const own = Number(parsed.roundMinutes);
    let roundMinutes = currentMode === 'focus' && own >= 1 && own <= LONGEST_ROUND ? own : null;

    if (isRunning && endTime !== null) {
      const leftMs = endTime - Date.now();
      if (leftMs > 0) {
        remainingSeconds = Math.ceil(leftMs / 1000);
      } else {
        isRunning = false;
        endTime = null;
        roundMinutes = null;
        remainingSeconds = durations[currentMode] * 60;
      }
    }

    return {
      durations,
      currentMode,
      remainingSeconds,
      isRunning,
      endTime,
      completedFocusSessions: Number(parsed.completedFocusSessions) || 0,
      soundEnabled: parsed.soundEnabled !== false,
      autoStart: Boolean(parsed.autoStart),
      taskLabel: typeof parsed.taskLabel === 'string' ? parsed.taskLabel : '',
      roundMinutes,
      view: parsed.view === 'scene' ? 'scene' : 'plain',
      ends: endsIn(parsed.ends)
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

/** A running timer's seconds always change, so its deadline is compared instead. */
function sameTimer(a: PersistedPomodoroState, b: PersistedPomodoroState): boolean {
  const essence = (state: PersistedPomodoroState) => JSON.stringify([
    state.durations.focus, state.durations.short, state.durations.long, state.currentMode, state.isRunning,
    state.isRunning ? state.endTime : state.remainingSeconds, state.completedFocusSessions,
    state.soundEnabled, state.autoStart, state.taskLabel, state.roundMinutes ?? null,
    state.view ?? 'plain'
  ]);
  return essence(a) === essence(b);
}

/** Gives back the message of the browser, if there is one. */
function notifySessionFinished(completedMode: PomodoroMode, taskLabel: string, isShort = false): Notification | undefined {
  const isFocus = completedMode === 'focus';
  const title = isShort ? '🍅 Well started!' : isFocus ? '🍅 Focus sprint complete!' : '⏱ Break complete!';
  const body = isShort
    ? `Time is up${taskLabel.trim() ? `: ${taskLabel.trim()}` : ''}. Keep going, or leave it there.`
    : isFocus
    ? taskLabel.trim()
      ? `Finished: ${taskLabel.trim()}. Time for a break.`
      : 'Great focus session! Time for a short break.'
    : 'Ready for your next focus sprint.';

  void localBridgeFetch('/api/pomodoro/notify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, body })
  });

  if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
    try {
      const n = new window.Notification(title, { body, icon: '/icon.svg' });
      n.onclick = () => {
        window.focus();
        n.close();
      };
      return n;
    } catch {
      // Ignore restricted contexts.
    }
  }
}

interface PomodoroContextValue {
  durations: Record<PomodoroMode, number>;
  currentMode: PomodoroMode;
  totalSeconds: number;
  remainingSeconds: number;
  formattedTime: string;
  isRunning: boolean;
  /** The moment the running clock ends. */
  endsAt: number | null;
  completedFocusSessions: number;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean | ((prev: boolean) => boolean)) => void;
  ambientMode: AmbientSoundMode;
  cycleAmbientMode: () => void;
  todayFocusMinutes: number;
  todayFocusSessions: number;
  autoStart: boolean;
  setAutoStart: (v: boolean) => void;
  view: TimerView;
  setView: (view: TimerView) => void;
  taskLabel: string;
  setTaskLabel: (v: string) => void;
  lastCompletedSprint: { taskLabel: string; minutes: number } | null;
  clearLastCompletedSprint: () => void;
  statusText: string;
  primaryBtnText: string;
  switchMode: (mode: PomodoroMode) => void;
  toggleStartPause: () => void;
  resetTimer: () => void;
  advanceSession: (completedNormally: boolean) => void;
  /** Starts a focus round for this task at once. The length is only for this one, the settings stay. */
  startRound: (task: string, minutes: number) => void;
  /**
   * Makes the focus round so much longer, or shorter again with minutes below zero. Gives back how many it were: none
   * in a break, and no more than one round can have.
   */
  addMinutes: (minutes: number) => number;
  updateDuration: (mode: PomodoroMode, rawValue: string, fallback: number) => void;
  applyPendingTaskIfAny: () => void;
}

const PomodoroContext = createContext<PomodoroContextValue | null>(null);

export function PomodoroProvider({ children }: { children: ReactNode }) {
  const initialRef = useRef<PersistedPomodoroState | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialPomodoroState();
  }
  const init = initialRef.current;

  const [durations, setDurations] = useState<Record<PomodoroMode, number>>(init.durations);
  const [currentMode, setCurrentMode] = useState<PomodoroMode>(init.currentMode);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(init.remainingSeconds);
  const [isRunning, setIsRunning] = useState<boolean>(init.isRunning);
  const [completedFocusSessions, setCompletedFocusSessions] = useState<number>(
    init.completedFocusSessions
  );
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(init.soundEnabled);
  const [ambientMode, setAmbientMode] = useState<AmbientSoundMode>(getAmbientSound);
  const [todayHistory, setTodayHistory] = useState<{ minutes: number; sessions: number }>(() => {
    const map = getLocalStorageJson<DailyHistoryMap | null>(POMODORO_HISTORY_KEY, null);
    return map?.[getTodayDateKey()] ?? { minutes: 0, sessions: 0 };
  });
  const [autoStart, setAutoStartState] = useState<boolean>(init.autoStart);
  const [taskLabel, setTaskLabelState] = useState<string>(init.taskLabel);
  const [roundMinutes, setRoundMinutes] = useState<number | null>(init.roundMinutes ?? null);
  const [view, setView] = useState<TimerView>(init.view ?? 'plain');
  const [lastCompletedSprint, setLastCompletedSprint] = useState<{
    taskLabel: string;
    minutes: number;
  } | null>(null);

  const endTimeRef = useRef<number | null>(init.endTime);
  const endsRef = useRef<number[]>(init.ends ?? []);
  const soundEnabledRef = useRef(soundEnabled);
  const autoStartRef = useRef(autoStart);
  // The state this tab last loaded or saved. Anything else in storage came from another tab or device.
  const knownRef = useRef<PersistedPomodoroState>(init);
  const messageRef = useRef<Notification | undefined>(undefined);
  /**
   * Whose timer this is. The next person gets a new one (`VaultBoundary`). Until their workspace has
   * opened this one is still there, but it neither reads nor saves: that would happen in theirs.
   */
  const [owner] = useState(getActiveUserScopeId);
  const isMine = useCallback(() => owner === getActiveUserScopeId(), [owner]);
  const withSaved = useCallback(async <T,>(key: string, fallback: T, use: (saved: T) => void) => {
    if (!isMine()) return;
    const saved = await localStore.get<T>(key, fallback);
    if (isMine()) use(saved);
  }, [isMine]);

  soundEnabledRef.current = soundEnabled;
  autoStartRef.current = autoStart;

  const totalSeconds = ((currentMode === 'focus' && roundMinutes) || durations[currentMode]) * 60;

  const showTimer = useCallback((next: PersistedPomodoroState) => {
    knownRef.current = next;
    endTimeRef.current = next.endTime;
    endsRef.current = next.ends ?? [];
    setDurations(next.durations);
    setCurrentMode(next.currentMode);
    setRemainingSeconds(next.remainingSeconds);
    setIsRunning(next.isRunning);
    setCompletedFocusSessions(next.completedFocusSessions);
    setSoundEnabledState(next.soundEnabled);
    setAutoStartState(next.autoStart);
    setTaskLabelState(next.taskLabel);
    setRoundMinutes(next.roundMinutes ?? null);
    setView(next.view ?? 'plain');
  }, []);

  /** The account's timer, if another tab or device changed it since this tab last saw it. */
  const changedElsewhere = useCallback((saved?: PersistedPomodoroState | null) => {
    if (!saved?.durations || !owner || !isMine()) return null;
    return sameTimer(saved, knownRef.current) ? null : loadInitialPomodoroState(saved);
  }, [isMine, owner]);

  /** The timer as another tab or device has saved it, if that one went on with the round that ends here now. */
  const wentOnElsewhere = useCallback((end: number) => {
    const saved = getLocalStorageJson<PersistedPomodoroState | null>(POMODORO_STORAGE_KEY, null);
    const next = changedElsewhere(saved);
    if (next || !saved || !isMine() || saved.endTime === end) return next;
    const other = loadInitialPomodoroState(saved);
    return other.ends?.includes(end) ? other : null;
  }, [changedElsewhere, isMine]);

  const showToday = useCallback(() => withSaved<DailyHistoryMap>(POMODORO_HISTORY_KEY, {}, (map) => {
    setTodayHistory(map[getTodayDateKey()] || { minutes: 0, sessions: 0 });
  }), [withSaved]);

  useEffect(() => {
    let mounted = true;
    const loadScopedPomodoro = () => {
      void showToday();
      void withSaved<PersistedPomodoroState | undefined>(POMODORO_STORAGE_KEY, undefined, (saved) => {
        if (!mounted) return;
        if (!saved) {
          // Nothing was saved yet, or somebody pressed "Clear data". Then the last round goes as well.
          setLastCompletedSprint(null);
          messageRef.current?.close();
        }
        // A timer running here gives way only when it was deleted, or the same account's timer changed elsewhere.
        const next = saved && endTimeRef.current ? changedElsewhere(saved) : loadInitialPomodoroState(saved);
        if (next) showTimer(next);
      });
    };
    // This is how another tab hears of "Clear data".
    const onDeleted = ({ key, newValue }: StorageEvent) => {
      if (newValue === null && key === getScopedStorageKey(POMODORO_STORAGE_KEY)) loadScopedPomodoro();
    };
    loadScopedPomodoro();
    window.addEventListener('playground:storage-scope-changed', loadScopedPomodoro);
    window.addEventListener('storage', onDeleted);
    return () => {
      mounted = false;
      window.removeEventListener('playground:storage-scope-changed', loadScopedPomodoro);
      window.removeEventListener('storage', onDeleted);
    };
  }, [changedElsewhere, showTimer, showToday, withSaved]);

  // Its words are for nobody else.
  useEffect(() => () => messageRef.current?.close(), []);

  const cycleAmbientMode = useCallback(() => {
    setAmbientMode((prev) => {
      const next: AmbientSoundMode =
        prev === 'off' ? 'rain' : prev === 'rain' ? 'brown' : 'off';
      setAmbientSound(next);
      return next;
    });
  }, []);

  // The deadline restores a running session. Only a stopped timer needs its exact seconds.
  const stoppedSeconds = isRunning ? null : remainingSeconds;
  useEffect(() => {
    const end = endTimeRef.current;
    if (end !== null && !endsRef.current.includes(end)) endsRef.current = endsIn([...endsRef.current, end]);
    const snapshot: PersistedPomodoroState = {
      durations,
      currentMode,
      remainingSeconds: stoppedSeconds ?? Math.max(
        0, Math.ceil(((endTimeRef.current ?? Date.now()) - Date.now()) / 1000)
      ),
      isRunning,
      endTime: end,
      ends: endsRef.current,
      completedFocusSessions,
      soundEnabled,
      autoStart,
      taskLabel,
      ...(roundMinutes !== null && { roundMinutes }),
      ...(view === 'scene' && { view })
    };
    if (!isMine() || sameTimer(snapshot, knownRef.current)) return;
    knownRef.current = snapshot;
    void localStore.set(POMODORO_STORAGE_KEY, snapshot);
  }, [
    autoStart,
    completedFocusSessions,
    currentMode,
    durations,
    isMine,
    isRunning,
    roundMinutes,
    stoppedSeconds,
    soundEnabled,
    taskLabel,
    view
  ]);

  const setSoundEnabled = useCallback((v: boolean | ((prev: boolean) => boolean)) => {
    setSoundEnabledState(v);
  }, []);

  const setAutoStart = useCallback((v: boolean) => {
    setAutoStartState(v);
  }, []);

  const setTaskLabel = useCallback((v: string) => {
    setTaskLabelState(v);
  }, []);

  const applyPendingTaskIfAny = useCallback(() => {
    const pending = consumePendingFocusTask();
    if (pending) {
      setTaskLabelState(pending);
    }
  }, []);

  const stopTimer = useCallback(() => {
    setIsRunning(false);
    endTimeRef.current = null;
  }, []);

  const switchMode = useCallback(
    (mode: PomodoroMode) => {
      stopTimer();
      setCurrentMode(mode);
      setRoundMinutes(null);
      setRemainingSeconds(durations[mode] * 60);
    },
    [durations, stopTimer]
  );

  const advanceSession = useCallback(
    (completedNormally: boolean) => {
      stopTimer();
      const minutes = roundMinutes ?? durations.focus;
      const isShort = currentMode === 'focus' && roundMinutes !== null && roundMinutes < ROUND_FROM;
      setRoundMinutes(null);
      if (completedNormally) {
        messageRef.current = notifySessionFinished(currentMode, taskLabel, isShort);
      }

      if (currentMode === 'focus') {
        const rounds = completedNormally && !isShort ? 1 : 0;
        const nextCount = completedFocusSessions + rounds;
        if (completedNormally) {
          setCompletedFocusSessions(nextCount);
          setLastCompletedSprint({ taskLabel, minutes });
          const addedMin = minutes;
          const dateKey = getTodayDateKey();
          setTodayHistory((prev) => ({
            minutes: prev.minutes + addedMin,
            sessions: prev.sessions + rounds
          }));
          void withSaved<DailyHistoryMap>(POMODORO_HISTORY_KEY, {}, (map) => {
            const cur = map[dateKey] || { minutes: 0, sessions: 0 };
            const updated: DailyHistoryMap = {
              ...map,
              [dateKey]: {
                minutes: cur.minutes + addedMin,
                sessions: cur.sessions + rounds
              }
            };
            void localStore.set(POMODORO_HISTORY_KEY, updated);
          });
        }
        if (completedNormally && isShort) {
          setRemainingSeconds(durations.focus * 60);
          return;
        }
        const nextMode: PomodoroMode = nextCount > 0 && nextCount % 4 === 0 ? 'long' : 'short';
        setCurrentMode(nextMode);
        setRemainingSeconds(durations[nextMode] * 60);
        if (completedNormally && autoStartRef.current) {
          endTimeRef.current = Date.now() + durations[nextMode] * 60 * 1000;
          setIsRunning(true);
        }
      } else {
        setCurrentMode('focus');
        setRemainingSeconds(durations.focus * 60);
        if (completedNormally && autoStartRef.current) {
          endTimeRef.current = Date.now() + durations.focus * 60 * 1000;
          setIsRunning(true);
        }
      }
    },
    [completedFocusSessions, currentMode, durations, roundMinutes, stopTimer, taskLabel, withSaved]
  );

  const startRound = useCallback((task: string, minutes: number) => {
    setTaskLabelState(task);
    setCurrentMode('focus');
    setRoundMinutes(minutes === durations.focus ? null : minutes);
    setRemainingSeconds(minutes * 60);
    endTimeRef.current = Date.now() + minutes * 60 * 1000;
    setIsRunning(true);
  }, [durations.focus]);

  const addMinutes = useCallback((minutes: number) => {
    const was = roundMinutes ?? durations.focus;
    const next = Math.min(LONGEST_ROUND, was + minutes);
    const added = (next - was) * 60;
    // Taking back is only for a round that was made longer, and never ends it.
    const isTooLate = added < 0 && (roundMinutes === null || remainingSeconds + added <= 0);
    if (currentMode !== 'focus' || added === 0 || isTooLate) return 0;
    if (endTimeRef.current !== null) endTimeRef.current += added * 1000;
    setRoundMinutes(next);
    setRemainingSeconds((left) => left + added);
    return next - was;
  }, [currentMode, durations.focus, remainingSeconds, roundMinutes]);

  const startTimer = useCallback(() => {
    if (isRunning) return;
    const baseSeconds = remainingSeconds <= 0 ? totalSeconds : remainingSeconds;
    if (remainingSeconds <= 0) {
      setRemainingSeconds(totalSeconds);
    }
    endTimeRef.current = Date.now() + baseSeconds * 1000;
    setIsRunning(true);
  }, [isRunning, remainingSeconds, totalSeconds]);

  const toggleStartPause = useCallback(() => {
    if (isRunning) {
      if (endTimeRef.current !== null) {
        const leftMs = Math.max(0, endTimeRef.current - Date.now());
        setRemainingSeconds(Math.ceil(leftMs / 1000));
      }
      stopTimer();
    } else {
      startTimer();
    }
  }, [isRunning, startTimer, stopTimer]);

  const resetTimer = useCallback(() => {
    stopTimer();
    setRoundMinutes(null);
    setRemainingSeconds(durations[currentMode] * 60);
  }, [currentMode, durations, stopTimer]);

  const updateDuration = useCallback(
    (mode: PomodoroMode, rawValue: string, fallback: number) => {
      const parsed = parseInt(rawValue, 10);
      const clamped = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 90) : fallback;
      setDurations((prev) => ({ ...prev, [mode]: clamped }));
      if (currentMode === mode && !isRunning) {
        setRoundMinutes(null);
        setRemainingSeconds(clamped * 60);
      }
    },
    [currentMode, isRunning]
  );

  useEffect(() => {
    if (!isRunning) return;
    let behindSince = 0;
    let isAsked = false;
    let isGone = false;
    const tick = () => {
      const end = endTimeRef.current;
      if (end === null) return;
      const leftMs = Math.max(0, end - Date.now());
      setRemainingSeconds(Math.ceil(leftMs / 1000));
      // Wake at the next displayed second, even after a delayed background tick.
      if (leftMs > 0) return clock.wait(leftMs % 1000 || 1000);
      // Another tab already finished or changed this session, so do not count it twice.
      const elsewhere = wentOnElsewhere(end);
      if (elsewhere) {
        showTimer(elsewhere);
        return void showToday();
      }
      clock.wait(1000);
      // A tab in front goes first: somebody sees there how the round ends. A clock can ring twice for one moment.
      behindSince ||= Date.now();
      if (document.hidden && Date.now() - behindSince < 900) return;
      if (isAsked) return;
      isAsked = true;
      takeTurn(`round-${end}`, () => {
        if (isGone || endTimeRef.current !== end || wentOnElsewhere(end)) return false;
        playCompletionChime(soundEnabledRef.current);
        advanceSession(true);
        return true;
      });
    };
    const clock = steadyClock(tick);
    tick();
    return () => {
      isGone = true;
      clock.stop();
    };
  }, [advanceSession, isRunning, showTimer, showToday, wentOnElsewhere]);

  const statusText = isRunning
    ? currentMode === 'focus'
      ? 'Focusing'
      : 'Resting'
    : remainingSeconds < totalSeconds && remainingSeconds > 0
      ? 'Paused'
      : 'Ready';

  const primaryBtnText = isRunning
    ? 'Pause'
    : remainingSeconds < totalSeconds && remainingSeconds > 0
      ? 'Resume'
      : 'Start';

  return (
    <PomodoroContext.Provider
      value={{
        durations,
        currentMode,
        totalSeconds,
        remainingSeconds,
        formattedTime: formatTime(remainingSeconds),
        isRunning,
        endsAt: isRunning ? endTimeRef.current : null,
        completedFocusSessions,
        soundEnabled,
        setSoundEnabled,
        ambientMode,
        cycleAmbientMode,
        todayFocusMinutes: todayHistory.minutes,
        todayFocusSessions: todayHistory.sessions,
        autoStart,
        setAutoStart,
        view,
        setView,
        taskLabel,
        setTaskLabel,
        lastCompletedSprint,
        clearLastCompletedSprint: () => setLastCompletedSprint(null),
        statusText,
        primaryBtnText,
        switchMode,
        toggleStartPause,
        resetTimer,
        advanceSession,
        startRound,
        addMinutes,
        updateDuration,
        applyPendingTaskIfAny
      }}
    >
      {children}
    </PomodoroContext.Provider>
  );
}

export function usePomodoroContext(): PomodoroContextValue {
  const ctx = useContext(PomodoroContext);
  if (!ctx) {
    throw new Error('usePomodoroContext must be used inside PomodoroProvider');
  }
  return ctx;
}
