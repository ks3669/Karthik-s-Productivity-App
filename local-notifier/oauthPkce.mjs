import crypto from 'node:crypto';

export const ALLOWED_OAUTH_PROVIDERS = new Set(['google', 'azure']);
export const PKCE_COOKIE_NAME = 'pg_oauth_pkce';
export const PKCE_TTL_SECONDS = 10 * 60;
export const REFRESH_COOKIE_NAME = 'pg_sb_rt';
export const REFRESH_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

// Identity-only scopes — never request Gmail, Outlook, Calendar, or offline provider tokens here.
const IDENTITY_ONLY_SCOPES = {
  google: 'openid email profile',
  azure: 'openid email profile'
};

// Google silently reuses its last active account unless asked to show the account chooser.
// Supabase forwards these extra parameters to the provider's own sign-in page.
const PROVIDER_AUTHORIZE_PARAMS = {
  google: { prompt: 'select_account' }
};

function base64Url(buffer) {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function generatePkcePair() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge, method: 'S256' };
}

export function generateOAuthState() {
  return base64Url(crypto.randomBytes(32));
}

export function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseCookieValue(req, name) {
  const raw = String(req?.headers?.cookie || '');
  if (!raw) return null;
  const prefix = `${encodeURIComponent(name)}=`;
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function isSecureRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https' || process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
}

export function buildPkceStateCookie(req, payload, clear = false) {
  const securePart = isSecureRequest(req) ? '; Secure' : '';
  if (clear) {
    return `${PKCE_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/api/auth-oauth; Max-Age=0${securePart}`;
  }
  const encoded = encodeURIComponent(JSON.stringify(payload));
  return `${PKCE_COOKIE_NAME}=${encoded}; HttpOnly; SameSite=Lax; Path=/api/auth-oauth; Max-Age=${PKCE_TTL_SECONDS}${securePart}`;
}

export function readPkceStateCookie(req, nowMs = Date.now()) {
  const raw = parseCookieValue(req, PKCE_COOKIE_NAME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.state !== 'string' ||
      typeof parsed.verifier !== 'string' ||
      typeof parsed.provider !== 'string' ||
      !ALLOWED_OAUTH_PROVIDERS.has(parsed.provider) ||
      typeof parsed.issuedAt !== 'number'
    ) {
      return null;
    }
    if (nowMs - parsed.issuedAt > PKCE_TTL_SECONDS * 1000 || parsed.issuedAt > nowMs + 60_000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function buildRefreshCookie(req, token, clear = false) {
  const securePart = isSecureRequest(req) ? '; Secure' : '';
  if (clear) {
    return `${REFRESH_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0${securePart}`;
  }
  return `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=${REFRESH_MAX_AGE_SECONDS}${securePart}`;
}

/**
 * Resolves a strict, allowlisted callback URL on the current host (or explicit env allowlist).
 * Blocks open redirects such as https://evil.com, //evil.com, javascript:, or non-matching hosts.
 */
export function resolveAllowedRedirectTo(req, requestedRedirectTo) {
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = isSecureRequest(req) ? 'https' : 'http';
  const sameOrigin = host ? `${proto}://${host}` : '';

  const configuredOrigins = String(process.env.ALLOWED_OAUTH_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);

  const allowedOrigins = new Set([...configuredOrigins, ...(sameOrigin ? [sameOrigin] : [])]);
  if (allowedOrigins.size === 0) return null;

  const fallbackOrigin = sameOrigin || configuredOrigins[0];
  const defaultCallback = `${fallbackOrigin}/auth/callback`;

  if (!requestedRedirectTo) return defaultCallback;
  if (typeof requestedRedirectTo !== 'string') return null;

  return validateCallback(requestedRedirectTo.trim(), allowedOrigins);
}

function validateCallback(trimmed, allowedOrigins) {
  if (!trimmed || trimmed.startsWith('//')) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (!allowedOrigins.has(parsed.origin.toLowerCase())) return null;
    if (parsed.pathname !== '/auth/callback') return null;
    return `${parsed.origin}/auth/callback`;
  } catch {
    return null;
  }
}

export function buildSupabaseAuthorizeUrl({ supabaseUrl, provider, codeChallenge, redirectTo }) {
  if (!ALLOWED_OAUTH_PROVIDERS.has(provider)) {
    throw new Error('Unsupported OAuth provider');
  }
  const params = new URLSearchParams({
    provider,
    redirect_to: redirectTo,
    scopes: IDENTITY_ONLY_SCOPES[provider],
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    ...PROVIDER_AUTHORIZE_PARAMS[provider]
  });
  return `${supabaseUrl}/auth/v1/authorize?${params.toString()}`;
}

/**
 * Verifies that an OAuth user payload has a verified email before issuing a session cookie.
 * Extra guard for Microsoft Entra ID / Azure optional `xms_edov` claim (email domain owner verified).
 */
export function isVerifiedOAuthUser(user, provider) {
  if (!user || typeof user !== 'object' || !user.id || !user.email) return false;
  if (!user.email_confirmed_at && !user.confirmed_at) return false;

  return provider !== 'azure' || isVerifiedAzureUser(user);
}

function isVerifiedAzureUser(user) {
  const meta = user.user_metadata || {};
  const appMeta = user.app_metadata || {};
  if (meta.email_verified === false || appMeta.email_verified === false) return false;
  if (meta.xms_edov === false || meta.xms_edov === '0' || meta.xms_edov === 0) return false;
  if (Array.isArray(user.identities)) {
    const azureId = user.identities.find((id) => id?.provider === 'azure');
    const idData = azureId?.identity_data || {};
    if (idData.email_verified === false) return false;
    if (idData.xms_edov === false || idData.xms_edov === '0' || idData.xms_edov === 0) {
      return false;
    }
  }
  return true;
}

/**
 * Strips refresh tokens AND any Google/Microsoft provider tokens before responding to browser JS.
 */
export function toSafeOAuthClientSession(payload) {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt =
    typeof payload?.expires_at === 'number'
      ? payload.expires_at
      : typeof payload?.expires_in === 'number'
        ? nowSec + payload.expires_in
        : undefined;

  return {
    access_token: typeof payload?.access_token === 'string' ? payload.access_token : '',
    expires_in: typeof payload?.expires_in === 'number' ? payload.expires_in : undefined,
    expires_at: expiresAt,
    user: payload?.user
      ? {
          id: payload.user.id,
          email: payload.user.email,
          created_at: payload.user.created_at,
          user_metadata:
            typeof payload.user.user_metadata?.username === 'string'
              ? { username: payload.user.user_metadata.username, called: payload.user.user_metadata.called }
              : undefined
        }
      : undefined
  };
}

export function getClientRateKey(req) {
  const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const realIp = String(req?.headers?.['x-real-ip'] || '').trim();
  return xff || realIp || 'unknown';
}
