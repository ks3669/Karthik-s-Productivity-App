import { runOnce } from '../local-notifier/pendingAi.mjs';
import { checkRateLimit, createProtectedPostHandler } from '../local-notifier/authGuard.mjs';
import { generateAiBriefing } from '../local-notifier/briefing.mjs';
import { readUserKvCache, scheduleUserKvCacheWrite } from '../local-notifier/supabaseCache.mjs';
import { BoundedTtlCache } from '../local-notifier/ttlCache.mjs';

const BRIEFING_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const BRIEFING_DB_CACHE_KEY = 'ai_briefing_cache_v1';
const MAX_BRIEFING_PAYLOAD_CHARS = 24_000;
const MAX_FINGERPRINT_CHARS = 256;

const briefingResultCache = new BoundedTtlCache({
  maxEntries: 500,
  ttlMs: BRIEFING_CACHE_TTL_MS
});

// Exported for tests to simulate Vercel cold starts.
export function clearBriefingMemoryCacheForTest() {
  briefingResultCache.clear();
}

export default createProtectedPostHandler({
  async handle({ req, res, body, userId }) {
    if (!checkRateLimit('briefing', userId, 15)) {
      res.status(429).json({ error: 'Rate limit exceeded. Please try again shortly.' });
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

    const now = Date.now();
    const cacheKey = `${userId}:${body.fingerprint}`;
    const memHit = !body.force ? briefingResultCache.get(cacheKey, now) : undefined;
    if (memHit) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        ok: true,
        available: true,
        cached: true,
        briefing: memHit
      });
      return;
    }

    if (!body.force && userId !== 'anon') {
      const dbEntry = await readUserKvCache(req, userId, BRIEFING_DB_CACHE_KEY);
      if (
        dbEntry &&
        dbEntry.cacheKey === cacheKey &&
        Number(dbEntry.expiresAt) > now &&
        dbEntry.briefing
      ) {
        briefingResultCache.set(
          cacheKey,
          dbEntry.briefing,
          Number(dbEntry.expiresAt) - now,
          now
        );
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

    const generated = await runOnce(userId, 'briefing', body.payload, generateAiBriefing);
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

    briefingResultCache.set(cacheKey, generated);
    if (userId !== 'anon') {
      scheduleUserKvCacheWrite(req, userId, BRIEFING_DB_CACHE_KEY, {
        cacheKey,
        briefing: generated,
        expiresAt: Date.now() + BRIEFING_CACHE_TTL_MS
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      available: true,
      cached: false,
      briefing: generated
    });
  }
});
