import { useCallback, useEffect, useRef, useState } from 'react';
import { requestAiScheduleFallback } from './aiFallback';
import { predictLocalSchedule } from './registry';
import type { LocalSchedulePrediction, ScheduleSuggestion } from './types';

const PREDICT_DEBOUNCE_MS = 180;
const MIN_TITLE_LENGTH = 3;

export interface SmartScheduleState {
  status: 'idle' | 'local-confident' | 'local-unsure' | 'ai-loading' | 'ai-ready' | 'ai-error';
  prediction: LocalSchedulePrediction | null;
  suggestion: ScheduleSuggestion | null;
  aiMessage: string | null;
  askAi: () => void;
  dismiss: () => void;
}

export function useSmartSchedule(title: string, enabled: boolean): SmartScheduleState {
  const [status, setStatus] = useState<SmartScheduleState['status']>('idle');
  const [prediction, setPrediction] = useState<LocalSchedulePrediction | null>(null);
  const [suggestion, setSuggestion] = useState<ScheduleSuggestion | null>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [dismissedFor, setDismissedFor] = useState<string>('');

  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const trimmed = title.trim();

  useEffect(() => {
    const reqId = ++reqSeqRef.current;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setAiMessage(null);

    if (!enabled || trimmed.length < MIN_TITLE_LENGTH || dismissedFor === trimmed) {
      setStatus('idle');
      setPrediction(null);
      setSuggestion(null);
      return;
    }

    const timerId = window.setTimeout(() => {
      void predictLocalSchedule(trimmed)
        .then((pred) => {
          if (reqId !== reqSeqRef.current) return;
          setPrediction(pred);
          if (pred.isConfident) {
            setStatus('local-confident');
            setSuggestion({
              source: 'local-ml',
              timeOfDay: pred.tod3.label,
              dayType: pred.day.label,
              location: pred.loc.confident ? pred.loc.label : null,
              confidence: pred.tod3.confident ? pred.tod3.confidence : pred.day.confidence
            });
          } else {
            setStatus('local-unsure');
            setSuggestion(null);
          }
        })
        .catch(() => {
          if (reqId !== reqSeqRef.current) return;
          setStatus('local-unsure');
          setPrediction(null);
          setSuggestion(null);
        });
    }, PREDICT_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [trimmed, enabled, dismissedFor]);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  const askAi = useCallback(() => {
    if (!enabled || trimmed.length < MIN_TITLE_LENGTH) return;
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqSeqRef.current;

    setStatus('ai-loading');
    setAiMessage(null);

    void requestAiScheduleFallback(trimmed, controller.signal)
      .then((res) => {
        if (reqId !== reqSeqRef.current) return;
        if (res.status === 'ok') {
          setSuggestion(res.suggestion);
          setStatus('ai-ready');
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

  return { status, prediction, suggestion, aiMessage, askAi, dismiss };
}
