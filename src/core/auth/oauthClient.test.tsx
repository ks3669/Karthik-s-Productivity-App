// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OAUTH_MIGRATE_GUEST_STORAGE_KEY,
  consumeOAuthCallbackParams,
  consumeOAuthGuestMigrationIntent,
  exchangeOAuthCode,
  getEnabledOAuthProviders,
  runSingleOAuthExchange,
  startOAuthSignIn
} from './oauthClient';
import { forgetPendingMail, keepPendingMail } from './pendingMail';
import {
  SUPABASE_SESSION_KEY,
  applyInMemorySupabaseSession,
  clearInMemorySupabaseSession,
  getSupabaseAccessToken
} from './supabaseAuthAdapter';

vi.mock('motion/react', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  useIsPresent: () => true,
  m: {
    div: ({ children, ...rest }: React.HTMLAttributes<HTMLDivElement>) => (
      <div {...rest}>{children}</div>
    )
  }
}));

const mockUseAuth = vi.fn();
vi.mock('./AuthContext', () => ({
  useAuth: () => mockUseAuth()
}));

import { AuthModal } from './AuthModal';

describe('oauthClient', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    clearInMemorySupabaseSession();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    clearInMemorySupabaseSession();
    window.history.replaceState({}, '', '/');
  });

  it('keeps OAuth providers disabled by default and toggles independently', () => {
    expect(getEnabledOAuthProviders({})).toEqual([]);
    expect(
      getEnabledOAuthProviders({
        VITE_OAUTH_GOOGLE_ENABLED: 'false',
        VITE_OAUTH_AZURE_ENABLED: '1'
      })
    ).toEqual([]);
    expect(getEnabledOAuthProviders({ VITE_OAUTH_GOOGLE_ENABLED: 'true' })).toEqual(['google']);
    expect(
      getEnabledOAuthProviders({
        VITE_OAUTH_GOOGLE_ENABLED: 'true',
        VITE_OAUTH_AZURE_ENABLED: 'true'
      })
    ).toEqual(['google', 'azure']);
  });

  it('returns null outside /auth/callback and strips callback params immediately', () => {
    window.history.replaceState({}, '', '/#notes');
    expect(consumeOAuthCallbackParams(window)).toBeNull();

    const replaceSpy = vi.spyOn(window.history, 'replaceState');
    window.history.replaceState(
      {},
      '',
      '/auth/callback?oauth_state=state_123&code=code_abc'
    );
    replaceSpy.mockClear();

    expect(consumeOAuthCallbackParams(window)).toEqual({
      kind: 'code',
      code: 'code_abc',
      state: 'state_123'
    });
    expect(replaceSpy).toHaveBeenCalledWith({}, '', '/');
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('');
  });

  it('handles provider cancel, unverified email, and missing callback params safely', () => {
    window.history.replaceState(
      {},
      '',
      '/auth/callback?error=access_denied&error_description=User%20canceled'
    );
    expect(consumeOAuthCallbackParams(window)).toEqual({
      kind: 'error',
      message: 'Sign-in was canceled.'
    });

    window.history.replaceState(
      {},
      '',
      '/auth/callback?error=email_not_verified&error_description=Please%20verify%20email'
    );
    expect(consumeOAuthCallbackParams(window)).toEqual({
      kind: 'error',
      message: 'Please verify your email address with your provider before signing in.'
    });

    window.history.replaceState({}, '', '/auth/callback?code=only_code');
    expect(consumeOAuthCallbackParams(window)).toEqual({
      kind: 'error',
      message: 'Missing sign-in callback parameters. Please try again.'
    });
  });

  it('starts OAuth PKCE flow with optional guest migration flag and rejects unsafe URLs', async () => {
    const navigate = vi.fn();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          authorizeUrl: 'https://proj.supabase.co/auth/v1/authorize?provider=google'
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          ok: true,
          authorizeUrl: 'javascript:alert(1)'
        })
      );

    await startOAuthSignIn('google', { migrateGuestData: true, navigate });
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth-oauth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'start',
        provider: 'google',
        redirectTo: `${window.location.origin}/auth/callback`
      }),
      signal: expect.any(AbortSignal)
    });
    expect(navigate).toHaveBeenCalledWith(
      'https://proj.supabase.co/auth/v1/authorize?provider=google'
    );
    expect(window.sessionStorage.getItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY)).toBe('1');
    expect(consumeOAuthGuestMigrationIntent()).toBe(true);
    expect(consumeOAuthGuestMigrationIntent()).toBe(false);

    await expect(
      startOAuthSignIn('azure', { migrateGuestData: true, navigate })
    ).rejects.toThrow('Could not start sign-in');
    expect(window.sessionStorage.getItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY)).toBeNull();
  });

  it('remembers on the way to Google for whom the guest work is meant, once', async () => {
    const start = async (answer: Response) => {
      keepPendingMail({ email: 'maya@example.invalid', at: null, again: false, bring: true, open: true });
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(answer);
      await startOAuthSignIn('google', { migrateGuestData: 'maya@example.invalid', navigate: vi.fn() });
    };
    const isFine = () => Response.json({ ok: true, authorizeUrl: 'https://proj.supabase.co/auth/v1/authorize' });
    await start(isFine());
    expect([consumeOAuthGuestMigrationIntent(), consumeOAuthGuestMigrationIntent()]).toEqual(['maya@example.invalid', false]);

    // Somebody turned around and signed in with the password. Then the address is nowhere in this tab.
    await start(isFine());
    forgetPendingMail();
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('maya');
    expect(consumeOAuthGuestMigrationIntent()).toBe(false);

    await expect(start(Response.json({ error: 'No' }, { status: 429 }))).rejects.toThrow('No');
    expect(consumeOAuthGuestMigrationIntent()).toBe(false);
  });

  it('exchanges auth code once, strips unexpected tokens, and deduplicates StrictMode calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        ok: true,
        access_token: 'oauth_jwt_1',
        refresh_token: 'should_be_stripped',
        provider_token: 'should_not_leak',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: 'u-oauth',
          email: 'user@example.com',
          user_metadata: { username: 'OAuth User' }
        }
      })
    );

    const [first, second] = await Promise.all([
      runSingleOAuthExchange('code_1', 'state_1'),
      runSingleOAuthExchange('code_1', 'state_1')
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth-oauth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'exchange', code: 'code_1', state: 'state_1' }),
      signal: expect.any(AbortSignal)
    });
    expect(first).toEqual(second);
    expect(first.access_token).toBe('oauth_jwt_1');
    expect('refresh_token' in first).toBe(false);
    expect('provider_token' in first).toBe(false);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({ error: 'OAuth session check failed.' }, { status: 403 })
    );
    await expect(exchangeOAuthCode('bad', 'bad')).rejects.toThrow('OAuth session check failed.');
  });

  it.each([
    ['on the way to Google', () => startOAuthSignIn('google', { migrateGuestData: true, navigate: vi.fn() })],
    ['on the way back', () => exchangeOAuthCode('code', 'state')]
  ])('gives up when our server never answers, %s', async (_, ask) => {
    const waiting = new AbortController();
    const limit = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(waiting.signal);
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, request) => new Promise((_resolve, reject) =>
      request?.signal?.addEventListener('abort', () => reject(request.signal!.reason))));
    let end: unknown = 'still waiting';
    void ask().catch((err) => (end = err));
    await Promise.resolve();
    expect([end, limit.mock.calls]).toEqual(['still waiting', [[20_000]]]);
    waiting.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    await vi.waitFor(() => expect(end).toEqual(new Error('Could not reach the sign-in service. Please try again.')));
    expect(sessionStorage.getItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY)).toBeNull();
  });

  it.each([
    ['on the way to Google', () => startOAuthSignIn('google', { navigate: vi.fn() }), 'Could not start sign-in. Please try again.'],
    ['on the way back', () => exchangeOAuthCode('code', 'state'), 'Sign-in could not be completed. Please try again.']
  ])('shows only sentences, whoever refuses %s', async (_, ask, words) => {
    for (const body of [{ error: { code: 'refused', message: 'Refused' } }, null, 'Refused']) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(body, { status: 429 }));
      await expect(ask()).rejects.toThrow(new Error(words));
    }
  });

  it('applies OAuth session strictly in memory and clears legacy localStorage tokens', () => {
    window.localStorage.setItem(
      SUPABASE_SESSION_KEY,
      JSON.stringify({ access_token: 'old', refresh_token: 'old_rt' })
    );

    const user = applyInMemorySupabaseSession({
      access_token: 'fresh_oauth_jwt',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'u-123',
        email: 'karthik@example.com',
        user_metadata: { username: 'Karthik' }
      }
    });

    expect(user).toMatchObject({
      id: 'u-123',
      email: 'karthik@example.com',
      username: 'Karthik',
      provider: 'supabase'
    });
    expect(getSupabaseAccessToken()).toBe('fresh_oauth_jwt');
    expect(window.localStorage.getItem(SUPABASE_SESSION_KEY)).toBeNull();
  });

  it('hides OAuth buttons when flags are off and renders enabled buttons in supabase mode', async () => {
    const startOAuth = vi.fn().mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({
      status: 'guest',
      user: null,
      modalOpen: true,
      modalTab: 'signin',
      providerName: 'supabase',
      oauthError: null,
      clearOAuthError: vi.fn(),
      closeAuthModal: vi.fn(),
      openAuthModal: vi.fn(),
      signIn: vi.fn(),
      signUp: vi.fn(),
      startOAuth,
      completeUsernameSetup: vi.fn(),
      signOut: vi.fn()
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    let root: Root = createRoot(container);

    vi.stubEnv('VITE_OAUTH_GOOGLE_ENABLED', '');
    vi.stubEnv('VITE_OAUTH_AZURE_ENABLED', '');
    await act(async () => {
      root.render(<AuthModal />);
    });
    expect(container.textContent).not.toContain('Continue with Google');
    expect(container.textContent).not.toContain('Continue with Microsoft');

    vi.stubEnv('VITE_OAUTH_GOOGLE_ENABLED', 'true');
    vi.stubEnv('VITE_OAUTH_AZURE_ENABLED', 'true');
    await act(async () => {
      root.unmount();
      root = createRoot(container);
      root.render(<AuthModal />);
    });
    expect(container.textContent).toContain('Continue with Google');
    expect(container.textContent).toContain('Continue with Microsoft');

    const googleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Continue with Google')
    );
    await act(async () => {
      googleBtn?.click();
    });
    expect(startOAuth).toHaveBeenCalledWith('google', { migrateGuestData: false });

    mockUseAuth.mockReturnValue({
      ...mockUseAuth(),
      providerName: 'local-encrypted'
    });
    await act(async () => {
      root.unmount();
      root = createRoot(container);
      root.render(<AuthModal />);
    });
    expect(container.textContent).not.toContain('Continue with Google');
    expect(container.textContent).not.toContain('Continue with Microsoft');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('marks OAuth users without a valid username for first-login onboarding and saves username', async () => {
    const newOAuthUser = applyInMemorySupabaseSession({
      access_token: 'oauth_new_jwt',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u-new', email: 'alex@gmail.com' }
    });
    expect(newOAuthUser?.needsUsername).toBe(true);

    const existingLinkedUser = applyInMemorySupabaseSession({
      access_token: 'oauth_existing_jwt',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'u-old',
        email: 'alex@gmail.com',
        user_metadata: { username: 'alex_original' }
      }
    });
    expect(existingLinkedUser?.needsUsername).toBeUndefined();
    expect(existingLinkedUser?.username).toBe('alex_original');

    const completeUsernameSetup = vi.fn().mockResolvedValue(undefined);
    mockUseAuth.mockReturnValue({
      status: 'authenticated',
      user: newOAuthUser,
      modalOpen: false,
      modalTab: 'signin',
      providerName: 'supabase',
      oauthError: null,
      clearOAuthError: vi.fn(),
      closeAuthModal: vi.fn(),
      openAuthModal: vi.fn(),
      signIn: vi.fn(),
      signUp: vi.fn(),
      startOAuth: vi.fn(),
      completeUsernameSetup,
      signOut: vi.fn()
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<AuthModal />);
    });
    expect(container.textContent).toContain('Choose your username');

    const input = container.querySelector('input[type="text"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      setter?.call(input, 'alex_unique');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(completeUsernameSetup).toHaveBeenCalledWith('alex_unique', '');

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
