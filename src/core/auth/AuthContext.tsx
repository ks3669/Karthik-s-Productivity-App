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
  saveBeforeLeaving,
  getSyncStatus,
  hydrateUserWorkspaceFromServer,
  migrateGuestWorkspaceToUser,
  subscribeSyncStatus,
  syncUserWorkspaceNow,
  type SyncStatusSnapshot
} from '../storage/localStore';
import { getActiveUserScopeId, setActiveUserScopeId } from '../storage/scope';
import { clearScopeDejaVuVectors } from '../storage/dejaVuCleanup';
import { takeLostWork } from '../storage/accountStore';
import { forgetAccount, tidyDevice } from '../storage/leftovers';
import { clearE2eeSession } from '../crypto/e2eeSession';
import type { AuthUser, SignInInput, SignOutScope, SignUpInput } from './AuthAdapter';
import { getActiveAuthAdapter } from './authService';
import { getOrCreateGuestCookieId } from './cookies';
import {
  ACCOUNT_DELETED_EVENT,
  forgetDeletion,
  rememberDeletion,
  requestAccountDeletion,
  takeDeletion
} from './accountDeletion';
import { takeMailLink, type MailLink } from './mailLink';
import { movesTo, type GuestWork } from './guestWork';
import { forgetPendingMail, keepPendingMail, readPendingMail } from './pendingMail';
import { broadcastAuthEvent, subscribeAuthEvents } from './sessionChannel';
import { askAgain } from '../utils/askAgain';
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
  dropSupabaseSessionCookie,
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
  /** What the link from the mail said that opened this page, as long as the window for signing in is about it. */
  mailLink: MailLink | null;
  oauthError: string | null;
  clearOAuthError: () => void;
  openAuthModal: (tab?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  signUp: (input: SignUpInput) => Promise<void>;
  signIn: (input: SignInInput) => Promise<void>;
  startOAuth: (provider: OAuthProviderId, options?: { migrateGuestData?: GuestWork }) => Promise<void>;
  completeUsernameSetup: (username: string, called: string) => Promise<void>;
  signOut: (scope?: SignOutScope) => Promise<void>;
  syncNow: () => Promise<void>;
  /** A message about the account itself, shown on every page. */
  accountNotice: string | null;
  dismissAccountNotice: () => void;
  /** True after signing in again to delete this account. The server checks it once more. */
  identityConfirmed: boolean;
  confirmIdentity: (password: string) => Promise<void>;
  /** Leaves the page. The answer arrives through the sign-in callback. */
  confirmIdentityWith: (provider: OAuthProviderId) => Promise<void>;
  cancelDeletion: () => void;
  deleteAccount: () => Promise<void>;
}

const AUTO_RESYNC_THROTTLE_MS = 2500;
const FOREGROUND_POLL_MS = 60000;
const DELETED_ELSEWHERE = 'This account was deleted, so it was closed on this device.';
const ACCOUNT_CHANGED = 'Your account changed in another tab. Please sign in again.';
const OTHER_ADDRESS_CONFIRMED = 'The new address is confirmed. To use that account, sign out here first.';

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
  const [mailLink, setMailLink] = useState<MailLink | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);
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
  // The account this page left to sign in again for, before deleting it.
  const deletingRef = useRef<string | null | undefined>(undefined);
  if (deletingRef.current === undefined) {
    const intent = takeDeletion();
    deletingRef.current = oauthCallbackRef.current ? intent : null;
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
    if (!user?.id) setConfirmedId(null);
  }, [user?.id]);

  /** Loads a newly signed-in account. Returns false if a newer account change replaced it. */
  const openWorkspace = useCallback(
    async (nextUser: AuthUser, guestWork: GuestWork): Promise<boolean> => {
      const isCurrent = claimSession();
      userIdRef.current = nextUser.id;
      setActiveUserScopeId(nextUser.id);
      try {
        await hydrateUserWorkspaceFromServer(nextUser.id, { forceDispatch: true, fullRefresh: true });
        if (!isCurrent()) return false;
        if (movesTo(guestWork, nextUser.email)) {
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

  /** Closes an account that no longer exists and removes what it left in this browser. */
  const closeDeletedAccount = useCallback(async (uid: string, message: string, tellOthers: boolean) => {
    const isOpen = getActiveUserScopeId() === uid;
    let isCurrent = () => false;
    if (isOpen) {
      isCurrent = claimSession();
      userIdRef.current = null;
      clearPullCursor(uid);
      clearInMemorySupabaseSession();
      void clearE2eeSession(uid);
      setActiveUserScopeId(null);
      takeLostWork(); // It belonged to the deleted account.
      setStatus('loading');
    }
    if (tellOthers) broadcastAuthEvent({ type: 'signed-out', userId: uid, deleted: true });
    await Promise.all([
      forgetAccount(uid).catch(() => {}),
      // Another account may be signed in by now, and it uses the same cookie.
      isOpen && tellOthers ? dropSupabaseSessionCookie() : undefined
    ]);
    setConfirmedId(null);
    setAccountNotice(message);
    if (!isCurrent()) return;
    setUser(null);
    setStatus('guest');
  }, [claimSession]);

  useEffect(() => {
    const onDeleted = (event: Event) => {
      const { userId } = (event as CustomEvent<{ userId: string }>).detail;
      if (getActiveUserScopeId() === userId) void closeDeletedAccount(userId, DELETED_ELSEWHERE, true);
    };
    window.addEventListener(ACCOUNT_DELETED_EVENT, onDeleted);
    return () => window.removeEventListener(ACCOUNT_DELETED_EVENT, onDeleted);
  }, [closeDeletedAccount]);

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
      if (ev.deleted && ev.userId) {
        if (getActiveUserScopeId() === ev.userId) void closeDeletedAccount(ev.userId, DELETED_ELSEWHERE, false);
        return;
      }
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
  }, [adapter, claimSession, closeDeletedAccount]);

  useEffect(() => {
    let mounted = true;
    const callback = oauthCallbackRef.current;

    /** Opens the account whose sign-in this browser still has, if any. */
    const restoreSession = async (): Promise<void> => {
      const isCurrent = claimSession();
      try {
        const sessUser = await adapter.getSession();
        if (!mounted || !isCurrent()) return;
        setActiveUserScopeId(sessUser?.id ?? null);
        if (sessUser) {
          await syncUserWorkspaceNow(sessUser.id, { forceDispatch: true, fullRefresh: true });
          lastAutoSyncRef.current = Date.now();
        }
        if (!mounted || !isCurrent()) return;
        setUser(sessUser);
        setStatus(sessUser ? 'authenticated' : 'guest');
      } catch {
        if (!mounted || !isCurrent()) return;
        setActiveUserScopeId(null);
        setUser(null);
        setStatus('guest');
      }
    };
    /** Signing in again before a deletion did not work out. The account is still there and still open. */
    const backToSettings = (reason: string) => {
      setAccountNotice(`${reason} Nothing was deleted.`);
      window.location.hash = 'settings';
    };

    if (callback?.kind === 'error' && deletingRef.current) {
      oauthCallbackRef.current = null;
      backToSettings(callback.message);
    } else if (callback && adapter.providerName === 'supabase') {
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
          const deleting = deletingRef.current;
          if (deleting && oauthUser.id !== deleting) {
            // Never open or delete an account that nobody asked for.
            claimSession();
            setActiveUserScopeId(null);
            await adapter.signOut('local');
            setUser(null);
            setStatus('guest');
            backToSettings('You signed in with a different account, so you were signed out.');
            return;
          }
          opening = true;
          if (!(await openWorkspace(oauthUser, consumeOAuthGuestMigrationIntent())) || !deleting) return;
          setConfirmedId(deleting);
          window.location.hash = 'settings';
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
            if (deletingRef.current) {
              backToSettings(err instanceof Error ? err.message : 'Sign-in could not be completed.');
              void restoreSession();
              return;
            }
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

    void restoreSession();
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

  // Other open devices say when they saved something. Loaded later, because the page does not wait for it.
  useEffect(() => {
    if (status !== 'authenticated' || !user?.id || adapter.providerName !== 'supabase') return;
    const uid = user.id;
    let stop: (() => void) | undefined;
    let isOver = false;
    askAgain(() => import('../storage/otherDevices'))
      .then(({ followOtherDevices }) => { if (!isOver) stop = followOtherDevices(uid); })
      .catch(() => {}); // Then this page looks once a minute.
    return () => {
      isOver = true;
      stop?.();
    };
  }, [adapter.providerName, status, user?.id]);

  // Now it is clear who is using this browser. For a guest the window opens by itself after a link from the
  // mail, or when a reload interrupted the wait for it. Somebody who is signed in is not interrupted.
  useEffect(() => {
    if (status === 'loading') return;
    const link = takeMailLink();
    if (status === 'authenticated') {
      forgetPendingMail();
      setMailLink(null);
      setModalOpen(false);
      if (link === 'confirmed') setAccountNotice(OTHER_ADDRESS_CONFIRMED);
      return;
    }
    const mail = readPendingMail();
    if (!link && !mail?.open) return;
    // The address stays for signing in, but nothing waits for a mail any more.
    if (link === 'confirmed' && mail) keepPendingMail({ ...mail, open: false, confirmed: true });
    setMailLink(link);
    setModalOpen(true);
  }, [status]);

  const clearOAuthError = useCallback(() => {
    setOauthError(null);
  }, []);

  const openAuthModal = useCallback((tab: 'signin' | 'signup' = 'signin') => {
    setOauthError(null);
    setMailLink(null);
    setModalTab(tab);
    setModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setOauthError(null);
    setMailLink(null);
    setModalOpen(false);
  }, []);

  const startOAuth = useCallback(
    async (provider: OAuthProviderId, options?: { migrateGuestData?: GuestWork }) => {
      if (adapter.providerName !== 'supabase') {
        throw new Error('Social sign-in requires cloud authentication.');
      }
      setOauthError(null);
      forgetDeletion(); // An ordinary sign-in must never continue an earlier deletion.
      await startOAuthSignIn(provider, options);
    },
    [adapter.providerName]
  );

  const signUp = useCallback(
    async (input: SignUpInput) => {
      const created = await adapter.signUp(input);
      if (!(await openWorkspace(created, input.migrateGuestData ?? false))) {
        throw new Error(ACCOUNT_CHANGED);
      }
    },
    [adapter, openWorkspace]
  );

  const signIn = useCallback(
    async (input: SignInInput) => {
      const loggedIn = await adapter.signIn(input);
      if (!(await openWorkspace(loggedIn, input.migrateGuestData ?? false))) {
        throw new Error(ACCOUNT_CHANGED);
      }
    },
    [adapter, openWorkspace]
  );

  const completeUsernameSetup = useCallback(async (username: string, called: string) => {
    const startTicket = sessionTicketRef.current;
    const updated = await updateSupabaseUsername(username, called);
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
      if (!(await saveBeforeLeaving()) &&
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
      takeLostWork(); // Already confirmed above.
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

  const dismissAccountNotice = useCallback(() => setAccountNotice(null), []);

  const confirmIdentity = useCallback(async (password: string) => {
    if (!user) throw new Error(ACCOUNT_CHANGED);
    const startTicket = sessionTicketRef.current;
    const again = await adapter.signIn({ identifier: user.email, password });
    if (startTicket !== sessionTicketRef.current || again.id !== user.id) {
      await adapter.signOut('local');
      throw new Error(ACCOUNT_CHANGED);
    }
    setConfirmedId(user.id);
  }, [adapter, user]);

  const confirmIdentityWith = useCallback(async (provider: OAuthProviderId) => {
    if (!user) throw new Error(ACCOUNT_CHANGED);
    rememberDeletion(user.id);
    try {
      await startOAuthSignIn(provider);
    } catch (err) {
      forgetDeletion();
      throw err;
    }
  }, [user]);

  const cancelDeletion = useCallback(() => {
    forgetDeletion();
    setConfirmedId(null);
  }, []);

  const deleteAccount = useCallback(async () => {
    if (!user || confirmedId !== user.id) throw new Error(ACCOUNT_CHANGED);
    await requestAccountDeletion(user.id);
    await closeDeletedAccount(user.id, 'Your account was deleted, together with everything in it.', true);
  }, [closeDeletedAccount, confirmedId, user]);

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
        mailLink,
        oauthError,
        clearOAuthError,
        openAuthModal,
        closeAuthModal,
        signUp,
        signIn,
        startOAuth,
        completeUsernameSetup,
        signOut,
        syncNow,
        accountNotice,
        dismissAccountNotice,
        identityConfirmed: Boolean(user && confirmedId === user.id),
        confirmIdentity,
        confirmIdentityWith,
        cancelDeletion,
        deleteAccount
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
