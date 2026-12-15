import { checkRateLimit, verifyCallerUserId } from '../local-notifier/authGuard.mjs';
import { generateAiBriefing } from '../local-notifier/briefing.mjs';
import { readUserKvCache, writeUserKvCache } from '../local-notifier/supabaseCache.mjs';

const BRIEFING_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const BRIEFING_DB_CACHE_KEY = 'ai_briefing_cache_v1';
const MAX_BRIEFING_PAYLOAD_CHARS = 24_000;
const MAX_FINGERPRINT_CHARS = 256;
const briefingResultCache = new Map();

// Exported for tests to simulate Vercel cold starts.
export function clearBriefingMemoryCacheForTest() {
  briefingResultCache.clear();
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

    if (!checkRateLimit('briefing', auth.userId || 'anon', 15)) {
      res.status(429).json({ error: 'Rate limit exceeded. Please try again shortly.' });
      return;
    }

    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      res.status(400).json({ error: 'Invalid JSON body' });
      return;
    }
    if (
      !body ||
      !body.payload ||
      typeof body.payload !== 'object' ||
      typeof body.fingerprint !== 'string' ||
      body.fingerprint.length > MAX_FINGERPRINT_CHARS
    ) {
      res.status(400).json({ error: 'payload and valid fingerprint required' });
      return;
    }
    if (JSON.stringify(body.payload).length > MAX_BRIEFING_PAYLOAD_CHARS) {
      res.status(413).json({ error: 'Payload too large' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');

    const now = Date.now();
    const cacheKey = `${auth.userId || 'anon'}:${body.fingerprint}`;
    const cachedEntry = !body.force ? briefingResultCache.get(cacheKey) : undefined;
    if (cachedEntry && cachedEntry.expiresAt > now) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: true,
        available: true,
        cached: true,
        briefing: cachedEntry.briefing
      });
      return;
    }

    if (!body.force && auth.userId) {
      const dbEntry = await readUserKvCache(req, auth.userId, BRIEFING_DB_CACHE_KEY);
      if (
        dbEntry &&
        dbEntry.cacheKey === cacheKey &&
        Number(dbEntry.expiresAt) > now &&
        dbEntry.briefing
      ) {
        if (briefingResultCache.size > 500) briefingResultCache.clear();
        briefingResultCache.set(cacheKey, {
          briefing: dbEntry.briefing,
          expiresAt: Number(dbEntry.expiresAt)
        });
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({
          ok: true,
          available: true,
          cached: true,
          briefing: dbEntry.briefing
        });
        return;
      }
    }

    const generated = await generateAiBriefing(body.payload);
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

    const expiresAt = Date.now() + BRIEFING_CACHE_TTL_MS;
    if (briefingResultCache.size > 500) briefingResultCache.clear();
    briefingResultCache.set(cacheKey, {
      briefing: generated,
      expiresAt
    });

    if (auth.userId) {
      await writeUserKvCache(req, auth.userId, BRIEFING_DB_CACHE_KEY, {
        cacheKey,
        briefing: generated,
        expiresAt
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      available: true,
      cached: false,
      briefing: generated
    });
  } catch {
    res.status(500).json({ error: 'Internal server error' });
  }
}
