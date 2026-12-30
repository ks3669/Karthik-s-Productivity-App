import { getCloudSyncConfig } from '../storage/cloudSyncAdapter';
import {
  AuthTrouble,
  type AuthAdapter,
  type AuthUser,
  type SignInInput,
  type SignOutScope,
  type SignUpInput
} from './AuthAdapter';
import { cleanCalledName } from './calledName';
import { evaluatePasswordStrength, validateEmail, validateUsername } from './crypto';
import { serverAnswer } from './serverAnswer';
import { broadcastAuthEvent } from './sessionChannel';

export const SUPABASE_SESSION_KEY = 'karthik_playground_supabase_session_v1';

interface SupabaseTokenPayload {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  expires_at?: number;
  user?: {
    id: string;
    email?: string;
    created_at?: string;
    user_metadata?: { username?: string; called?: string };
  };
}

let memorySession: SupabaseTokenPayload | null = null;
let sessionEpoch = 0;
let inflightRefresh: { epoch: number; tokenKey: string; request: Promise<string | null> } | null = null;

function isUnitTestMode(): boolean {
  return import.meta.env?.MODE === 'test';
}

function normalizeScope(scope?: SignOutScope): SignOutScope {
  return scope === 'local' ? 'local' : 'global';
}

function normalizeSession(
  payload: SupabaseTokenPayload,
  fallbackUser?: SupabaseTokenPayload['user']
): SupabaseTokenPayload {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt =
    payload.expires_at ??
    (typeof payload.expires_in === 'number' ? nowSec + payload.expires_in : undefined);
  return {
    access_token: payload.access_token,
    expires_in: payload.expires_in,
    expires_at: expiresAt,
    user: payload.user ?? fallbackUser
  };
}

function readLegacyStoredSession(): SupabaseTokenPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SUPABASE_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SupabaseTokenPayload;
  } catch {
    return null;
  }
}

function clearLegacyStoredSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SUPABASE_SESSION_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function isCurrentTestSession(session: SupabaseTokenPayload): boolean {
  const current = readLegacyStoredSession();
  return current?.access_token === session.access_token &&
    current?.refresh_token === session.refresh_token;
}

function readActiveSession(): SupabaseTokenPayload | null {
  if (isUnitTestMode()) {
    const legacy = readLegacyStoredSession();
    if (legacy) return legacy;
  }
  return memorySession?.access_token ? memorySession : null;
}

function persistSession(
  payload: SupabaseTokenPayload,
  fallbackUser?: SupabaseTokenPayload['user'],
  { keepLegacyForTest = false }: { keepLegacyForTest?: boolean } = {}
): void {
  const normalized = normalizeSession(payload, fallbackUser);
  memorySession = normalized;
  if (keepLegacyForTest && isUnitTestMode() && payload.refresh_token) {
    window.localStorage.setItem(
      SUPABASE_SESSION_KEY,
      JSON.stringify({ ...normalized, refresh_token: payload.refresh_token })
    );
  } else {
    clearLegacyStoredSession();
  }
}

export function clearInMemorySupabaseSession(): void {
  sessionEpoch += 1;
  memorySession = null;
  inflightRefresh = null;
}

/**
 * Stores a short-lived Supabase access token returned by a server-side auth flow
 * (such as `/api/auth-oauth`) in memory only, clearing any legacy localStorage copy.
 */
export function applyInMemorySupabaseSession(payload: SupabaseTokenPayload): AuthUser | null {
  if (!payload?.access_token) return null;
  sessionEpoch += 1;
  inflightRefresh = null;
  persistSession(payload);
  return mapSupabaseUser(payload.user);
}

export function getSupabaseAccessToken(): string | null {
  return readActiveSession()?.access_token || null;
}

async function callAuthBff(
  body: Record<string, unknown>,
  accessToken?: string | null,
  signal?: AbortSignal
): Promise<Response> {
  return fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
    },
    body: JSON.stringify(body),
    signal
  });
}

/** How long somebody waits after a press. Sending a mail alone takes a few seconds. */
const PATIENCE_MS = 20_000;
const NO_ANSWER = 'The sign-in service does not answer. Please try again in a moment.';
const NOT_REACHED = 'The sign-in service cannot be reached right now. Please try again in a few minutes.';
const TOO_OFTEN = 'Many tries in a short time. Please wait a few minutes.';

/**
 * Asks our server after somebody pressed a button. The waiting has an end, and every "no" comes back as
 * an error with words. Not for `refresh`: a slow answer there must never look like being signed out.
 */
async function askAuthBff<Answer extends object>(
  body: Record<string, unknown>,
  accessToken?: string | null
): Promise<Partial<Answer>> {
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), PATIENCE_MS);
  try {
    const res = await callAuthBff(body, accessToken, waiting.signal);
    const data = await serverAnswer<Answer>(res);
    if (waiting.signal.aborted) throw new AuthTrouble('silent', NO_ANSWER);
    if (res.ok) return data;
    // Our own server always says why. Without words the answer came from the host or from somewhere on the way.
    const words = data.error || (res.status === 429 ? TOO_OFTEN : NOT_REACHED);
    if (data.code === 'no_answer' || (res.status >= 500 && !data.error)) throw new AuthTrouble('silent', words);
    if (data.code === 'address_not_confirmed') throw new AuthTrouble('confirm', words);
    if (data.code === 'username_taken') throw new AuthTrouble('taken', words);
    if (data.code === 'wrong_password') throw new AuthTrouble('wrong', words);
    // Being asked to wait is nobody's mistake either.
    if (res.status >= 500 || res.status === 429 || !data.error) throw new AuthTrouble('service', words);
    throw new Error(words);
  } catch (err) {
    throw waiting.signal.aborted ? new AuthTrouble('silent', NO_ANSWER) : err;
  } finally {
    clearTimeout(timer);
  }
}

function expireSession(legacy: SupabaseTokenPayload | null) {
  const hadSession = Boolean(memorySession?.access_token || legacy?.refresh_token);
  const expiredUserId = memorySession?.user?.id ?? legacy?.user?.id ?? null;
  memorySession = null;
  if (hadSession && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('playground:auth-session-expired'));
    broadcastAuthEvent({ type: 'session-expired', userId: expiredUserId });
  }
}

/**
 * Exchanges the server-managed HttpOnly refresh cookie (or migrates a legacy
 * pre-update localStorage refresh token once) for a fresh in-memory JWT access token.
 * Deduplicates concurrent calls and discards late responses after logout or account switch.
 */
export async function refreshSupabaseSession(): Promise<string | null> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  const legacy = readLegacyStoredSession();
  if (isUnitTestMode() && legacy?.refresh_token) {
    if (inflightRefresh?.tokenKey === legacy.refresh_token) return inflightRefresh.request;
    const tokenKey = legacy.refresh_token;
    const request = (async () => {
      try {
        const refreshRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: supabaseAnonKey
          },
          body: JSON.stringify({ refresh_token: legacy.refresh_token })
        });
        if (!isCurrentTestSession(legacy)) return null;
        if (!refreshRes.ok) {
          if (refreshRes.status === 400 || refreshRes.status === 401) {
            memorySession = null;
            clearLegacyStoredSession();
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('playground:auth-session-expired'));
            }
          }
          return null;
        }
        const refreshed = (await refreshRes.json()) as SupabaseTokenPayload;
        if (!isCurrentTestSession(legacy) || !refreshed.access_token) return null;
        persistSession(refreshed, legacy.user, { keepLegacyForTest: true });
        return refreshed.access_token;
      } catch {
        return null;
      }
    })();

    inflightRefresh = { epoch: sessionEpoch, tokenKey, request };
    try {
      return await request;
    } finally {
      if (inflightRefresh?.request === request) inflightRefresh = null;
    }
  }

  const epochAtStart = sessionEpoch;
  if (inflightRefresh?.epoch === epochAtStart && inflightRefresh.tokenKey === '__bff__') {
    return inflightRefresh.request;
  }

  const request = (async () => {
    try {
      const legacyRefreshToken = legacy?.refresh_token || undefined;
      const refreshRes = await callAuthBff({
        action: 'refresh',
        ...(legacyRefreshToken ? { legacyRefreshToken } : {})
      });
      if (legacyRefreshToken) {
        clearLegacyStoredSession();
      }
      if (sessionEpoch !== epochAtStart) return null;
      if (!refreshRes.ok) {
        if (refreshRes.status === 400 || refreshRes.status === 401) {
          expireSession(legacy);
        }
        return null;
      }
      const refreshed = (await refreshRes.json()) as SupabaseTokenPayload;
      if (sessionEpoch !== epochAtStart || !refreshed.access_token) return null;
      persistSession(refreshed, memorySession?.user ?? legacy?.user);
      return refreshed.access_token;
    } catch {
      return null;
    }
  })();

  inflightRefresh = { epoch: epochAtStart, tokenKey: '__bff__', request };
  try {
    return await request;
  } finally {
    if (inflightRefresh?.request === request) inflightRefresh = null;
  }
}

/**
 * Returns an active Supabase JWT access token, automatically refreshing it via
 * the HttpOnly cookie if its expiration timestamp is missing or near expiry.
 */
export async function getValidSupabaseAccessToken(minTtlSeconds = 60): Promise<string | null> {
  const stored = readActiveSession();
  const epochAtStart = sessionEpoch;
  const nowSec = Math.floor(Date.now() / 1000);

  if (stored?.access_token && stored.expires_at && stored.expires_at - minTtlSeconds > nowSec) {
    return stored.access_token;
  }

  const fresh = await refreshSupabaseSession();
  if (fresh) return fresh;

  if (isUnitTestMode() && stored) {
    return isCurrentTestSession(stored) ? stored.access_token : null;
  }
  if (sessionEpoch !== epochAtStart) return null;
  return memorySession?.access_token || null;
}

function mapSupabaseUser(raw: SupabaseTokenPayload['user']): AuthUser | null {
  if (!raw?.id || !raw.email) return null;
  const rawUsername =
    typeof raw.user_metadata?.username === 'string' ? raw.user_metadata.username.trim() : '';
  const hasValidUsername = Boolean(rawUsername && validateUsername(rawUsername).valid);
  const called = cleanCalledName(raw.user_metadata?.called);
  return {
    id: raw.id,
    email: raw.email,
    username: hasValidUsername ? rawUsername : raw.email.split('@')[0] ?? raw.email,
    createdAt: raw.created_at ? Date.parse(raw.created_at) : Date.now(),
    provider: 'supabase',
    ...(called && { called }),
    ...(hasValidUsername ? {} : { needsUsername: true })
  };
}

/**
 * Synchronously reads an unexpired in-memory Supabase session profile.
 */
export function getCachedSupabaseSessionUser(minTtlSeconds = 60): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) return null;

  const stored = readActiveSession();
  if (!stored?.access_token || !stored.user) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!stored.expires_at || stored.expires_at - minTtlSeconds <= nowSec) {
    return null;
  }
  return mapSupabaseUser(stored.user);
}

/**
 * Cloud AuthAdapter backed by `/api/auth` HttpOnly refresh cookies and
 * short-lived in-memory access tokens (zero tokens persisted in localStorage).
 */
export const supabaseAuthAdapter: AuthAdapter = {
  providerName: 'supabase',

  async getSession(): Promise<AuthUser | null> {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    if (!supabaseUrl || !supabaseAnonKey) return null;

    const fastCached = getCachedSupabaseSessionUser();
    if (fastCached) return fastCached;

    const epochAtStart = sessionEpoch;
    try {
      const token = await refreshSupabaseSession();
      if (!token || sessionEpoch !== epochAtStart) return null;

      const refreshedUser = mapSupabaseUser(readActiveSession()?.user);
      if (refreshedUser) return refreshedUser;

      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`
        }
      });

      if (sessionEpoch !== epochAtStart) return null;
      if (!res.ok) {
        memorySession = null;
        clearLegacyStoredSession();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('playground:auth-session-expired'));
        }
        return null;
      }
      const userObj = (await res.json()) as SupabaseTokenPayload['user'];
      return sessionEpoch === epochAtStart ? mapSupabaseUser(userObj) : null;
    } catch {
      return null;
    }
  },

  async signUp(input: SignUpInput): Promise<AuthUser> {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase credentials are not configured.');
    }

    const uCheck = validateUsername(input.username);
    if (!uCheck.valid) throw new Error(uCheck.error || 'Invalid username.');
    const eCheck = validateEmail(input.email);
    if (!eCheck.valid) throw new Error(eCheck.error || 'Invalid email.');
    if (!evaluatePasswordStrength(input.password).valid) {
      throw new Error(
        'Password must be at least 8 characters and include uppercase, lowercase, a number, and a symbol.'
      );
    }

    const data = await askAuthBff<SupabaseTokenPayload & { needsConfirmation: boolean }>({
      action: 'signup',
      email: eCheck.value,
      password: input.password,
      username: uCheck.value,
      ...(input.called && { called: input.called })
    }).catch((err: unknown) => {
      // The question may have arrived even when the answer did not.
      const mayExist = err instanceof AuthTrouble ? err.kind === 'silent' : err instanceof TypeError && navigator.onLine !== false;
      throw mayExist
        ? new AuthTrouble('silent', 'No clear answer came back, but your account may exist. Look into your mail before you try again.')
        : err;
    });
    if (data.needsConfirmation) {
      throw new AuthTrouble('confirm', 'Check your mail, and press the link in it.');
    }
    if (!data.access_token) throw new AuthTrouble('service', NOT_REACHED);

    sessionEpoch += 1;
    persistSession(data as SupabaseTokenPayload);
    const mapped = mapSupabaseUser(data.user);
    if (!mapped) {
      throw new AuthTrouble('service', 'Account created. Please sign in.');
    }
    return mapped;
  },

  async signIn(input: SignInInput): Promise<AuthUser> {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Supabase credentials are not configured.');
    }

    const email = input.identifier.trim().toLowerCase();
    if (!email.includes('@')) {
      throw new Error('Please sign in with your email address for online accounts.');
    }

    const data = await askAuthBff<SupabaseTokenPayload>({
      action: 'signin',
      email,
      password: input.password
    });
    if (!data.access_token) throw new AuthTrouble('service', NOT_REACHED);

    sessionEpoch += 1;
    persistSession(data as SupabaseTokenPayload);
    const mapped = mapSupabaseUser(data.user);
    if (!mapped) throw new Error('Unable to read signed-in profile.');
    return mapped;
  },

  async signOut(scope?: SignOutScope): Promise<boolean> {
    const safeScope = normalizeScope(scope);
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    const legacy = isUnitTestMode() ? readLegacyStoredSession() : null;
    const token = legacy?.access_token ?? memorySession?.access_token ?? null;
    const userId = legacy?.user?.id ?? memorySession?.user?.id ?? null;

    sessionEpoch += 1;
    memorySession = null;
    inflightRefresh = null;
    clearLegacyStoredSession();

    if (legacy && isUnitTestMode() && supabaseUrl && supabaseAnonKey) {
      try {
        if (token) {
          const response = await fetch(`${supabaseUrl}/auth/v1/logout?scope=${safeScope}`, {
            method: 'POST',
            headers: {
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${token}`
            }
          });
          broadcastAuthEvent({ type: 'signed-out', userId });
          return response.ok;
        }
      } catch {
        broadcastAuthEvent({ type: 'signed-out', userId });
        return false;
      }
      broadcastAuthEvent({ type: 'signed-out', userId });
      return false;
    }

    try {
      const response = await callAuthBff(
        { action: 'signout', scope: safeScope },
        token
      );
      broadcastAuthEvent({ type: 'signed-out', userId });
      if (!response.ok) return false;
      const data = (await response.json().catch(() => ({}))) as { confirmed?: boolean };
      return Boolean(data.confirmed);
    } catch {
      broadcastAuthEvent({ type: 'signed-out', userId });
      return false;
    }
  }
};

/** Asks for the confirmation mail once more. The answer is the same for every address. */
export async function resendConfirmation(email: string): Promise<void> {
  const { ok } = await askAuthBff<{ ok: boolean }>({ action: 'resend', email });
  if (!ok) throw new AuthTrouble('service', NOT_REACHED);
}

/** Removes the sign-in cookie of an account that no longer exists. There is no session left to end. */
export async function dropSupabaseSessionCookie(): Promise<void> {
  await fetch('/api/auth', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'signout', scope: 'local' }),
    signal: AbortSignal.timeout(5000)
  }).catch(() => {
    // The cookie no longer works, and the server clears it the next time it is used.
  });
}

/**
 * Saves a chosen unique username for a newly created OAuth account via `/api/auth`, and what to call its owner.
 * Preserves the current in-memory access token (no extra refresh round-trip).
 */
export async function updateSupabaseUsername(username: string, called = ''): Promise<AuthUser> {
  const check = validateUsername(username);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid username.');
  }
  const token = await getValidSupabaseAccessToken();
  if (!token) {
    throw new Error('Your session expired. Please sign in again.');
  }
  const data = await askAuthBff<{ user: SupabaseTokenPayload['user'] }>(
    { action: 'set-username', username: check.value, ...(called && { called }) },
    token
  );
  if (!data.user) {
    throw new Error('Could not save username right now.');
  }
  const names = { username: check.value, ...(called && { called }) };
  if (memorySession) {
    memorySession = {
      ...memorySession,
      user: {
        ...memorySession.user,
        ...data.user,
        user_metadata: names
      }
    };
  }
  const mapped = mapSupabaseUser({
    ...data.user,
    user_metadata: names
  });
  if (!mapped) {
    throw new Error('Could not read updated profile.');
  }
  return mapped;
}

/**
 * Triggers a Supabase password reset email for the currently signed-in account.
 */
export async function sendSupabasePasswordReset(email: string): Promise<void> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase cloud authentication is not configured.');
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Account email is required.');
  }

  const res = await fetch(`${supabaseUrl}/auth/v1/recover`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey
    },
    body: JSON.stringify({ email: cleanEmail })
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string };
    throw new Error(err.error_description || err.msg || 'Could not send reset email right now.');
  }
}
