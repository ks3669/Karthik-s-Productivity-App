import { getCloudSyncConfig } from '../storage/cloudSyncAdapter';
import type { AuthAdapter, AuthUser, SignInInput, SignUpInput } from './AuthAdapter';
import { evaluatePasswordStrength, validateEmail, validateUsername } from './crypto';

export const SUPABASE_SESSION_KEY = 'karthik_playground_supabase_session_v1';

interface SupabaseTokenPayload {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  expires_at?: number;
  user?: {
    id: string;
    email?: string;
    created_at?: string;
    user_metadata?: { username?: string };
  };
}

let inflightRefresh: { token: string; request: Promise<string | null> } | null = null;

function isCurrentSession(session: SupabaseTokenPayload): boolean {
  const current = readStoredSupabaseSession();
  return current?.access_token === session.access_token &&
    current?.refresh_token === session.refresh_token;
}

function persistSupabaseSession(payload: SupabaseTokenPayload, fallbackUser?: SupabaseTokenPayload['user']): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt =
    payload.expires_at ??
    (typeof payload.expires_in === 'number' ? nowSec + payload.expires_in : undefined);
  const normalized: SupabaseTokenPayload = {
    ...payload,
    expires_at: expiresAt,
    user: payload.user ?? fallbackUser
  };
  window.localStorage.setItem(SUPABASE_SESSION_KEY, JSON.stringify(normalized));
}

function readStoredSupabaseSession(): SupabaseTokenPayload | null {
  try {
    const raw = window.localStorage.getItem(SUPABASE_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SupabaseTokenPayload;
  } catch {
    return null;
  }
}

export function getSupabaseAccessToken(): string | null {
  return readStoredSupabaseSession()?.access_token || null;
}

/**
 * Exchanges the stored Supabase refresh_token for a fresh JWT access token.
 * Deduplicates concurrent calls so parallel pushes/pulls share one refresh.
 */
export async function refreshSupabaseSession(): Promise<string | null> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  const stored = readStoredSupabaseSession();
  if (!supabaseUrl || !supabaseAnonKey || !stored?.refresh_token) {
    return null;
  }

  if (inflightRefresh?.token === stored.refresh_token) return inflightRefresh.request;

  const request = (async () => {
    try {
      const refreshRes = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey
        },
        body: JSON.stringify({ refresh_token: stored.refresh_token })
      });
      if (!isCurrentSession(stored)) return null;
      if (!refreshRes.ok) {
        if (refreshRes.status === 400 || refreshRes.status === 401) {
          window.localStorage.removeItem(SUPABASE_SESSION_KEY);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('playground:auth-session-expired'));
          }
        }
        return null;
      }
      const refreshed = (await refreshRes.json()) as SupabaseTokenPayload;
      if (!isCurrentSession(stored) || !refreshed.access_token) return null;
      persistSupabaseSession(refreshed, stored.user);
      return refreshed.access_token;
    } catch {
      return null;
    }
  })();

  inflightRefresh = { token: stored.refresh_token, request };
  try {
    return await request;
  } finally {
    if (inflightRefresh?.request === request) inflightRefresh = null;
  }
}

/**
 * Returns an active Supabase JWT access token, automatically refreshing it
 * if its expiration timestamp is missing or within `minTtlSeconds` of expiry.
 */
export async function getValidSupabaseAccessToken(minTtlSeconds = 60): Promise<string | null> {
  const stored = readStoredSupabaseSession();
  if (!stored?.access_token) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (stored.expires_at && stored.expires_at - minTtlSeconds > nowSec) {
    return stored.access_token;
  }

  if (stored.refresh_token) {
    const fresh = await refreshSupabaseSession();
    if (fresh) return fresh;
    if (!isCurrentSession(stored)) return null;
  }
  return stored.access_token;
}

function mapSupabaseUser(raw: SupabaseTokenPayload['user']): AuthUser | null {
  if (!raw?.id || !raw.email) return null;
  return {
    id: raw.id,
    email: raw.email,
    username: raw.user_metadata?.username || raw.email.split('@')[0],
    createdAt: raw.created_at ? Date.parse(raw.created_at) : Date.now(),
    provider: 'supabase'
  };
}

/**
 * Synchronously reads the locally cached Supabase session profile if the JWT
 * still has > `minTtlSeconds` remaining, avoiding blocking UI or extra Auth calls.
 */
export function getCachedSupabaseSessionUser(minTtlSeconds = 60): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) return null;

  const stored = readStoredSupabaseSession();
  if (!stored?.access_token || !stored.user) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!stored.expires_at || stored.expires_at - minTtlSeconds <= nowSec) {
    return null;
  }
  return mapSupabaseUser(stored.user);
}

/**
 * Drop-in online AuthAdapter for Supabase Auth REST endpoints.
 * Automatically activated once VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
 */
export const supabaseAuthAdapter: AuthAdapter = {
  providerName: 'supabase',

  async getSession(): Promise<AuthUser | null> {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    if (!supabaseUrl || !supabaseAnonKey) return null;

    const fastCached = getCachedSupabaseSessionUser();
    if (fastCached) return fastCached;

    try {
      const stored = readStoredSupabaseSession();
      if (!stored?.access_token) return null;

      let token: string | null = null;
      if (stored.refresh_token) {
        token = await refreshSupabaseSession();
        const refreshedUser = mapSupabaseUser(readStoredSupabaseSession()?.user);
        if (token && refreshedUser) {
          return refreshedUser;
        }
      } else {
        token = stored.access_token;
      }

      if (!token) return null;

      const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`
        }
      });

      if (!isCurrentSession(stored)) return null;
      if (!res.ok) {
        window.localStorage.removeItem(SUPABASE_SESSION_KEY);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('playground:auth-session-expired'));
        }
        return null;
      }
      const userObj = (await res.json()) as SupabaseTokenPayload['user'];
      return isCurrentSession(stored) ? mapSupabaseUser(userObj) : null;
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

    const res = await fetch(`${supabaseUrl}/auth/v1/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey
      },
      body: JSON.stringify({
        email: eCheck.value,
        password: input.password,
        data: { username: uCheck.value }
      })
    });

    const data = (await res.json()) as SupabaseTokenPayload & { msg?: string; error_description?: string };
    if (!res.ok) {
      throw new Error(data.error_description || data.msg || 'Sign up failed.');
    }
    if (!data.access_token) {
      throw new Error('Account created — please confirm your email, then click Sign In.');
    }
    persistSupabaseSession(data);
    const mapped = mapSupabaseUser(data.user);
    if (!mapped) {
      throw new Error('Account created — please sign in.');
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

    const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey
      },
      body: JSON.stringify({ email, password: input.password })
    });

    const data = (await res.json()) as SupabaseTokenPayload & { msg?: string; error_description?: string };
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.msg || 'Invalid email or password.');
    }

    persistSupabaseSession(data);
    const mapped = mapSupabaseUser(data.user);
    if (!mapped) throw new Error('Unable to read signed-in profile.');
    return mapped;
  },

  async signOut(scope = 'global'): Promise<boolean> {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    try {
      const raw = window.localStorage.getItem(SUPABASE_SESSION_KEY);
      window.localStorage.removeItem(SUPABASE_SESSION_KEY);
      if (raw && supabaseUrl && supabaseAnonKey) {
        const stored = JSON.parse(raw) as SupabaseTokenPayload;
        if (stored.access_token) {
          const response = await fetch(`${supabaseUrl}/auth/v1/logout?scope=${scope}`, {
            method: 'POST',
            headers: {
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${stored.access_token}`
            }
          });
          return response.ok;
        }
      }
    } catch {
      // The local session is cleared even when the server cannot be reached.
    }
    return false;
  }
};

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
