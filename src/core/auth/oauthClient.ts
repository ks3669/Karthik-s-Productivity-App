import type { GuestWork } from './guestWork';
import { readPendingMail } from './pendingMail';
import { serverAnswer } from './serverAnswer';

export type OAuthProviderId = 'google' | 'azure';

export const OAUTH_CALLBACK_PATH = '/auth/callback';
export const OAUTH_MIGRATE_GUEST_STORAGE_KEY = 'karthik_pg_oauth_migrate_guest_v1';

export interface OAuthClientSession {
  access_token: string;
  expires_in?: number;
  expires_at?: number;
  user?: {
    id: string;
    email?: string;
    created_at?: string;
    user_metadata?: { username?: string; called?: string };
  };
}

export type OAuthCallbackParams =
  | { kind: 'code'; code: string; state: string }
  | { kind: 'error'; message: string };

interface OAuthEnvFlags {
  VITE_OAUTH_GOOGLE_ENABLED?: string;
  VITE_OAUTH_AZURE_ENABLED?: string;
}

const DEFAULT_CALLBACK_ERROR = 'Sign-in could not be completed. Please try again.';
/** How long the page waits for our server. */
const PATIENCE_MS = 20_000;

let pendingCallbackExchange: Promise<OAuthClientSession> | null = null;

function sanitizeErrorMessage(error: string | null, description: string | null): string {
  const combined = `${error || ''} ${description || ''}`.trim();
  if (!combined) return DEFAULT_CALLBACK_ERROR;
  if (/access_denied|cancel/i.test(combined)) return 'Sign-in was canceled.';
  if (/email/i.test(combined) && /verif/i.test(combined)) {
    return 'Please verify your email address with your provider before signing in.';
  }
  return DEFAULT_CALLBACK_ERROR;
}

/**
 * Returns the identity-only OAuth providers enabled via Vite env flags.
 * Both default to off so unconfigured deployments never show broken buttons.
 */
export function getEnabledOAuthProviders(
  env: OAuthEnvFlags = import.meta.env as OAuthEnvFlags
): OAuthProviderId[] {
  const enabled: OAuthProviderId[] = [];
  if (env.VITE_OAUTH_GOOGLE_ENABLED === 'true') enabled.push('google');
  if (env.VITE_OAUTH_AZURE_ENABLED === 'true') enabled.push('azure');
  return enabled;
}

/** The address of a remembered tick stays in `pendingMail`, so that it is forgotten there and nowhere else. */
function setGuestMigrationIntent(work: GuestWork): void {
  if (typeof window === 'undefined') return;
  try {
    if (work) {
      window.sessionStorage.setItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY, work === true ? '1' : 'mail');
    } else {
      window.sessionStorage.removeItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures (private mode / quota).
  }
}

export function consumeOAuthGuestMigrationIntent(): GuestWork {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY);
    window.sessionStorage.removeItem(OAUTH_MIGRATE_GUEST_STORAGE_KEY);
    return raw === '1' || (raw === 'mail' && readPendingMail()?.email) || false;
  } catch {
    return false;
  }
}

function isSafeAuthorizeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

/**
 * Starts the server-managed PKCE OAuth flow via POST /api/auth-oauth and redirects
 * the browser to Supabase's identity-only authorize endpoint.
 */
export async function startOAuthSignIn(
  provider: OAuthProviderId,
  options: { migrateGuestData?: GuestWork; navigate?: (url: string) => void } = {}
): Promise<void> {
  if (typeof window === 'undefined') {
    throw new Error('OAuth sign-in is only available in the browser.');
  }

  setGuestMigrationIntent(options.migrateGuestData ?? false);

  const redirectTo = `${window.location.origin}${OAUTH_CALLBACK_PATH}`;
  let response: Response;
  try {
    response = await fetch('/api/auth-oauth', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'start',
        provider,
        redirectTo
      }),
      signal: AbortSignal.timeout(PATIENCE_MS)
    });
  } catch {
    setGuestMigrationIntent(false);
    throw new Error('Could not reach the sign-in service. Please try again.');
  }

  const data = await serverAnswer<{ authorizeUrl: string }>(response);
  if (!response.ok || typeof data.authorizeUrl !== 'string' || !isSafeAuthorizeUrl(data.authorizeUrl)) {
    setGuestMigrationIntent(false);
    throw new Error(data.error || 'Could not start sign-in. Please try again.');
  }

  const navigate = options.navigate ?? ((url: string) => window.location.assign(url));
  navigate(data.authorizeUrl);
}

/**
 * Reads OAuth callback query parameters from /auth/callback and immediately strips
 * them from the browser URL so authorization codes never remain in history or referrers.
 */
export function consumeOAuthCallbackParams(
  win: Pick<Window, 'location' | 'history'> | undefined = typeof window === 'undefined'
    ? undefined
    : window
): OAuthCallbackParams | null {
  if (!win) return null;
  if (win.location.pathname !== OAUTH_CALLBACK_PATH) return null;

  const params = new URLSearchParams(win.location.search);
  const code = (params.get('code') || '').trim();
  const state = (params.get('oauth_state') || '').trim();
  const error = params.get('error');
  const errorDescription = params.get('error_description');

  // Always clear /auth/callback and query params immediately.
  win.history.replaceState({}, '', '/');

  if (error) {
    return { kind: 'error', message: sanitizeErrorMessage(error, errorDescription) };
  }
  if (!code || !state) {
    return { kind: 'error', message: 'Missing sign-in callback parameters. Please try again.' };
  }
  return { kind: 'code', code, state };
}

/**
 * Exchanges the authorization code and PKCE state via POST /api/auth-oauth.
 * Server stores the refresh token in an HttpOnly cookie and strips provider tokens.
 */
export async function exchangeOAuthCode(code: string, state: string): Promise<OAuthClientSession> {
  const response = await fetch('/api/auth-oauth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'exchange',
      code,
      state
    }),
    signal: AbortSignal.timeout(PATIENCE_MS)
  }).catch(() => {
    throw new Error('Could not reach the sign-in service. Please try again.');
  });

  const data = await serverAnswer<OAuthClientSession>(response);
  if (!response.ok || typeof data.access_token !== 'string' || !data.access_token) {
    throw new Error(data.error || DEFAULT_CALLBACK_ERROR);
  }

  return {
    access_token: data.access_token,
    expires_in: data.expires_in,
    expires_at: data.expires_at,
    user: data.user
  };
}

/**
 * Deduplicates a single callback exchange so React StrictMode double-mounts never
 * burn the single-use HttpOnly PKCE cookie twice.
 */
export function runSingleOAuthExchange(code: string, state: string): Promise<OAuthClientSession> {
  if (!pendingCallbackExchange) {
    pendingCallbackExchange = exchangeOAuthCode(code, state).finally(() => {
      pendingCallbackExchange = null;
    });
  }
  return pendingCallbackExchange;
}
