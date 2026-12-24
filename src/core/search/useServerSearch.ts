import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { isCloudSyncConfigured } from '../storage/cloudSyncAdapter';
import {
  chooseServerSearch, getServerSearchState, loadServerSearchState, subscribeServerSearch, type ServerSearchState
} from './serverSearch';
import { useSearchScope } from './useSemanticMatches';

/** Where smart search on our server stands for this account, and how to change it. */
export function useServerSearch(open = true) {
  const { scope, vault } = useSearchScope();
  const uid = isCloudSyncConfigured() ? scope : null;
  const state = useSyncExternalStore(
    subscribeServerSearch, (): ServerSearchState => (uid ? getServerSearchState(uid) : 'none')
  );
  const mayAsk = open && !!uid && vault.userId === uid && vault.status === 'unencrypted';
  useEffect(() => {
    if (mayAsk) void loadServerSearchState(uid);
  }, [mayAsk, uid]);
  const choose = useCallback(async (allow: boolean) => {
    if (uid) await chooseServerSearch(uid, allow);
  }, [uid]);
  const retry = useCallback(() => {
    if (uid) void loadServerSearchState(uid);
  }, [uid]);
  return { uid, state, choose, retry };
}
