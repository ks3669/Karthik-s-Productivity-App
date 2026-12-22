import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAuth } from '../auth/AuthContext';
import { getActiveUserScopeId } from '../storage/scope';
import { buildBriefingInput, type DailyBriefing } from './buildBriefingContext';

const DATA_CHANGE_DEBOUNCE_MS = 2000;

export function useDailyBriefing() {
  const authStatus = useOptionalAuth()?.status;
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const requestSeqRef = useRef(0);

  const loadBriefing = useCallback(async () => {
    const request = ++requestSeqRef.current;
    const scope = getActiveUserScopeId();
    const current = () => requestSeqRef.current === request && getActiveUserScopeId() === scope;
    setIsRefreshing(true);
    try {
      const { localFallback } = await buildBriefingInput();
      if (current()) setBriefing(localFallback);
    } catch {
      if (current()) setBriefing(null);
    } finally {
      if (current()) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadBriefing();

    let changeTimerId: number | null = null;
    const onScopeChange = () => {
      setBriefing(null);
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

  useEffect(() => {
    if (authStatus && authStatus !== 'loading') {
      void loadBriefing();
    }
  }, [authStatus, loadBriefing]);

  return {
    briefing,
    isRefreshing,
    refresh: () => void loadBriefing()
  };
}
