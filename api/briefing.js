import crypto from 'node:crypto';
import { generateAiBriefing } from '../local-notifier/briefing.mjs';

const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;
const BRIEFING_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_CALLS = 15;

const verifiedTokenCache = new Map();
const briefingResultCache = new Map();
const rateLimitMap = new Map();

function normalizeSupabaseUrl(raw) {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/\/+(?:rest|auth|storage)\/v1\/*$/i, '')
    .replace(/\/+$/, '');
}

async function verifyCallerUserId(req) {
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

function checkRateLimit(bucketKey) {
  const now = Date.now();
  const existing = rateLimitMap.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    if (rateLimitMap.size > 1000) rateLimitMap.clear();
    rateLimitMap.set(bucketKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_MAX_CALLS) {
    return false;
  }
  existing.count += 1;
  return true;
}

/**
 * Vercel Serverless endpoint (/api/briefing) sharing the exact same Gemini/OpenAI
 * helper used locally so online signed-in users get rate-limited cached AI briefings.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const auth = await verifyCallerUserId(req);
    if (auth.configured && !auth.userId) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (!checkRateLimit(auth.userId || 'anon')) {
      res.status(429).json({ error: 'Rate limit exceeded. Please try again shortly.' });
      return;
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || !body.payload || typeof body.fingerprint !== 'string') {
      res.status(400).json({ error: 'payload and fingerprint required' });
      return;
    }

    const cacheKey = `${auth.userId || 'anon'}:${body.fingerprint}`;
    const cachedEntry = !body.force ? briefingResultCache.get(cacheKey) : undefined;
    if (cachedEntry && cachedEntry.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: true,
        available: true,
        cached: true,
        briefing: cachedEntry.briefing
      });
      return;
    }

    const generated = await generateAiBriefing(body.payload);
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

    if (briefingResultCache.size > 500) briefingResultCache.clear();
    briefingResultCache.set(cacheKey, {
      briefing: generated,
      expiresAt: Date.now() + BRIEFING_CACHE_TTL_MS
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      available: true,
      cached: false,
      briefing: generated
    });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Internal error' });
  }
}
