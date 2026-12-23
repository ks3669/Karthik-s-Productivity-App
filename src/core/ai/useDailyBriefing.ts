import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAuth } from '../auth/AuthContext';
import { getActiveUserScopeId } from '../storage/scope';
import type { DoNowSuggestion } from '../../domain/reminders/doNow';
import { buildBriefingInput, type DailyBriefing, type WorkspaceTotals } from './buildBriefingContext';

const DATA_CHANGE_DEBOUNCE_MS = 2000;
/** How often the open card checks whether the clock has passed the moment its summary stops being true. */
const CLOCK_CHECK_MS = 10_000;

export function useDailyBriefing() {
  const authStatus = useOptionalAuth()?.status;
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);
  /** What to offer on the "Do this now" card. It is loaded, cleared and refreshed with the summary. */
  const [doNow, setDoNow] = useState<DoNowSuggestion[]>([]);
  const [totals, setTotals] = useState<WorkspaceTotals | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const requestSeqRef = useRef(0);
  /** The moment the summary on screen stops being true, or null while there is none to trust. */
  const goodUntilRef = useRef<number | null>(null);

  const loadBriefing = useCallback(async () => {
    const request = ++requestSeqRef.current;
    const scope = getActiveUserScopeId();
    const current = () => requestSeqRef.current === request && getActiveUserScopeId() === scope;
    setIsRefreshing(true);
    try {
      const { localFallback, goodUntil, doNow: offers, totals: counted } = await buildBriefingInput();
      if (current()) {
        goodUntilRef.current = goodUntil.getTime();
        setBriefing(localFallback);
        setDoNow(offers);
        setTotals(counted);
      }
    } catch {
      if (current()) {
        goodUntilRef.current = null;
        setBriefing(null);
        setDoNow([]);
        setTotals(null);
      }
    } finally {
      if (current()) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadBriefing();

    let changeTimerId: number | null = null;
    const onScopeChange = () => {
      setBriefing(null);
      setDoNow([]);
      setTotals(null);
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
      requestSeqRef.current++;
      if (changeTimerId !== null) {
        window.clearTimeout(changeTimerId);
      }
      window.removeEventListener('playground:reminders-updated', onDataChange);
      window.removeEventListener('playground:notes-updated', onDataChange);
      window.removeEventListener('playground:storage-scope-changed', onScopeChange);
    };
  }, [loadBriefing]);

  // The summary depends on the clock: a reminder turns late once its time passes, and at
  // midnight today becomes yesterday. One long timer would not do, because timers stand still
  // while the computer sleeps, so the clock is read on a short beat and when the tab comes back.
  useEffect(() => {
    const refreshIfStale = () => {
      const goodUntil = goodUntilRef.current;
      if (goodUntil === null || Date.now() < goodUntil) return;
      // Cleared first so one passing moment starts one refresh. The refresh sets the next moment.
      goodUntilRef.current = null;
      void loadBriefing();
    };
    const timerId = window.setInterval(refreshIfStale, CLOCK_CHECK_MS);
    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);
    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', refreshIfStale);
      window.removeEventListener('focus', refreshIfStale);
    };
  }, [loadBriefing]);

  useEffect(() => {
    if (authStatus && authStatus !== 'loading') {
      void loadBriefing();
    }
  }, [authStatus, loadBriefing]);

  return {
    briefing,
    doNow,
    totals,
    isRefreshing,
    refresh: () => void loadBriefing()
  };
}
