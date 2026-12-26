import { getCloudSyncConfig } from '../storage/cloudSyncAdapter';
import { getActiveUserScopeId } from '../storage/scope';
import { getEnabledOAuthProviders, type OAuthProviderId } from './oauthClient';
import { getSupabaseAccessToken, getValidSupabaseAccessToken } from './supabaseAuthAdapter';

/** Tells the app that the server no longer knows this account. */
export const ACCOUNT_DELETED_EVENT = 'playground:account-deleted';

interface TokenDetails { sub?: string; app_metadata?: { provider?: unknown; providers?: unknown } }

/** Reads what the server wrote in the session token. The server still checks everything itself. */
export function readToken(token: string | null): TokenDetails {
  try {
    const payload = token?.split('.')[1];
    if (!payload) return {};
    const part = payload.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(part), (char) => char.charCodeAt(0));
    return (JSON.parse(new TextDecoder().decode(bytes)) ?? {}) as TokenDetails;
  } catch {
    return {};
  }
}

export type IdentityMethod = 'password' | OAuthProviderId;

/** The ways this account can sign in. When the token does not say, offers everything the site has. */
export function getIdentityMethods(): IdentityMethod[] {
  const details = readToken(getSupabaseAccessToken()).app_metadata;
  const names = Array.isArray(details?.providers) ? details.providers : [details?.provider];
  const known = (['google', 'azure'] as const).filter((name) => names.includes(name));
  const methods: IdentityMethod[] = names.includes('email') ? ['password', ...known] : known;
  return methods.length ? methods : ['password', ...getEnabledOAuthProviders()];
}

// Signing in with Google leaves the page. This remembers, for one tab, one account and a
// few minutes, why it left. It never deletes anything by itself.
const INTENT_KEY = 'karthik_pg_delete_account_v1';
const INTENT_MS = 10 * 60 * 1000;

export function rememberDeletion(uid: string): void {
  window.sessionStorage.setItem(INTENT_KEY, JSON.stringify({ uid, at: Date.now() }));
}

export function forgetDeletion(): void {
  try {
    window.sessionStorage.removeItem(INTENT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/** Returns the account that was being deleted, once. */
export function takeDeletion(): string | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(INTENT_KEY) ?? 'null') as { uid?: unknown; at?: unknown } | null;
    forgetDeletion();
    if (typeof saved?.uid !== 'string' || typeof saved.at !== 'number') return null;
    return Math.abs(Date.now() - saved.at) < INTENT_MS ? saved.uid : null;
  } catch {
    return null;
  }
}

export class DeletionError extends Error {
  /** `signInAgain` is true when the last sign-in is too old to allow it. */
  constructor(message: string, readonly signInAgain = false) {
    super(message);
  }
}

const UNSURE = 'The connection was lost before the answer arrived, so your account may or may not be deleted. ' +
  'Press “Delete forever” again to finish or to check.';

/** Resolves only when the server confirmed that this account is gone. */
export async function requestAccountDeletion(uid: string): Promise<void> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  const token = await getValidSupabaseAccessToken();
  if (!supabaseUrl || !supabaseAnonKey || !token) {
    throw new DeletionError('Could not reach your account. Nothing was deleted. Check your connection and try again.');
  }
  // The request names no account, so make sure the session belongs to the one on screen.
  if (getActiveUserScopeId() !== uid || readToken(token).sub !== uid) {
    throw new DeletionError('Your account changed in another tab. Nothing was deleted.');
  }
  let status: number;
  let answer: unknown;
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/delete_my_account`, {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}'
    });
    status = response.status;
    answer = await response.json();
  } catch {
    return confirmDeleted(token);
  }
  if (status === 200 && answer === true) return;
  const { message, code } = (answer ?? {}) as { message?: string; code?: string };
  if (message === 'fresh_sign_in_required') {
    throw new DeletionError('It has been more than 10 minutes since you signed in. Nothing was deleted. Sign in again to continue.', true);
  }
  if (status === 401) throw new DeletionError('Your session ended. Nothing was deleted. Sign in again to continue.', true);
  if (code === 'PGRST202') throw new DeletionError('Deleting accounts is not available yet. Nothing was deleted.');
  // With a code, the database refused and undid everything. The exception is a connection that
  // broke, because that can happen just after everything was saved.
  if (code && !/^(08|57P|PGRST0)/.test(code)) {
    throw new DeletionError('Your account could not be deleted. Nothing was deleted. Try again in a minute.');
  }
  return confirmDeleted(token);
}

/** For when the answer was lost. */
async function confirmDeleted(token: string): Promise<void> {
  if (!(await isAccountDeleted(token))) throw new DeletionError(UNSURE);
}

/** True only when the server says that this session's account no longer exists. */
async function isAccountDeleted(token: string): Promise<boolean> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
      headers: { apikey: supabaseAnonKey ?? '', Authorization: `Bearer ${token}` }
    });
    if (response.status !== 403 && response.status !== 404) return false;
    const { code, error_code: errorCode } = (await response.json()) as { code?: unknown; error_code?: unknown };
    return code === 'user_not_found' || errorCode === 'user_not_found';
  } catch {
    return false;
  }
}

const CHECK_EVERY_MS = 5 * 60 * 1000;
let lastCheck: { uid: string; at: number } | null = null;

/**
 * A session keeps working for up to an hour after its account was deleted on another device.
 * Call this when the server refuses something in a way that a deleted account would explain.
 */
export async function checkAccountStillExists(uid: string): Promise<void> {
  if (lastCheck?.uid === uid && Date.now() - lastCheck.at < CHECK_EVERY_MS) return;
  lastCheck = { uid, at: Date.now() };
  const token = getSupabaseAccessToken();
  if (!token || readToken(token).sub !== uid || !(await isAccountDeleted(token))) return;
  window.dispatchEvent(new CustomEvent(ACCOUNT_DELETED_EVENT, { detail: { userId: uid } }));
}
