import { useCallback, useEffect, useState } from 'react';
import { createScheduledRemindersBatch } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getActiveUserScopeId, getLocalStorageJson } from '../../core/storage/scope';
import {
  EMPTY_EMAIL_REVIEW_STATE,
  type EmailReminderCandidate,
  type EmailReviewState
} from './types';

// Preserve pending items from earlier versions without importing new email.
const EMAIL_REVIEW_KEY = STORAGE_KEYS.EMAIL_REVIEW;
const REVIEW_EVENT = 'playground:email-review-updated';

async function persistReviewState(next: EmailReviewState): Promise<void> {
  const owner = getActiveUserScopeId();
  await localStore.set(EMAIL_REVIEW_KEY, next);
  if (owner !== getActiveUserScopeId()) return;
  window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: next }));
}

export function useEmailReview() {
  const [firstOwner] = useState(getActiveUserScopeId);
  const [state, setState] = useState<EmailReviewState>(() => {
    const cached = getLocalStorageJson<EmailReviewState | null>(EMAIL_REVIEW_KEY, null);
    return cached && typeof cached === 'object' ? cached : EMPTY_EMAIL_REVIEW_STATE;
  });

  useEffect(() => {
    let mounted = true;
    let generation = 0;
    let owner = firstOwner;
    const load = () => {
      const expected = ++generation;
      // Only what belongs to somebody else goes at once. The rest stays until it is read again, or it would blink.
      if (owner !== getActiveUserScopeId()) setState(EMPTY_EMAIL_REVIEW_STATE);
      owner = getActiveUserScopeId();
      localStore
        .get<EmailReviewState>(EMAIL_REVIEW_KEY, EMPTY_EMAIL_REVIEW_STATE)
        .then((loaded) => {
          if (mounted && expected === generation && loaded && typeof loaded === 'object') {
            // Progress from older releases cannot resume after a reload.
            setState(loaded.status === 'scanning' ? { ...loaded, status: 'idle' } : loaded);
          }
        });
    };
    load();

    const onLocalUpdate = (ev: Event) => {
      const custom = ev as CustomEvent<EmailReviewState>;
      if (custom.detail && mounted) {
        generation++;
        setState(custom.detail);
      }
    };

    window.addEventListener(REVIEW_EVENT, onLocalUpdate);
    window.addEventListener('playground:storage-scope-changed', load);
    return () => {
      mounted = false;
      window.removeEventListener(REVIEW_EVENT, onLocalUpdate);
      window.removeEventListener('playground:storage-scope-changed', load);
    };
  }, [firstOwner]);

  const approveCandidate = useCallback(
    async (id: string) => {
      const owner = getActiveUserScopeId();
      const target = state.items.find((i) => i.id === id);
      if (!target) return;
      await createScheduledRemindersBatch([
        {
          title: target.title,
          date: target.date,
          time: target.time,
          tag: target.tag
        }
      ]);
      if (owner !== getActiveUserScopeId()) return;
      const remaining = state.items.filter((i) => i.id !== id);
      const next: EmailReviewState = {
        ...state,
        status: remaining.length > 0 ? 'ready' : 'idle',
        updatedAt: Date.now(),
        items: remaining
      };
      setState(next);
      await persistReviewState(next);
    },
    [state]
  );

  const approveAllCandidates = useCallback(async () => {
    if (state.items.length === 0) return;
    const owner = getActiveUserScopeId();
    await createScheduledRemindersBatch(
      state.items.map((item) => ({
        title: item.title,
        date: item.date,
        time: item.time,
        tag: item.tag
      }))
    );
    if (owner !== getActiveUserScopeId()) return;
    const next: EmailReviewState = {
      ...EMPTY_EMAIL_REVIEW_STATE,
      updatedAt: Date.now()
    };
    setState(next);
    await persistReviewState(next);
  }, [state.items]);

  const dismissCandidate = useCallback(
    async (id: string) => {
      const remaining = state.items.filter((i) => i.id !== id);
      const next: EmailReviewState = {
        ...state,
        status: remaining.length > 0 ? 'ready' : 'idle',
        updatedAt: Date.now(),
        items: remaining
      };
      setState(next);
      await persistReviewState(next);
    },
    [state]
  );

  const clearReviewQueue = useCallback(async () => {
    const next: EmailReviewState = {
      ...EMPTY_EMAIL_REVIEW_STATE,
      updatedAt: Date.now()
    };
    setState(next);
    await persistReviewState(next);
  }, []);

  const updateCandidate = useCallback(
    async (
      id: string,
      patch: Partial<Pick<EmailReminderCandidate, 'title' | 'date' | 'time' | 'tag'>>
    ) => {
      const updatedItems = state.items.map((item) =>
        item.id === id
          ? {
              ...item,
              ...patch,
              title: (patch.title ?? item.title).slice(0, 120)
            }
          : item
      );
      const next: EmailReviewState = {
        ...state,
        updatedAt: Date.now(),
        items: updatedItems
      };
      setState(next);
      await persistReviewState(next);
    },
    [state]
  );

  return {
    reviewState: state,
    updateCandidate,
    approveCandidate,
    approveAllCandidates,
    dismissCandidate,
    clearReviewQueue
  };
}
