import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAuth } from '../auth/AuthContext';
import { getValidSupabaseAccessToken } from '../auth/supabaseAuthAdapter';
import { isCloudSyncConfigured } from '../storage/cloudSyncAdapter';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore, syncUserWorkspaceNow, waitForInflightSync } from '../storage/localStore';
import { getActiveUserScopeId } from '../storage/scope';
import { useOptionalAppTheme } from '../theme/ThemeContext';
import { buildBriefingInput, type BriefingContextPayload, type DailyBriefing } from './buildBriefingContext';

const BRIEFING_CACHE_KEY = STORAGE_KEYS.BRIEFING_CACHE;
const AI_UNAVAILABLE_BACKOFF_MS = 10 * 60 * 1000;
const AUTO_AI_COOLDOWN_MS = 45 * 1000;
const DATA_CHANGE_DEBOUNCE_MS = 2000;

function toCompactAiPayload(payload: BriefingContextPayload) {
  return {
    today: payload.today,
    tomorrow: payload.tomorrow,
    pomodoro: payload.pomodoro,
    dueToday: payload.dueToday.map((r) => ({
      title: r.title,
      ...(r.time ? { time: r.time } : {}),
      tag: r.tag,
      ...(r.subs.length > 0 ? { subs: r.subs } : {})
    })),
    dueTomorrow: payload.dueTomorrow.map((r) => ({
      title: r.title,
      ...(r.time ? { time: r.time } : {}),
      tag: r.tag
    })),
    unscheduledActiveCount: payload.unscheduledActiveCount,
    notes: payload.notes
      .filter((n) => n.openChecks.length > 0)
      .map((n) => ({ title: n.title, openChecks: n.openChecks }))
  };
}
const AI_UNAVAILABLE_SESSION_KEY = 'karthik_pg_ai_unavailable_at_v1';

function wasAiRecentlyUnavailable(): boolean {
  try {
    const raw = window.sessionStorage.getItem(AI_UNAVAILABLE_SESSION_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < AI_UNAVAILABLE_BACKOFF_MS;
  } catch {
    return false;
  }
}

function markAiUnavailable(unavailable: boolean): void {
  try {
    if (unavailable) {
      window.sessionStorage.setItem(AI_UNAVAILABLE_SESSION_KEY, String(Date.now()));
    } else {
      window.sessionStorage.removeItem(AI_UNAVAILABLE_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

export function useDailyBriefing() {
  const auth = useOptionalAuth();
  const appTheme = useOptionalAppTheme();
  const authStatus = auth?.status;
  const authStatusRef = useRef(authStatus);
  authStatusRef.current = authStatus;
  const aiAutoEnabledRef = useRef(appTheme?.settings.aiAutoBriefing !== false);
  aiAutoEnabledRef.current = appTheme?.settings.aiAutoBriefing !== false;

  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const lastAutoAiCallRef = useRef<number>(0);
  const requestSeqRef = useRef<number>(0);

  const loadBriefing = useCallback(async ({ forceAi = false } = {}) => {
    const reqId = ++requestSeqRef.current;
    const scopeAtStart = getActiveUserScopeId();
    const isStale = () =>
      reqId !== requestSeqRef.current || getActiveUserScopeId() !== scopeAtStart;

    setIsRefreshing(true);
    try {
      if (forceAi && scopeAtStart) {
        await syncUserWorkspaceNow(scopeAtStart, { pushFirst: true });
        if (isStale()) return;
      } else if (!forceAi && authStatusRef.current === 'loading') {
        const { localFallback } = await buildBriefingInput();
        if (!isStale()) {
          setBriefing((prev) => prev ?? localFallback);
        }
        return;
      } else if (!forceAi && scopeAtStart) {
        await waitForInflightSync();
        if (isStale()) return;
      }

      const { payload, dateKey, fingerprint, localFallback } = await buildBriefingInput();
      if (isStale()) return;

      const cached = await localStore.get<DailyBriefing | null>(BRIEFING_CACHE_KEY, null);
      if (isStale()) return;

      const cacheValidForToday =
        Boolean(cached) &&
        cached?.dateKey === dateKey &&
        cached?.fingerprint === fingerprint;

      // Serve cached AI nudge while keeping today's/tomorrow's local stats fresh (0 AI calls).
      if (!forceAi && cacheValidForToday && cached) {
        setBriefing({
          ...localFallback,
          nudge: cached.nudge,
          source: cached.source,
          generatedAt: cached.generatedAt
        });
        setIsRefreshing(false);
        return;
      }

      setBriefing(localFallback);

      const inCooldown =
        !forceAi && Date.now() - lastAutoAiCallRef.current < AUTO_AI_COOLDOWN_MS;
      const skipUnavailable = !forceAi && wasAiRecentlyUnavailable();
      const skipManualOnly = !forceAi && !aiAutoEnabledRef.current;
      const hasScheduledItems = payload.dueToday.length > 0 || payload.dueTomorrow.length > 0;
      const skipEmptyAuto = !forceAi && !hasScheduledItems;

      if (inCooldown || skipUnavailable || skipManualOnly || skipEmptyAuto) {
        if (!isStale()) {
          await localStore.set(BRIEFING_CACHE_KEY, localFallback);
        }
        return;
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isCloudSyncConfigured()) {
        const token = await getValidSupabaseAccessToken();
        if (isStale()) return;
        if (!token) {
          // Guest users keep instant local summary without burning cloud Gemini quota.
          await localStore.set(BRIEFING_CACHE_KEY, localFallback);
          return;
        }
        headers.Authorization = `Bearer ${token}`;
      }

      lastAutoAiCallRef.current = Date.now();

      try {
        const res = await fetch('/api/briefing', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            payload: toCompactAiPayload(payload),
            fingerprint,
            force: forceAi
          })
        });
        if (isStale()) return;
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            available?: boolean;
            briefing?: { nudge?: string; source?: DailyBriefing['source'] };
          };
          if (isStale()) return;
          if (data.ok && data.available && data.briefing) {
            markAiUnavailable(false);
            const enhanced: DailyBriefing = {
              ...localFallback,
              dateKey,
              nudge: data.briefing.nudge || localFallback.nudge,
              source: data.briefing.source || 'local',
              generatedAt: Date.now()
            };
            setBriefing(enhanced);
            await localStore.set(BRIEFING_CACHE_KEY, enhanced);
            return;
          }
          if (data.ok && data.available === false) {
            markAiUnavailable(true);
          }
        } else if (res.status === 404 || res.status === 401 || res.status === 429) {
          markAiUnavailable(true);
        }
      } catch {
        // Offline or no AI provider configured — keep local fallback cleanly.
      }

      if (!isStale()) {
        await localStore.set(BRIEFING_CACHE_KEY, localFallback);
      }
    } finally {
      if (reqId === requestSeqRef.current) {
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadBriefing();

    let changeTimerId: number | null = null;
    const onScopeChange = () => {
      if (changeTimerId !== null) {
        window.clearTimeout(changeTimerId);
        changeTimerId = null;
      }
      void loadBriefing();
    };
    const onDataChange = () => {
      if (changeTimerId !== null) {
        window.clearTimeout(changeTimerId);
      }
      changeTimerId = window.setTimeout(() => {
        changeTimerId = null;
        void loadBriefing();
      }, DATA_CHANGE_DEBOUNCE_MS);
    };
    window.addEventListener('playground:reminders-updated', onDataChange);
    window.addEventListener('playground:notes-updated', onDataChange);
    window.addEventListener('playground:storage-scope-changed', onScopeChange);
    return () => {
      if (changeTimerId !== null) {
        window.clearTimeout(changeTimerId);
      }
      window.removeEventListener('playground:reminders-updated', onDataChange);
      window.removeEventListener('playground:notes-updated', onDataChange);
      window.removeEventListener('playground:storage-scope-changed', onScopeChange);
    };
  }, [loadBriefing]);

  useEffect(() => {
    if (authStatus && authStatus !== 'loading') {
      void loadBriefing();
    }
  }, [authStatus, loadBriefing]);

  return {
    briefing,
    isRefreshing,
    refresh: () => void loadBriefing({ forceAi: true })
  };
}
