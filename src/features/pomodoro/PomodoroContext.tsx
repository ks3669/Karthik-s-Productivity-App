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
import { getScopedStorageKey } from '../../core/storage/scope';
import { setAmbientSound, type AmbientSoundMode } from './utils/ambient';
import { playCompletionChime } from './utils/sound';

export type PomodoroMode = 'focus' | 'short' | 'long';

export const MODE_LABELS: Record<PomodoroMode, string> = {
  focus: 'Focus',
  short: 'Short Break',
  long: 'Long Break'
};

const POMODORO_STORAGE_KEY = STORAGE_KEYS.POMODORO_STATE;
const POMODORO_HISTORY_KEY = STORAGE_KEYS.POMODORO_HISTORY;

type DailyHistoryMap = Record<string, { minutes: number; sessions: number }>;

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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
}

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
    const raw = saved ? JSON.stringify(saved) : window.localStorage.getItem(getScopedStorageKey(POMODORO_STORAGE_KEY));
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedPomodoroState>;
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

    if (isRunning && endTime !== null) {
      const leftMs = endTime - Date.now();
      if (leftMs > 0) {
        remainingSeconds = Math.ceil(leftMs / 1000);
      } else {
        isRunning = false;
        endTime = null;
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
      taskLabel: typeof parsed.taskLabel === 'string' ? parsed.taskLabel : ''
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function notifySessionFinished(completedMode: PomodoroMode, taskLabel: string) {
  const isFocus = completedMode === 'focus';
  const title = isFocus ? '🍅 Focus sprint complete!' : '⏱ Break complete!';
  const body = isFocus
    ? taskLabel.trim()
      ? `Finished: ${taskLabel.trim()} — time for a break.`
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
  completedFocusSessions: number;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean | ((prev: boolean) => boolean)) => void;
  ambientMode: AmbientSoundMode;
  cycleAmbientMode: () => void;
  todayFocusMinutes: number;
  todayFocusSessions: number;
  autoStart: boolean;
  setAutoStart: (v: boolean) => void;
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
  const [ambientMode, setAmbientMode] = useState<AmbientSoundMode>('off');
  const [todayHistory, setTodayHistory] = useState<{ minutes: number; sessions: number }>(() => {
    try {
      const raw = window.localStorage.getItem(getScopedStorageKey(POMODORO_HISTORY_KEY));
      if (raw) {
        const map = JSON.parse(raw) as DailyHistoryMap;
        const entry = map[getTodayDateKey()];
        if (entry) return entry;
      }
    } catch {
      // Ignore.
    }
    return { minutes: 0, sessions: 0 };
  });
  const [autoStart, setAutoStartState] = useState<boolean>(init.autoStart);
  const [taskLabel, setTaskLabelState] = useState<string>(init.taskLabel);
  const [lastCompletedSprint, setLastCompletedSprint] = useState<{
    taskLabel: string;
    minutes: number;
  } | null>(null);

  const endTimeRef = useRef<number | null>(init.endTime);
  const soundEnabledRef = useRef(soundEnabled);
  const autoStartRef = useRef(autoStart);
  const hasMountedPersistRef = useRef(false);

  soundEnabledRef.current = soundEnabled;
  autoStartRef.current = autoStart;

  const totalSeconds = durations[currentMode] * 60;

  useEffect(() => {
    document.body.setAttribute('data-mode', currentMode);
  }, [currentMode]);

  useEffect(() => {
    let mounted = true;
    const loadHistory = () => {
      localStore.get<DailyHistoryMap>(POMODORO_HISTORY_KEY, {}).then((map) => {
        if (!mounted) return;
        const entry = map[getTodayDateKey()];
        setTodayHistory(entry || { minutes: 0, sessions: 0 });
      });
    };
    const loadScopedPomodoro = async () => {
      loadHistory();
      const saved = await localStore.get<PersistedPomodoroState | undefined>(POMODORO_STORAGE_KEY, undefined);
      if (!mounted) return;
      if (!endTimeRef.current) {
        const next = loadInitialPomodoroState(saved);
        hasMountedPersistRef.current = false;
        setDurations(next.durations);
        setCurrentMode(next.currentMode);
        setRemainingSeconds(next.remainingSeconds);
        setIsRunning(next.isRunning);
        endTimeRef.current = next.endTime;
        setCompletedFocusSessions(next.completedFocusSessions);
        setSoundEnabledState(next.soundEnabled);
        setAutoStartState(next.autoStart);
        setTaskLabelState(next.taskLabel);
      }
    };
    void loadScopedPomodoro();
    window.addEventListener('playground:storage-scope-changed', loadScopedPomodoro);
    return () => {
      mounted = false;
      window.removeEventListener('playground:storage-scope-changed', loadScopedPomodoro);
    };
  }, []);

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
    if (!hasMountedPersistRef.current) {
      hasMountedPersistRef.current = true;
      return;
    }
    const snapshot: PersistedPomodoroState = {
      durations,
      currentMode,
      remainingSeconds: stoppedSeconds ?? Math.max(
        0, Math.ceil(((endTimeRef.current ?? Date.now()) - Date.now()) / 1000)
      ),
      isRunning,
      endTime: endTimeRef.current,
      completedFocusSessions,
      soundEnabled,
      autoStart,
      taskLabel
    };
    void localStore.set(POMODORO_STORAGE_KEY, snapshot);
  }, [
    autoStart,
    completedFocusSessions,
    currentMode,
    durations,
    isRunning,
    stoppedSeconds,
    soundEnabled,
    taskLabel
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
      setRemainingSeconds(durations[mode] * 60);
    },
    [durations, stopTimer]
  );

  const advanceSession = useCallback(
    (completedNormally: boolean) => {
      stopTimer();
      if (completedNormally) {
        notifySessionFinished(currentMode, taskLabel);
      }

      if (currentMode === 'focus') {
        const nextCount = completedNormally ? completedFocusSessions + 1 : completedFocusSessions;
        if (completedNormally) {
          setCompletedFocusSessions(nextCount);
          setLastCompletedSprint({ taskLabel, minutes: durations.focus });
          const addedMin = durations.focus;
          const dateKey = getTodayDateKey();
          setTodayHistory((prev) => ({
            minutes: prev.minutes + addedMin,
            sessions: prev.sessions + 1
          }));
          void localStore.get<DailyHistoryMap>(POMODORO_HISTORY_KEY, {}).then((map) => {
            const cur = map[dateKey] || { minutes: 0, sessions: 0 };
            const updated: DailyHistoryMap = {
              ...map,
              [dateKey]: {
                minutes: cur.minutes + addedMin,
                sessions: cur.sessions + 1
              }
            };
            void localStore.set(POMODORO_HISTORY_KEY, updated);
          });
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
    [completedFocusSessions, currentMode, durations, stopTimer, taskLabel]
  );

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
    setRemainingSeconds(durations[currentMode] * 60);
  }, [currentMode, durations, stopTimer]);

  const updateDuration = useCallback(
    (mode: PomodoroMode, rawValue: string, fallback: number) => {
      const parsed = parseInt(rawValue, 10);
      const clamped = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 90) : fallback;
      setDurations((prev) => ({ ...prev, [mode]: clamped }));
      if (currentMode === mode && !isRunning) {
        setRemainingSeconds(clamped * 60);
      }
    },
    [currentMode, isRunning]
  );

  useEffect(() => {
    if (!isRunning) return;
    let id: number;
    const tick = () => {
      if (endTimeRef.current === null) return;
      const leftMs = Math.max(0, endTimeRef.current - Date.now());
      const nextSeconds = Math.ceil(leftMs / 1000);
      setRemainingSeconds(nextSeconds);
      if (leftMs <= 0) {
        playCompletionChime(soundEnabledRef.current);
        advanceSession(true);
      } else {
        // Wake at the next displayed second, even after a delayed background tick.
        id = window.setTimeout(tick, leftMs % 1000 || 1000);
      }
    };
    tick();
    return () => window.clearTimeout(id);
  }, [advanceSession, isRunning]);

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
        completedFocusSessions,
        soundEnabled,
        setSoundEnabled,
        ambientMode,
        cycleAmbientMode,
        todayFocusMinutes: todayHistory.minutes,
        todayFocusSessions: todayHistory.sessions,
        autoStart,
        setAutoStart,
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
