import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveUserScopeId } from '../../core/storage/scope';
import type { ReminderCategory } from '../../domain/reminders/types';
import { getCachedLocalEmbedding, type ModelLoadState } from './engines/bgeEngine';
import { listPersonalMemories, resolvePersonalCategoryMatch } from './memory/personalMemory';
import {
  enableLocalMl,
  isLocalMlEnabled,
  loadActivePredictor,
  predictLocalSchedule,
  subscribeBgeState
} from './registry';
import { extractExplicitSchedule } from './scheduleMapper';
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
    | 'model-error';
  suggestion: ScheduleSuggestion | null;
  /** The model is still thinking about a category for exactly these words. */
  isGuessing: boolean;
  downloadProgress: number;
  canEnable: boolean;
  enableModel: () => void;
}

export function useSmartSchedule(
  title: string,
  enabled: boolean
): SmartScheduleState {
  const [status, setStatus] = useState<SmartScheduleState['status']>('idle');
  const [suggestion, setSuggestion] = useState<ScheduleSuggestion | null>(null);
  const [modelState, setModelState] = useState<ModelLoadState>({ status: 'disabled' });
  const [optInTick, setOptInTick] = useState(0);
  /** The words everything below is about. Right after a new letter it is still about the words before. */
  const [about, setAbout] = useState('');
  const [guessedFor, setGuessedFor] = useState('');

  const reqSeqRef = useRef(0);
  const trimmed = title.trim();
  const loadFailed = modelState.status === 'error';

  useEffect(() => {
    return subscribeBgeState(setModelState);
  }, []);

  // The part that knows the categories is a file of its own. It is there before the first words are.
  useEffect(() => {
    if (isLocalMlEnabled()) loadActivePredictor().catch(() => {});
  }, [optInTick]);

  useEffect(() => {
    const reqId = ++reqSeqRef.current;
    setAbout(trimmed);
    if (!enabled || trimmed.length < MIN_TITLE_LENGTH) {
      setStatus('idle');
      setSuggestion(null);
      return;
    }

    // Clear the previous title before the debounce period, including its Apply action.
    const explicit = extractExplicitSchedule(trimmed);
    const active = isLocalMlEnabled();
    const detected: ScheduleSuggestion | null = explicit ? {
      source: 'detected',
      schedule: explicit.schedule,
      displayLabel: explicit.displayLabel,
      category: null,
      dayType: null,
      confidence: null,
      cleanedTitle: explicit.cleanedTitle ?? null
    } : null;
    setSuggestion(detected);
    setStatus(detected ? 'ready' : active ? 'idle' : 'needs-opt-in');
    if (loadFailed) {
      if (!explicit) setStatus('model-error');
      return;
    }

    if (!active) return;

    const timerId = window.setTimeout(() => {
      if (reqId !== reqSeqRef.current) return;
      void predictLocalSchedule(trimmed)
        .then(async (pred) => {
          if (reqId !== reqSeqRef.current) return;
          let category: ReminderCategory | null = pred.category.confident ? pred.category.label : null;
          let confidence: number | null = category ? pred.category.confidence : null;
          let personalized = false;

          // Check on-device personal feedback memory first (zero extra worker calls).
          const cachedVec = getCachedLocalEmbedding(trimmed);
          if (cachedVec) {
            const scopeId = getActiveUserScopeId() || 'guest';
            const memories = await listPersonalMemories(scopeId);
            if (reqId !== reqSeqRef.current) return;
            const resolution = resolvePersonalCategoryMatch(cachedVec, memories, {
              candidateCategory: category
            });
            if (resolution.kind === 'override') {
              category = resolution.category;
              confidence = resolution.score;
              personalized = true;
            } else if (resolution.kind === 'suppress') {
              category = null;
              confidence = null;
            }
          }

          setGuessedFor(trimmed);
          // Never guess a default date or time when the reminder is generic.
          if (!category && !explicit) {
            setStatus('unsure');
            return;
          }
          setSuggestion({
            source: explicit ? 'detected' : 'local-ml',
            schedule: explicit?.schedule ?? null,
            displayLabel: explicit?.displayLabel ?? null,
            category,
            dayType: null,
            confidence,
            cleanedTitle: explicit?.cleanedTitle ?? null,
            ...(personalized ? { personalized: true } : {})
          });
          setStatus('ready');
        })
        .catch(() => {
          if (reqId !== reqSeqRef.current) return;
          setGuessedFor(trimmed);
          if (!explicit) setStatus('model-error');
        });
    }, PREDICT_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [trimmed, enabled, optInTick, loadFailed]);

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

  const downloadProgress = modelState.status === 'downloading' ? modelState.progress : 0;
  const waiting = enabled && trimmed.length >= MIN_TITLE_LENGTH &&
    (status === 'needs-opt-in' || status === 'idle' || status === 'downloading');
  const effectiveStatus = waiting && modelState.status === 'downloading' ? 'downloading' : status;
  const canEnable = !isLocalMlEnabled() && modelState.status !== 'downloading';

  const isStale = about !== trimmed;
  return {
    status: isStale ? 'idle' : effectiveStatus,
    suggestion: isStale ? null : suggestion,
    isGuessing: enabled && trimmed.length >= MIN_TITLE_LENGTH && guessedFor !== trimmed && !loadFailed && isLocalMlEnabled(),
    downloadProgress,
    canEnable,
    enableModel
  };
}
