import crypto from 'node:crypto';

const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;
const verifiedTokenCache = new Map();
const rateLimitBuckets = new Map();

function normalizeSupabaseUrl(raw) {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/\/+(?:rest|auth|storage)\/v1\/*$/i, '')
    .replace(/\/+$/, '');
}

/**
 * Verifies the caller's Supabase JWT Bearer token (caching verified token
 * hashes for 5 minutes to avoid redundant /auth/v1/user calls).
 */
export async function verifyCallerUserId(req) {
  const supabaseUrl = normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const supabaseAnonKey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { configured: false, userId: 'local' };
  }

  const authHeader = String(req.headers?.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { configured: true, userId: null };
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return { configured: true, userId: cached.userId };
  }

  const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${token}`
    }
  });
  if (!res.ok) {
    return { configured: true, userId: null };
  }
  const userObj = await res.json();
  const userId = userObj?.id || null;
  if (userId) {
    if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
    verifiedTokenCache.set(tokenHash, { userId, expiresAt: now + TOKEN_CACHE_TTL_MS });
  }
  return { configured: true, userId };
}

/**
 * Lightweight in-memory sliding window rate limit per namespace + user.
 */
export function checkRateLimit(namespace, bucketKey, maxCalls = 15, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const fullKey = `${namespace}:${bucketKey}`;
  const existing = rateLimitBuckets.get(fullKey);
  if (!existing || existing.resetAt <= now) {
    if (rateLimitBuckets.size > 1500) rateLimitBuckets.clear();
    rateLimitBuckets.set(fullKey, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxCalls) {
    return false;
  }
  existing.count += 1;
  return true;
}
