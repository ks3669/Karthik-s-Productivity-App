import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  clearPullCursor,
  flushPendingUserSync,
  getSyncStatus,
  hydrateUserWorkspaceFromServer,
  migrateGuestWorkspaceToUser,
  subscribeSyncStatus,
  syncUserWorkspaceNow,
  type SyncStatusSnapshot
} from '../storage/localStore';
import { setActiveUserScopeId } from '../storage/scope';
import { clearScopeDejaVuVectors } from '../storage/dejaVuCleanup';
import { hasUnprotectedWork } from '../storage/accountStore';
import { tidyDevice } from '../storage/leftovers';
import { clearE2eeSession } from '../crypto/e2eeSession';
import type { AuthUser, SignInInput, SignOutScope, SignUpInput } from './AuthAdapter';
import { getActiveAuthAdapter } from './authService';
import { getOrCreateGuestCookieId } from './cookies';
import { broadcastAuthEvent, subscribeAuthEvents } from './sessionChannel';
import {
  consumeOAuthCallbackParams,
  consumeOAuthGuestMigrationIntent,
  runSingleOAuthExchange,
  startOAuthSignIn,
  type OAuthCallbackParams,
  type OAuthProviderId
} from './oauthClient';
import {
  applyInMemorySupabaseSession,
  clearInMemorySupabaseSession,
  getCachedSupabaseSessionUser,
  SUPABASE_SESSION_KEY,
  updateSupabaseUsername
} from './supabaseAuthAdapter';

interface AuthContextValue {
  status: 'loading' | 'guest' | 'authenticated';
  providerName: 'local-encrypted' | 'supabase';
  guestId: string;
  user: AuthUser | null;
  syncStatus: SyncStatusSnapshot;
  modalOpen: boolean;
  modalTab: 'signin' | 'signup';
  oauthError: string | null;
  clearOAuthError: () => void;
  openAuthModal: (tab?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  signUp: (input: SignUpInput) => Promise<void>;
  signIn: (input: SignInInput) => Promise<void>;
  startOAuth: (provider: OAuthProviderId, options?: { migrateGuestData?: boolean }) => Promise<void>;
  completeUsernameSetup: (username: string) => Promise<void>;
  signOut: (scope?: SignOutScope) => Promise<void>;
  syncNow: () => Promise<void>;
}

const AUTO_RESYNC_THROTTLE_MS = 2500;
const FOREGROUND_POLL_MS = 60000;
const ACCOUNT_CHANGED = 'Your account changed in another tab. Please sign in again.';

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const adapter = getActiveAuthAdapter();
  const initialUserRef = useRef<AuthUser | null | undefined>(undefined);
  if (initialUserRef.current === undefined) {
    initialUserRef.current =
      adapter.providerName === 'supabase' ? getCachedSupabaseSessionUser() : null;
    if (initialUserRef.current) {
      setActiveUserScopeId(initialUserRef.current.id);
    }
  }
  const [guestId] = useState<string>(() => getOrCreateGuestCookieId());
  const [user, setUser] = useState<AuthUser | null>(initialUserRef.current);
  const [status, setStatus] = useState<'loading' | 'guest' | 'authenticated'>(() =>
    initialUserRef.current ? 'authenticated' : 'loading'
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(() => getSyncStatus());
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'signin' | 'signup'>('signin');
  const [oauthError, setOauthError] = useState<string | null>(null);
  const lastAutoSyncRef = useRef<number>(0);
  const oauthCallbackRef = useRef<OAuthCallbackParams | null | undefined>(undefined);
  const oauthCallbackStartedRef = useRef(false);
  const oauthCallbackFailedRef = useRef(false);
  // Every account change takes the next ticket. Slow work checks that its ticket is
  // still the latest, so it cannot undo a newer sign-in or sign-out from another tab.
  const sessionTicketRef = useRef(0);
  const claimSession = useCallback(() => {
    const ticket = ++sessionTicketRef.current;
    return () => ticket === sessionTicketRef.current;
  }, []);
  if (oauthCallbackRef.current === undefined) {
    oauthCallbackRef.current =
      adapter.providerName === 'supabase' ? consumeOAuthCallbackParams() : null;
  }

  useEffect(() => subscribeSyncStatus(setSyncStatus), []);

  // Once it is clear who is using this browser, remove what other accounts left in it.
  const settledId = status === 'loading' ? undefined : user?.id ?? null;
  useEffect(() => {
    if (settledId !== undefined) void tidyDevice(settledId).catch(() => {});
  }, [settledId]);

  const userIdRef = useRef<string | null>(initialUserRef.current?.id ?? null);
  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user?.id]);

  /** Loads a newly signed-in account. Returns false if a newer account change replaced it. */
  const openWorkspace = useCallback(
    async (nextUser: AuthUser, migrateGuestData: boolean): Promise<boolean> => {
      const isCurrent = claimSession();
      userIdRef.current = nextUser.id;
      setActiveUserScopeId(nextUser.id);
      try {
        await hydrateUserWorkspaceFromServer(nextUser.id, { forceDispatch: true, fullRefresh: true });
        if (!isCurrent()) return false;
        if (migrateGuestData) {
          await migrateGuestWorkspaceToUser(nextUser.id, { mergeExisting: true }).catch(() => {
            throw new Error(
              'Could not copy your guest work into this account. It is still on this device. Please try again.'
            );
          });
        }
      } catch (err) {
        if (!isCurrent()) return false;
        claimSession();
        userIdRef.current = null;
        clearInMemorySupabaseSession();
        setActiveUserScopeId(null);
        setUser(null);
        setStatus('guest');
        throw err;
      }
      if (!isCurrent()) return false;
      lastAutoSyncRef.current = Date.now();
      setUser(nextUser);
      setStatus('authenticated');
      setOauthError(null);
      setModalOpen(Boolean(nextUser.needsUsername));
      broadcastAuthEvent({ type: 'signed-in', userId: nextUser.id });
      return true;
    },
    [claimSession]
  );

  useEffect(() => {
    const onExpired = () => {
      claimSession();
      const expiredUserId = userIdRef.current;
      userIdRef.current = null;
      clearPullCursor(expiredUserId ?? undefined);
      if (expiredUserId) {
        void clearScopeDejaVuVectors(expiredUserId);
      }
      void clearE2eeSession(expiredUserId);
      clearInMemorySupabaseSession();
      setActiveUserScopeId(null);
      setUser(null);
      setStatus('guest');
    };
    window.addEventListener('playground:auth-session-expired', onExpired);
    const onStorage = (event: StorageEvent) => {
      if (adapter.providerName !== 'supabase' || event.storageArea !== window.localStorage) return;
      if (event.key !== SUPABASE_SESSION_KEY && event.key !== null) return;
      if (!window.localStorage.getItem(SUPABASE_SESSION_KEY)) onExpired();
    };
    const unsubscribeChannel = subscribeAuthEvents((ev) => {
      if (adapter.providerName !== 'supabase') return;
      if (ev.type === 'signed-out' || ev.type === 'session-expired') {
        onExpired();
        return;
      }
      if (ev.type === 'signed-in' && ev.userId && ev.userId !== userIdRef.current) {
        const isCurrent = claimSession();
        clearPullCursor(userIdRef.current ?? undefined);
        userIdRef.current = null;
        clearInMemorySupabaseSession();
        void clearE2eeSession();
        setActiveUserScopeId(null);
        setUser(null);
        setStatus('loading');
        void adapter.getSession().then(async (nextUser) => {
          if (!isCurrent()) return;
          if (nextUser) {
            setActiveUserScopeId(nextUser.id);
            await syncUserWorkspaceNow(nextUser.id, { forceDispatch: true, fullRefresh: true });
            if (!isCurrent()) return;
            lastAutoSyncRef.current = Date.now();
          }
          setUser(nextUser);
          setStatus(nextUser ? 'authenticated' : 'guest');
        });
      }
    });
    window.addEventListener('storage', onStorage);
    return () => {
      claimSession();
      unsubscribeChannel();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('playground:auth-session-expired', onExpired);
    };
  }, [adapter, claimSession]);

  useEffect(() => {
    let mounted = true;
    const callback = oauthCallbackRef.current;

    if (callback && adapter.providerName === 'supabase') {
      if (callback.kind === 'error') {
        if (!oauthCallbackStartedRef.current) {
          oauthCallbackStartedRef.current = true;
          oauthCallbackRef.current = null;
          consumeOAuthGuestMigrationIntent();
          setActiveUserScopeId(null);
          setUser(null);
          setStatus('guest');
          setOauthError(callback.message);
          setModalTab('signin');
          setModalOpen(true);
        }
        return () => {
          mounted = false;
        };
      }

      const startTicket = sessionTicketRef.current;
      let opening = false;
      runSingleOAuthExchange(callback.code, callback.state)
        .then(async (session) => {
          if (!mounted || oauthCallbackStartedRef.current) return;
          oauthCallbackStartedRef.current = true;
          oauthCallbackRef.current = null;

          const oauthUser = applyInMemorySupabaseSession(session);
          if (!oauthUser) {
            throw new Error('Unable to read signed-in profile.');
          }
          opening = true;
          await openWorkspace(oauthUser, consumeOAuthGuestMigrationIntent());
        })
        .catch((err) => {
          if (!mounted || oauthCallbackFailedRef.current) return;
          oauthCallbackFailedRef.current = true;
          oauthCallbackStartedRef.current = true;
          oauthCallbackRef.current = null;
          consumeOAuthGuestMigrationIntent();
          if (!opening) {
            // The exchange itself failed. Keep any account another tab opened meanwhile.
            if (startTicket !== sessionTicketRef.current) return;
            clearInMemorySupabaseSession();
            setActiveUserScopeId(null);
            setUser(null);
            setStatus('guest');
          }
          setOauthError(
            err instanceof Error
              ? err.message
              : 'Sign-in could not be completed. Please try again.'
          );
          setModalTab('signin');
          setModalOpen(true);
        });
      return () => {
        mounted = false;
      };
    }

    const isCurrent = claimSession();
    adapter
      .getSession()
      .then(async (sessUser) => {
        if (!mounted || !isCurrent()) return;
        if (sessUser) {
          setActiveUserScopeId(sessUser.id);
          await syncUserWorkspaceNow(sessUser.id, { forceDispatch: true, fullRefresh: true });
          lastAutoSyncRef.current = Date.now();
        } else {
          setActiveUserScopeId(null);
        }
        if (!mounted || !isCurrent()) return;
        setUser(sessUser);
        setStatus(sessUser ? 'authenticated' : 'guest');
      })
      .catch(() => {
        if (!mounted || !isCurrent()) return;
        setActiveUserScopeId(null);
        setUser(null);
        setStatus('guest');
      });
    return () => {
      mounted = false;
    };
  }, [adapter, claimSession, openWorkspace]);

  useEffect(() => {
    if (status !== 'authenticated' || !user?.id) return;
    const uid = user.id;

    const triggerPull = (force = false) => {
      const now = Date.now();
      if (!force && now - lastAutoSyncRef.current < AUTO_RESYNC_THROTTLE_MS) return;
      lastAutoSyncRef.current = now;
      void syncUserWorkspaceNow(uid);
    };

    let intervalId: number | undefined;
    const stopPoll = () => {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
        intervalId = undefined;
      }
    };
    const startPoll = () => {
      if (intervalId !== undefined || document.visibilityState !== 'visible') return;
      intervalId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          triggerPull();
        }
      }, FOREGROUND_POLL_MS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerPull();
        startPoll();
      } else {
        stopPoll();
      }
    };
    const onFocus = () => triggerPull();
    const onPageShow = () => triggerPull();
    const onOnline = () => triggerPull(true);

    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    startPoll();

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      stopPoll();
    };
  }, [status, user?.id]);

  const clearOAuthError = useCallback(() => {
    setOauthError(null);
  }, []);

  const openAuthModal = useCallback((tab: 'signin' | 'signup' = 'signin') => {
    setOauthError(null);
    setModalTab(tab);
    setModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setOauthError(null);
    setModalOpen(false);
  }, []);

  const startOAuth = useCallback(
    async (provider: OAuthProviderId, options?: { migrateGuestData?: boolean }) => {
      if (adapter.providerName !== 'supabase') {
        throw new Error('Social sign-in requires cloud authentication.');
      }
      setOauthError(null);
      await startOAuthSignIn(provider, options);
    },
    [adapter.providerName]
  );

  const signUp = useCallback(
    async (input: SignUpInput) => {
      const created = await adapter.signUp(input);
      if (!(await openWorkspace(created, Boolean(input.migrateGuestData)))) {
        throw new Error(ACCOUNT_CHANGED);
      }
    },
    [adapter, openWorkspace]
  );

  const signIn = useCallback(
    async (input: SignInInput) => {
      const loggedIn = await adapter.signIn(input);
      if (!(await openWorkspace(loggedIn, Boolean(input.migrateGuestData)))) {
        throw new Error(ACCOUNT_CHANGED);
      }
    },
    [adapter, openWorkspace]
  );

  const completeUsernameSetup = useCallback(async (username: string) => {
    const startTicket = sessionTicketRef.current;
    const updated = await updateSupabaseUsername(username);
    if (startTicket !== sessionTicketRef.current) throw new Error(ACCOUNT_CHANGED);
    setUser(updated);
    setOauthError(null);
    setModalOpen(false);
  }, []);

  const signingOut = useRef(false);
  const signOut = useCallback(async (scope: SignOutScope = 'global') => {
    if (signingOut.current) return;
    signingOut.current = true;
    claimSession();
    try {
      await flushPendingUserSync({ keepalive: true });
      if (hasUnprotectedWork() &&
          !window.confirm('Your latest changes are not saved online or on this device. Sign out and lose them?')) return;
      const confirmed = await adapter.signOut(scope);
      const signedOutUserId = user?.id ?? userIdRef.current;
      userIdRef.current = null;
      clearPullCursor(signedOutUserId ?? undefined);
      if (signedOutUserId) {
        void clearScopeDejaVuVectors(signedOutUserId);
      }
      void clearE2eeSession(signedOutUserId);
      setActiveUserScopeId(null);
      setUser(null);
      setStatus('guest');
      if (confirmed === false) {
        window.alert('Server sign-out could not be confirmed. Other sessions may still be active.');
      }
    } finally {
      signingOut.current = false;
    }
  }, [adapter, claimSession, user?.id]);

  const syncNow = useCallback(async () => {
    if (!user?.id) return;
    lastAutoSyncRef.current = Date.now();
    await syncUserWorkspaceNow(user.id, {
      pushFirst: true,
      forceDispatch: true,
      fullRefresh: true
    });
  }, [user?.id]);

  return (
    <AuthContext.Provider
      value={{
        status,
        providerName: adapter.providerName,
        guestId,
        user,
        syncStatus,
        modalOpen,
        modalTab,
        oauthError,
        clearOAuthError,
        openAuthModal,
        closeAuthModal,
        signUp,
        signIn,
        startOAuth,
        completeUsernameSetup,
        signOut,
        syncNow
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

export function useOptionalAuth() {
  return useContext(AuthContext);
}
