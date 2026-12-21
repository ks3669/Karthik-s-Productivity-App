import { useCallback, useEffect, useState } from 'react';
import { getValidSupabaseAccessToken } from '../../core/auth/supabaseAuthAdapter';
import { createScheduledRemindersBatch } from '../../core/bridge/playgroundBridge';
import { isCloudSyncConfigured } from '../../core/storage/cloudSyncAdapter';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getActiveUserScopeId, getLocalStorageJson } from '../../core/storage/scope';
import { toIsoDate } from '../../domain/reminders/schedule';
import {
  EMPTY_EMAIL_REVIEW_STATE,
  type EmailReminderCandidate,
  type EmailReviewState
} from './types';
import {
  localExtractGmailReminders,
  parseAndFilterGmailExport
} from './utils/gmailParser';

const EMAIL_REVIEW_KEY = STORAGE_KEYS.EMAIL_REVIEW;
// The scan can outlive the Gmail page, but must never outlive its account.
let currentScan: { owner: string | null; previous: EmailReviewState; controller: AbortController; state: EmailReviewState } | undefined;
const REVIEW_EVENT = 'playground:email-review-updated';

async function persistReviewState(next: EmailReviewState): Promise<void> {
  const owner = getActiveUserScopeId();
  await localStore.set(EMAIL_REVIEW_KEY, next);
  if (owner !== getActiveUserScopeId()) return;
  window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: next }));
}

export function useEmailReview() {
  const [state, setState] = useState<EmailReviewState>(() => {
    const cached = getLocalStorageJson<EmailReviewState | null>(EMAIL_REVIEW_KEY, null);
    return cached && typeof cached === 'object' ? cached : EMPTY_EMAIL_REVIEW_STATE;
  });

  useEffect(() => {
    let mounted = true;
    let generation = 0;
    const load = () => {
      const expected = ++generation;
      if (currentScan && currentScan.owner === getActiveUserScopeId()) {
        setState(currentScan.state);
        return;
      }
      setState(EMPTY_EMAIL_REVIEW_STATE);
      localStore
        .get<EmailReviewState>(EMAIL_REVIEW_KEY, EMPTY_EMAIL_REVIEW_STATE)
        .then((loaded) => {
          if (mounted && expected === generation && !currentScan && loaded && typeof loaded === 'object') {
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
  }, []);

  /**
   * Parses the Gmail file locally in streaming chunks, filters to recent actionable
   * messages, runs compact AI extraction, and immediately discards all raw email data.
   */
  const runGmailFileImport = useCallback(
    async (file: File, windowDays = 7): Promise<EmailReviewState> => {
      const scanningState: EmailReviewState = {
        status: 'scanning',
        updatedAt: Date.now(),
        windowDays,
        scannedTotal: 0,
        recentCount: 0,
        filteredCount: 0,
        items: state.items
      };
      if (currentScan) return currentScan.state;
      const controller = new AbortController();
      const { signal } = controller;
      const owner = getActiveUserScopeId();
      const abandon = () => {
        if (owner === getActiveUserScopeId()) return;
        controller.abort();
        if (currentScan?.controller === controller) currentScan = undefined;
      };
      window.addEventListener('playground:storage-scope-changed', abandon);
      currentScan = { owner, controller, previous: state, state: scanningState };
      window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: scanningState }));

      try {
        const { scannedTotal, recentCount, filtered } = await parseAndFilterGmailExport(file, {
          windowDays, signal
        });
        signal.throwIfAborted();

        let extracted: EmailReminderCandidate[] = [];
        let source: EmailReviewState['source'] = 'local';
        let cached = false;

        if (filtered.length > 0) {
          const todayIso = toIsoDate(new Date());
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          let canCallAi = true;

          if (isCloudSyncConfigured()) {
            const token = await getValidSupabaseAccessToken();
            if (!token) {
              canCallAi = false;
            } else {
              headers.Authorization = `Bearer ${token}`;
            }
          }

          signal.throwIfAborted();
          if (canCallAi) {
            try {
              const compactForApi = filtered.map((e) => ({
                subject: e.subject,
                from: e.from,
                sentIso: e.sentIso,
                snippet: e.snippet
              }));
              const res = await fetch('/api/gmail-extract', {
                method: 'POST',
                headers,
                signal,
                body: JSON.stringify({ todayIso, emails: compactForApi })
              });
              if (res.ok) {
                const data = (await res.json()) as {
                  ok?: boolean;
                  available?: boolean;
                  cached?: boolean;
                  result?: {
                    source?: EmailReviewState['source'];
                    reminders?: EmailReminderCandidate[];
                  };
                };
                if (data.ok && data.available && Array.isArray(data.result?.reminders)) {
                  extracted = data.result.reminders;
                  source = data.result.source || 'gemini';
                  cached = Boolean(data.cached);
                }
              }
            } catch {
              // Fall back cleanly to local $0 extractor.
            }
          }

          if (extracted.length === 0 && source === 'local') {
            extracted = localExtractGmailReminders(filtered);
          }
        }

        signal.throwIfAborted();
        // Merge with any previously unreviewed items (avoiding exact title+date duplicates).
        const existingKeys = new Set(
          state.items.map((i) => `${i.title.toLowerCase()}|${i.date ?? ''}`)
        );
        const freshItems = extracted.filter(
          (i) => !existingKeys.has(`${i.title.toLowerCase()}|${i.date ?? ''}`)
        );

        const doneState: EmailReviewState = {
          status: 'ready',
          updatedAt: Date.now(),
          windowDays,
          scannedTotal,
          recentCount,
          filteredCount: filtered.length,
          source,
          cached,
          items: [...freshItems, ...state.items].slice(0, 24)
        };
        setState(doneState);
        await persistReviewState(doneState);
        return doneState;
      } catch (err) {
        if (signal.aborted) return state;
        const errorState: EmailReviewState = {
          status: 'error',
          updatedAt: Date.now(),
          windowDays,
          scannedTotal: 0,
          recentCount: 0,
          filteredCount: 0,
          error: err instanceof Error ? err.message : 'Could not scan Gmail export file.',
          items: state.items
        };
        window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: errorState }));
        return errorState;
      } finally {
        window.removeEventListener('playground:storage-scope-changed', abandon);
        if (currentScan?.controller === controller) currentScan = undefined;
      }
    },
    [state]
  );

  const approveCandidate = useCallback(
    async (id: string) => {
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
    await createScheduledRemindersBatch(
      state.items.map((item) => ({
        title: item.title,
        date: item.date,
        time: item.time,
        tag: item.tag
      }))
    );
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
    cancelScan: () => {
      if (!currentScan) return;
      const previous = currentScan.previous;
      currentScan.controller.abort();
      currentScan = undefined;
      window.dispatchEvent(new CustomEvent(REVIEW_EVENT, { detail: previous }));
    },
    runGmailFileImport,
    updateCandidate,
    approveCandidate,
    approveAllCandidates,
    dismissCandidate,
    clearReviewQueue
  };
}
