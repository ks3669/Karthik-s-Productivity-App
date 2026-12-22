import { useCallback, useEffect, useRef, useState } from 'react';
import { categoryCue } from './categoryCue';
import { requestAiScheduleFallback } from './aiFallback';
import type { ModelLoadState } from './engines/bgeEngine';
import {
  enableLocalMl,
  isLocalMlEnabled,
  predictLocalSchedule,
  subscribeBgeState
} from './registry';
import { extractExplicitSchedule, resolveSuggestedDate } from './scheduleMapper';
import type { ScheduleSuggestion } from './types';

const PREDICT_DEBOUNCE_MS = 220;
const MIN_TITLE_LENGTH = 3;

export interface SmartScheduleState {
  status:
    | 'idle'
    | 'ready'
    | 'needs-opt-in'
    | 'downloading'
    | 'unsure'
    | 'model-error'
    | 'ai-loading'
    | 'ai-error';
  suggestion: ScheduleSuggestion | null;
  downloadProgress: number;
  aiMessage: string | null;
  canEnable: boolean;
  enableModel: () => void;
  askAi: () => void;
  dismiss: () => void;
}

export function useSmartSchedule(
  title: string,
  enabled: boolean
): SmartScheduleState {
  const [status, setStatus] = useState<SmartScheduleState['status']>('idle');
  const [suggestion, setSuggestion] = useState<ScheduleSuggestion | null>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [dismissedFor, setDismissedFor] = useState<string>('');
  const [modelState, setModelState] = useState<ModelLoadState>({ status: 'disabled' });
  const [optInTick, setOptInTick] = useState(0);

  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const trimmed = title.trim();
  const loadFailed = modelState.status === 'error';

  useEffect(() => {
    return subscribeBgeState(setModelState);
  }, []);

  useEffect(() => {
    const reqId = ++reqSeqRef.current;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setAiMessage(null);

    if (!enabled || trimmed.length < MIN_TITLE_LENGTH || dismissedFor === trimmed) {
      setStatus('idle');
      setSuggestion(null);
      return;
    }

    // Clear the previous title before the debounce period, including its Apply action.
    const explicit = extractExplicitSchedule(trimmed);
    const active = isLocalMlEnabled();
    const cue = active ? categoryCue(trimmed) : null;
    const detected: ScheduleSuggestion | null = explicit || cue ? {
      source: 'detected',
      schedule: explicit?.schedule ?? null,
      displayLabel: explicit?.displayLabel ?? null,
      category: cue,
      dayType: null,
      confidence: null
    } : null;
    setSuggestion(detected);
    setStatus(detected ? 'ready' : active ? 'idle' : 'needs-opt-in');
    if (cue) return;
    if (loadFailed) {
      if (!explicit) setStatus('model-error');
      return;
    }

    if (!active) return;

    const timerId = window.setTimeout(() => {
      if (reqId !== reqSeqRef.current) return;
      void predictLocalSchedule(trimmed)
        .then((pred) => {
          if (reqId !== reqSeqRef.current) return;
          const category = pred.category.confident ? pred.category.label : null;
          const day = !explicit && pred.day.confident ? pred.day.label : null;
          if (!category && !day && !explicit) {
            setStatus('unsure');
            return;
          }
          const date = day ? resolveSuggestedDate(day) : null;
          setSuggestion({
            source: explicit ? 'detected' : 'local-ml',
            schedule: explicit?.schedule ?? (date ? { date: date.iso, time: null, repeat: 'none' } : null),
            displayLabel: explicit?.displayLabel ?? date?.label ?? null,
            category,
            dayType: day,
            confidence: category ? pred.category.confidence : day ? pred.day.confidence : null
          });
          setStatus('ready');
        })
        .catch(() => {
          if (reqId === reqSeqRef.current && !explicit) setStatus('model-error');
        });
    }, PREDICT_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [trimmed, enabled, dismissedFor, optInTick, loadFailed]);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const enableModel = useCallback(() => {
    const reqId = ++reqSeqRef.current;
    setStatus('downloading');
    void enableLocalMl()
      .then(() => {
        if (reqId === reqSeqRef.current) setStatus('idle');
        setOptInTick((n) => n + 1);
      })
      .catch(() => {
        if (reqId === reqSeqRef.current) setStatus('model-error');
      });
  }, []);

  const askAi = useCallback(() => {
    if (!enabled || trimmed.length < MIN_TITLE_LENGTH) return;
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqSeqRef.current;

    const explicit = extractExplicitSchedule(trimmed);
    setStatus('ai-loading');
    setAiMessage(null);

    void requestAiScheduleFallback(trimmed, controller.signal)
      .then((res) => {
        if (reqId !== reqSeqRef.current) return;
        if (res.status === 'ok') {
          setSuggestion(
            explicit
              ? {
                  ...res.suggestion,
                  source: 'detected',
                  schedule: explicit.schedule,
                  displayLabel: explicit.displayLabel
                }
              : res.suggestion
          );
          setStatus('ready');
          return;
        }
        if (res.status === 'auth-required') {
          setAiMessage('Sign in to ask AI, or pick a time.');
          setStatus('ai-error');
          return;
        }
        setAiMessage(res.message);
        setStatus('ai-error');
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (reqId !== reqSeqRef.current) return;
        setAiMessage('Could not reach AI right now.');
        setStatus('ai-error');
      });
  }, [enabled, trimmed]);

  const dismiss = useCallback(() => {
    setDismissedFor(trimmed);
    setStatus('idle');
    setSuggestion(null);
    setAiMessage(null);
  }, [trimmed]);

  const downloadProgress = modelState.status === 'downloading' ? modelState.progress : 0;
  const waiting = enabled && trimmed.length >= MIN_TITLE_LENGTH && dismissedFor !== trimmed &&
    (status === 'needs-opt-in' || status === 'idle' || status === 'downloading');
  const effectiveStatus = waiting && modelState.status === 'downloading' ? 'downloading' : status;
  const canEnable = !isLocalMlEnabled() && modelState.status !== 'downloading';

  return {
    status: effectiveStatus,
    suggestion,
    downloadProgress,
    aiMessage,
    canEnable,
    enableModel,
    askAi,
    dismiss
  };
}
