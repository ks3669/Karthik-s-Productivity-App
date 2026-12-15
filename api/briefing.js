import { checkRateLimit, verifyCallerUserId } from '../local-notifier/authGuard.mjs';
import { generateAiBriefing } from '../local-notifier/briefing.mjs';

const BRIEFING_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const briefingResultCache = new Map();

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
