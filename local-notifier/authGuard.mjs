import crypto from 'node:crypto';
import {
  BoundedTtlCache,
  SlidingWindowLimiter,
  normalizeSupabaseUrl
} from './ttlCache.mjs';

const verifiedTokenCache = new BoundedTtlCache({
  maxEntries: 500,
  ttlMs: 5 * 60 * 1000
});
const rateLimiter = new SlidingWindowLimiter({ maxBuckets: 1500 });

export function normalizeEmailInput(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned) ? cleaned : '';
}

/** What somebody wants to be called: any letters, on one line. The same as `cleanCalledName` in the app. */
export function normalizeCalledName(raw) {
  if (typeof raw !== 'string') return '';
  const oneLine = raw.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return [...oneLine].slice(0, 40).join('').trim();
}

/**
 * Checks browser fetch metadata and explicit Origin vs Host header to reject
 * cross-site CSRF POSTs on cookie- or session-bearing endpoints.
 */
export function isSameOriginRequest(req) {
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    return false;
  }

  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = String(req?.headers?.origin || '').trim();
  if (origin && host) {
    try {
      if (new URL(origin).host.toLowerCase() !== host) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Verifies the caller's Supabase JWT Bearer token (caching verified token
 * hashes in an LRU TTL cache to avoid redundant /auth/v1/user calls).
 */
export async function verifyCallerUserId(req) {
  const supabaseUrl = normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const supabaseAnonKey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    const local = !process.env.VERCEL &&
      ['development', 'test'].includes(process.env.NODE_ENV);
    return { configured: false, userId: local ? 'local' : null };
  }

  const authHeader = String(req.headers?.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { configured: true, userId: null };
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cachedUserId = verifiedTokenCache.get(tokenHash);
  if (cachedUserId) {
    return { configured: true, userId: cachedUserId };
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
    verifiedTokenCache.set(tokenHash, userId);
  }
  return { configured: true, userId };
}

/**
 * Lightweight LRU-bounded sliding window rate limit per namespace + user.
 */
export function checkRateLimit(namespace, bucketKey, maxCalls = 15, windowMs = 15 * 60 * 1000) {
  return rateLimiter.allow(namespace, bucketKey, maxCalls, windowMs);
}

/**
 * Wraps Vercel Serverless POST endpoints with consistent method validation,
 * Supabase JWT auth verification, JSON body parsing, security headers, and
 * non-leaking 500 error responses.
 * @param {{
 *   rateLimitNamespace?: string,
 *   maxCalls?: number,
 *   enforceRateLimitEarly?: boolean,
 *   rateLimitMessage?: string,
 *   handle: (ctx: { req: any, res: any, body: any, userId: string }) => Promise<void>
 * }} options
 */
export function createProtectedPostHandler({
  rateLimitNamespace,
  maxCalls = 15,
  enforceRateLimitEarly = false,
  rateLimitMessage = 'Rate limit exceeded. Please try again shortly.',
  handle
}) {
  return async function handler(req, res) {
    // Browser-provided metadata + Origin match block cross-site CSRF requests early.
    if (!isSameOriginRequest(req)) {
      res.status(403).json({ error: 'Cross-site request denied' });
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      const auth = await verifyCallerUserId(req);
      if (!auth.configured && !auth.userId) {
        res.status(503).json({ error: 'Authentication unavailable' });
        return;
      }
      if (!auth.userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      if (
        enforceRateLimitEarly &&
        rateLimitNamespace &&
        !checkRateLimit(rateLimitNamespace, auth.userId || 'anon', maxCalls)
      ) {
        res.status(429).json({ error: rateLimitMessage });
        return;
      }

      let body;
      try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      } catch {
        res.status(400).json({ error: 'Invalid JSON body' });
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      await handle({ req, res, body, userId: auth.userId || 'anon' });
    } catch {
      res.status(500).json({ error: 'Internal server error' });
    }
  };
}
