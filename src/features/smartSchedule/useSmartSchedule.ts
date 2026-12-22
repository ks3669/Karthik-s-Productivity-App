import { useCallback, useEffect, useRef, useState } from 'react';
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
    | 'ai-loading'
    | 'ai-error';
  suggestion: ScheduleSuggestion | null;
  downloadProgress: number;
  aiMessage: string | null;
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

    // Tier 1: Deterministic explicit date/time parser runs immediately ($0, 100% accurate).
    const explicit = extractExplicitSchedule(trimmed);

    const mlActive = isLocalMlEnabled();
    if (!mlActive) {
      if (explicit) {
        setSuggestion({
          source: 'detected',
          schedule: explicit.schedule,
          displayLabel: explicit.displayLabel,
          category: null,
          dayType: null,
          confidence: 1
        });
        setStatus('ready');
      } else {
        setSuggestion(null);
        setStatus('needs-opt-in');
      }
      return;
    }

    // Show explicit date/time right away while BGE-small predicts category (+ day hint if needed).
    if (explicit) {
      setSuggestion({
        source: 'detected',
        schedule: explicit.schedule,
        displayLabel: explicit.displayLabel,
        category: null,
        dayType: null,
        confidence: 1
      });
      setStatus('ready');
    }

    const timerId = window.setTimeout(() => {
      void predictLocalSchedule(trimmed)
        .then((pred) => {
          if (reqId !== reqSeqRef.current) return;
          const cat = pred.category.confident ? pred.category.label : null;
          const day = !explicit && pred.day.confident ? pred.day.label : null;

          if (explicit) {
            setSuggestion({
              source: 'detected',
              schedule: explicit.schedule,
              displayLabel: explicit.displayLabel,
              category: cat,
              dayType: null,
              confidence: cat ? pred.category.confidence : 1
            });
            setStatus('ready');
            return;
          }

          if (cat || day) {
            const resolvedDay = day ? resolveSuggestedDate(day) : null;
            setSuggestion({
              source: 'local-ml',
              schedule: resolvedDay
                ? { date: resolvedDay.iso, time: null, repeat: 'none' }
                : null,
              displayLabel: resolvedDay ? resolvedDay.label : null,
              category: cat,
              dayType: day,
              confidence: cat ? pred.category.confidence : pred.day.confidence
            });
            setStatus('ready');
            return;
          }

          setSuggestion(null);
          setStatus('unsure');
        })
        .catch(() => {
          if (reqId !== reqSeqRef.current) return;
          if (!explicit) {
            setSuggestion(null);
            setStatus('unsure');
          }
        });
    }, PREDICT_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [trimmed, enabled, dismissedFor, optInTick]);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const enableModel = useCallback(() => {
    setStatus('downloading');
    void enableLocalMl()
      .then(() => {
        setOptInTick((n) => n + 1);
      })
      .catch((err: unknown) => {
        setAiMessage(err instanceof Error ? err.message : 'Could not download smart model.');
        setStatus('ai-error');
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
  const effectiveStatus =
    status === 'downloading' ||
    (modelState.status === 'downloading' && (status === 'needs-opt-in' || status === 'unsure' || (status === 'idle' && enabled && trimmed.length >= MIN_TITLE_LENGTH && dismissedFor !== trimmed)))
      ? 'downloading'
      : status;

  return {
    status: effectiveStatus,
    suggestion,
    downloadProgress,
    aiMessage,
    enableModel,
    askAi,
    dismiss
  };
}
