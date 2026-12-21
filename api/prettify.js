import { runOnce } from '../local-notifier/pendingAi.mjs';
import crypto from 'node:crypto';
import { checkRateLimit, createProtectedPostHandler } from '../local-notifier/authGuard.mjs';
import { generatePrettifiedNote } from '../local-notifier/prettify.mjs';
import { readUserKvCache, scheduleUserKvCacheWrite } from '../local-notifier/supabaseCache.mjs';
import { BoundedTtlCache } from '../local-notifier/ttlCache.mjs';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const PRETTIFY_DB_CACHE_KEY = 'ai_prettify_cache_v1';
const MAX_DB_PRETTIFY_ENTRIES = 8;
const MAX_PRETTIFY_TEXT_CHARS = 6000;
const MAX_PRETTIFY_TITLE_CHARS = 300;

const prettifyCache = new BoundedTtlCache({
  maxEntries: 300,
  ttlMs: CACHE_TTL_MS
});

// Exported for tests to simulate Vercel cold starts.
export function clearPrettifyMemoryCacheForTest() {
  prettifyCache.clear();
}

function pruneDbEntries(rawEntries, now) {
  if (!rawEntries || typeof rawEntries !== 'object') return {};
  const kept = Object.entries(rawEntries)
    .filter(([, item]) => item && Number(item.expiresAt) > now && item.result)
    .sort((a, b) => (Number(b[1].savedAt) || 0) - (Number(a[1].savedAt) || 0))
    .slice(0, MAX_DB_PRETTIFY_ENTRIES);
  return Object.fromEntries(kept);
}

export default createProtectedPostHandler({
  async handle({ req, res, body, userId }) {
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const title =
      typeof body?.title === 'string' ? body.title.trim().slice(0, MAX_PRETTIFY_TITLE_CHARS) : '';
    const todayIso = typeof body?.todayIso === 'string' ? body.todayIso.trim().slice(0, 32) : '';

    if (!text) {
      res.status(400).json({ error: 'text required' });
      return;
    }
    if (text.length > MAX_PRETTIFY_TEXT_CHARS) {
      res.status(413).json({ error: 'Select up to 6,000 characters to format at a time.' });
      return;
    }

    const now = Date.now();
    const contentHash = crypto
      .createHash('sha256')
      .update(JSON.stringify([process.env.GEMINI_MODEL, todayIso, title, text]))
      .digest('hex');
    const cacheKey = `${userId}:${contentHash}`;

    const memHit = prettifyCache.get(cacheKey, now);
    if (memHit) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: true, cached: true, result: memHit });
      return;
    }

    let existingDbEntries = {};
    if (userId !== 'anon') {
      const dbBlob = await readUserKvCache(req, userId, PRETTIFY_DB_CACHE_KEY);
      existingDbEntries = pruneDbEntries(dbBlob?.entries, now);
      const dbHit = existingDbEntries[contentHash];
      if (dbHit && dbHit.expiresAt > now && dbHit.result) {
        prettifyCache.set(cacheKey, dbHit.result, Number(dbHit.expiresAt) - now, now);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({ ok: true, available: true, cached: true, result: dbHit.result });
        return;
      }
    }

    if (!checkRateLimit('prettify', userId, 10)) {
      res.status(429).json({ error: 'Rate limit exceeded. Try Normal Import or wait a bit.' });
      return;
    }

    const generated = await runOnce(userId, 'prettify', { todayIso, title, text }, generatePrettifiedNote);
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

    const expiresAt = Date.now() + CACHE_TTL_MS;
    prettifyCache.set(cacheKey, generated);

    if (userId !== 'anon') {
      const nextEntries = pruneDbEntries(
        {
          ...existingDbEntries,
          [contentHash]: { result: generated, expiresAt, savedAt: Date.now() }
        },
        Date.now()
      );
      scheduleUserKvCacheWrite(req, userId, PRETTIFY_DB_CACHE_KEY, { entries: nextEntries });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, available: true, cached: false, result: generated });
  }
});
