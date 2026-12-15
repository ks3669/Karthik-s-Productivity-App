import crypto from 'node:crypto';
import { checkRateLimit, verifyCallerUserId } from '../local-notifier/authGuard.mjs';
import { generatePrettifiedNote } from '../local-notifier/prettify.mjs';
import { readUserKvCache, writeUserKvCache } from '../local-notifier/supabaseCache.mjs';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const PRETTIFY_DB_CACHE_KEY = 'ai_prettify_cache_v1';
const MAX_DB_PRETTIFY_ENTRIES = 8;
const prettifyCache = new Map();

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

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const todayIso = typeof body?.todayIso === 'string' ? body.todayIso.trim() : '';

    if (!text) {
      res.status(400).json({ error: 'text required' });
      return;
    }

    const now = Date.now();
    const contentHash = crypto
      .createHash('sha256')
      .update(`${todayIso}|${title}|${text.slice(0, 6000)}`)
      .digest('hex');
    const cacheKey = `${auth.userId || 'anon'}:${contentHash}`;
    const hit = prettifyCache.get(cacheKey);
    if (hit && hit.expiresAt > now) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: true, cached: true, result: hit.result });
      return;
    }

    let existingDbEntries = {};
    if (auth.userId) {
      const dbBlob = await readUserKvCache(req, auth.userId, PRETTIFY_DB_CACHE_KEY);
      existingDbEntries = pruneDbEntries(dbBlob?.entries, now);
      const dbHit = existingDbEntries[contentHash];
      if (dbHit && dbHit.expiresAt > now && dbHit.result) {
        if (prettifyCache.size > 300) prettifyCache.clear();
        prettifyCache.set(cacheKey, {
          result: dbHit.result,
          expiresAt: Number(dbHit.expiresAt)
        });
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({ ok: true, available: true, cached: true, result: dbHit.result });
        return;
      }
    }

    if (!checkRateLimit('prettify', auth.userId || 'anon', 10)) {
      res.status(429).json({ error: 'Rate limit exceeded. Try Normal Import or wait a bit.' });
      return;
    }

    const generated = await generatePrettifiedNote({
      todayIso,
      title,
      text: text.slice(0, 6000)
    });
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

    const expiresAt = Date.now() + CACHE_TTL_MS;
    if (prettifyCache.size > 300) prettifyCache.clear();
    prettifyCache.set(cacheKey, {
      result: generated,
      expiresAt
    });

    if (auth.userId) {
      const nextEntries = pruneDbEntries(
        {
          ...existingDbEntries,
          [contentHash]: { result: generated, expiresAt, savedAt: Date.now() }
        },
        Date.now()
      );
      await writeUserKvCache(req, auth.userId, PRETTIFY_DB_CACHE_KEY, { entries: nextEntries });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, available: true, cached: false, result: generated });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Internal error' });
  }
}
