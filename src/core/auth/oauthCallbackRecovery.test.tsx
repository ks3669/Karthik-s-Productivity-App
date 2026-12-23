// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hydrateMock = vi.fn();
const migrateMock = vi.fn();
const setScopeMock = vi.fn();
const clearDejaVuMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../storage/dejaVuCleanup', () => ({
  clearScopeDejaVuVectors: (...args: unknown[]) => clearDejaVuMock(...args)
}));

vi.mock('../storage/localStore', () => ({
  clearPullCursor: vi.fn(),
  flushPendingUserSync: vi.fn().mockResolvedValue(undefined),
  getSyncStatus: () => ({ state: 'idle', lastSyncedAt: null, lastError: null, pending: false }),
  hydrateUserWorkspaceFromServer: (...args: unknown[]) => hydrateMock(...args),
  migrateGuestWorkspaceToUser: (...args: unknown[]) => migrateMock(...args),
  subscribeSyncStatus: () => () => {},
  syncUserWorkspaceNow: vi.fn().mockResolvedValue(undefined)
}));

vi.mock('../storage/leftovers', () => ({ tidyDevice: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../storage/accountStore', () => ({ hasUnprotectedWork: () => false }));

vi.mock('../storage/scope', () => ({
  setActiveUserScopeId: (...args: unknown[]) => setScopeMock(...args)
}));

const mockAdapter = {
  providerName: 'supabase',
  getSession: vi.fn().mockResolvedValue(null),
  signUp: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn().mockResolvedValue(true)
};

vi.mock('./authService', () => ({
  getActiveAuthAdapter: () => mockAdapter
}));

import { AuthProvider, useAuth } from './AuthContext';
import { OAUTH_MIGRATE_GUEST_STORAGE_KEY } from './oauthClient';
import { clearInMemorySupabaseSession, getSupabaseAccessToken } from './supabaseAuthAdapter';

function Probe() {
  const { status, modalOpen, oauthError, user } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="modal">{String(modalOpen)}</span>
      <span data-testid="error">{oauthError ?? ''}</span>
      <span data-testid="user">{user?.username ?? ''}</span>
    </div>
  );
}

describe('AuthProvider OAuth callback failure recovery', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    clearInMemorySupabaseSession();
    hydrateMock.mockReset();
    migrateMock.mockReset();
    setScopeMock.mockReset();
    clearDejaVuMock.mockClear();
    vi.restoreAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
    clearInMemorySupabaseSession();
  });

  it('recovers cleanly to guest mode with an error if workspace hydration fails after exchange', async () => {
    window.sessionStorage.setItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY, '1');
    window.history.replaceState({}, '', '/auth/callback?code=c_123&oauth_state=s_456');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        ok: true,
        access_token: 'temp_oauth_jwt',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: 'u-err',
          email: 'err@example.com',
          user_metadata: { username: 'existing_user' }
        }
      })
    );
    hydrateMock.mockRejectedValueOnce(new Error('Workspace sync interrupted.'));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>
      );
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe('guest');
    expect(container.querySelector('[data-testid="modal"]')?.textContent).toBe('true');
    expect(container.querySelector('[data-testid="error"]')?.textContent).toBe(
      'Workspace sync interrupted.'
    );
    expect(container.querySelector('[data-testid="user"]')?.textContent).toBe('');
    expect(getSupabaseAccessToken()).toBeNull();
    expect(window.sessionStorage.getItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY)).toBeNull();
    expect(setScopeMock).toHaveBeenLastCalledWith(null);
    expect(migrateMock).not.toHaveBeenCalled();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('clears scoped Déjà Vu vectors on sign-out and session expiration', async () => {
    window.history.replaceState({}, '', '/auth/callback?code=c_ok&oauth_state=s_ok');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        ok: true,
        access_token: 'temp_oauth_jwt',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: 'u-priv',
          email: 'priv@example.com',
          user_metadata: { username: 'priv_user' }
        }
      })
    );
    hydrateMock.mockResolvedValueOnce(undefined);

    function SignOutProbe() {
      const { signOut, user } = useAuth();
      return (
        <button type="button" onClick={() => void signOut('local')}>
          {user?.id ?? 'none'}
        </button>
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <AuthProvider>
          <SignOutProbe />
        </AuthProvider>
      );
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(container.textContent).toBe('u-priv');

    await act(async () => {
      container.querySelector('button')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(clearDejaVuMock).toHaveBeenCalledWith('u-priv');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('clears scoped Déjà Vu vectors on session expiration', async () => {
    window.history.replaceState({}, '', '/auth/callback?code=c_exp&oauth_state=s_exp');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        ok: true,
        access_token: 'temp_oauth_jwt',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: 'u-exp',
          email: 'exp@example.com',
          user_metadata: { username: 'exp_user' }
        }
      })
    );
    hydrateMock.mockResolvedValueOnce(undefined);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>
      );
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(container.querySelector('[data-testid="error"]')?.textContent).toBe('');
    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe('authenticated');

    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:auth-session-expired'));
      await Promise.resolve();
    });
    expect(clearDejaVuMock).toHaveBeenCalledWith('u-exp');
    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe('guest');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
