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
  if (oauthCallbackRef.current === undefined) {
    oauthCallbackRef.current =
      adapter.providerName === 'supabase' ? consumeOAuthCallbackParams() : null;
  }

  useEffect(() => subscribeSyncStatus(setSyncStatus), []);

  const userIdRef = useRef<string | null>(initialUserRef.current?.id ?? null);
  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user?.id]);

  useEffect(() => {
    const onExpired = () => {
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
        clearPullCursor(userIdRef.current ?? undefined);
        clearInMemorySupabaseSession();
        void clearE2eeSession();
        setActiveUserScopeId(null);
        setUser(null);
        setStatus('loading');
        void adapter.getSession().then(async (nextUser) => {
          if (nextUser) {
            setActiveUserScopeId(nextUser.id);
            await syncUserWorkspaceNow(nextUser.id, { forceDispatch: true, fullRefresh: true });
            lastAutoSyncRef.current = Date.now();
          }
          setUser(nextUser);
          setStatus(nextUser ? 'authenticated' : 'guest');
        });
      }
    });
    window.addEventListener('storage', onStorage);
    return () => {
      unsubscribeChannel();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('playground:auth-session-expired', onExpired);
    };
  }, [adapter]);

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

      runSingleOAuthExchange(callback.code, callback.state)
        .then(async (session) => {
          if (!mounted || oauthCallbackStartedRef.current) return;
          oauthCallbackStartedRef.current = true;
          oauthCallbackRef.current = null;

          const oauthUser = applyInMemorySupabaseSession(session);
          if (!oauthUser) {
            throw new Error('Unable to read signed-in profile.');
          }
          const shouldMigrateGuest = consumeOAuthGuestMigrationIntent();
          setActiveUserScopeId(oauthUser.id);
          await hydrateUserWorkspaceFromServer(oauthUser.id, {
            forceDispatch: true,
            fullRefresh: true
          });
          if (shouldMigrateGuest) {
            await migrateGuestWorkspaceToUser(oauthUser.id, { mergeExisting: true });
          }
          lastAutoSyncRef.current = Date.now();
          if (!mounted) return;
          userIdRef.current = oauthUser.id;
          setUser(oauthUser);
          setStatus('authenticated');
          setOauthError(null);
          setModalOpen(Boolean(oauthUser.needsUsername));
          broadcastAuthEvent({ type: 'signed-in', userId: oauthUser.id });
        })
        .catch((err) => {
          if (!mounted || oauthCallbackFailedRef.current) return;
          oauthCallbackFailedRef.current = true;
          oauthCallbackStartedRef.current = true;
          oauthCallbackRef.current = null;
          consumeOAuthGuestMigrationIntent();
          clearInMemorySupabaseSession();
          setActiveUserScopeId(null);
          setUser(null);
          setStatus('guest');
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

    adapter
      .getSession()
      .then(async (sessUser) => {
        if (!mounted) return;
        if (sessUser) {
          setActiveUserScopeId(sessUser.id);
          await syncUserWorkspaceNow(sessUser.id, { forceDispatch: true, fullRefresh: true });
          lastAutoSyncRef.current = Date.now();
        } else {
          setActiveUserScopeId(null);
        }
        if (!mounted) return;
        setUser(sessUser);
        setStatus(sessUser ? 'authenticated' : 'guest');
      })
      .catch(() => {
        if (!mounted) return;
        setActiveUserScopeId(null);
        setUser(null);
        setStatus('guest');
      });
    return () => {
      mounted = false;
    };
  }, [adapter]);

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
      setActiveUserScopeId(created.id);
      await hydrateUserWorkspaceFromServer(created.id, { forceDispatch: true, fullRefresh: true });
      if (input.migrateGuestData) await migrateGuestWorkspaceToUser(created.id, { mergeExisting: true });
      lastAutoSyncRef.current = Date.now();
      userIdRef.current = created.id;
      setUser(created);
      setStatus('authenticated');
      setModalOpen(false);
      broadcastAuthEvent({ type: 'signed-in', userId: created.id });
    },
    [adapter]
  );

  const signIn = useCallback(
    async (input: SignInInput) => {
      const loggedIn = await adapter.signIn(input);
      setActiveUserScopeId(loggedIn.id);
      await hydrateUserWorkspaceFromServer(loggedIn.id, {
        forceDispatch: true,
        fullRefresh: true
      });
      if (input.migrateGuestData) {
        await migrateGuestWorkspaceToUser(loggedIn.id, { mergeExisting: true });
      }
      lastAutoSyncRef.current = Date.now();
      userIdRef.current = loggedIn.id;
      setUser(loggedIn);
      setStatus('authenticated');
      setModalOpen(false);
      broadcastAuthEvent({ type: 'signed-in', userId: loggedIn.id });
    },
    [adapter]
  );

  const completeUsernameSetup = useCallback(async (username: string) => {
    const updated = await updateSupabaseUsername(username);
    setUser(updated);
    setOauthError(null);
    setModalOpen(false);
  }, []);

  const signingOut = useRef(false);
  const signOut = useCallback(async (scope: SignOutScope = 'global') => {
    if (signingOut.current) return;
    signingOut.current = true;
    try {
      await flushPendingUserSync({ keepalive: true });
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
  }, [adapter, user?.id]);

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
