import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from 'react';
import {
  hydrateUserWorkspaceFromServer,
  migrateGuestWorkspaceToUser
} from '../storage/localStore';
import { setActiveUserScopeId } from '../storage/scope';
import type { AuthUser, SignInInput, SignUpInput } from './AuthAdapter';
import { getActiveAuthAdapter } from './authService';
import { getOrCreateGuestCookieId } from './cookies';

interface AuthContextValue {
  status: 'loading' | 'guest' | 'authenticated';
  providerName: 'local-encrypted' | 'supabase';
  guestId: string;
  user: AuthUser | null;
  modalOpen: boolean;
  modalTab: 'signin' | 'signup';
  openAuthModal: (tab?: 'signin' | 'signup') => void;
  closeAuthModal: () => void;
  signUp: (input: SignUpInput) => Promise<void>;
  signIn: (input: SignInInput) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const adapter = getActiveAuthAdapter();
  const [guestId] = useState<string>(() => getOrCreateGuestCookieId());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<'loading' | 'guest' | 'authenticated'>('loading');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'signin' | 'signup'>('signin');

  useEffect(() => {
    let mounted = true;
    adapter
      .getSession()
      .then(async (sessUser) => {
        if (!mounted) return;
        let hydrated = false;
        if (sessUser) {
          hydrated = await hydrateUserWorkspaceFromServer(sessUser.id);
        }
        if (!mounted) return;
        setActiveUserScopeId(sessUser?.id ?? null);
        if (sessUser && hydrated) {
          window.dispatchEvent(
            new CustomEvent('playground:storage-scope-changed', {
              detail: { userId: sessUser.id }
            })
          );
        }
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

  const openAuthModal = useCallback((tab: 'signin' | 'signup' = 'signin') => {
    setModalTab(tab);
    setModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  const signUp = useCallback(
    async (input: SignUpInput) => {
      const created = await adapter.signUp(input);
      if (input.migrateGuestData) {
        await migrateGuestWorkspaceToUser(created.id);
      }
      setActiveUserScopeId(created.id);
      setUser(created);
      setStatus('authenticated');
      setModalOpen(false);
    },
    [adapter]
  );

  const signIn = useCallback(
    async (input: SignInInput) => {
      const loggedIn = await adapter.signIn(input);
      await hydrateUserWorkspaceFromServer(loggedIn.id);
      setActiveUserScopeId(loggedIn.id);
      setUser(loggedIn);
      setStatus('authenticated');
      setModalOpen(false);
    },
    [adapter]
  );

  const signOut = useCallback(async () => {
    await adapter.signOut();
    setActiveUserScopeId(null);
    setUser(null);
    setStatus('guest');
  }, [adapter]);

  return (
    <AuthContext.Provider
      value={{
        status,
        providerName: adapter.providerName,
        guestId,
        user,
        modalOpen,
        modalTab,
        openAuthModal,
        closeAuthModal,
        signUp,
        signIn,
        signOut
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
