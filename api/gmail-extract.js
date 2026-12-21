import { runOnce } from '../local-notifier/pendingAi.mjs';
import crypto from 'node:crypto';
import { checkRateLimit, createProtectedPostHandler } from '../local-notifier/authGuard.mjs';
import { generateGmailActionReminders } from '../local-notifier/gmailExtractor.mjs';
import { readUserKvCache, scheduleUserKvCacheWrite } from '../local-notifier/supabaseCache.mjs';
import { BoundedTtlCache } from '../local-notifier/ttlCache.mjs';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const GMAIL_DB_CACHE_KEY = 'ai_gmail_cache_v1';
const MAX_EMAIL_BATCH = 20;
const MAX_PAYLOAD_CHARS = 12_000;

const gmailResultCache = new BoundedTtlCache({
  maxEntries: 250,
  ttlMs: CACHE_TTL_MS
});

export function clearGmailMemoryCacheForTest() {
  gmailResultCache.clear();
}

function sanitizeCompactEmails(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .slice(0, MAX_EMAIL_BATCH)
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({
      subject: typeof e.subject === 'string' ? e.subject.trim().slice(0, 140) : '',
      from: typeof e.from === 'string' ? e.from.trim().slice(0, 80) : '',
      sentIso: typeof e.sentIso === 'string' ? e.sentIso.trim().slice(0, 16) : '',
      snippet: typeof e.snippet === 'string' ? e.snippet.trim().slice(0, 340) : ''
    }))
    .filter((e) => Boolean(e.subject || e.snippet));
}

export default createProtectedPostHandler({
  async handle({ req, res, body, userId }) {
    const todayIso = typeof body?.todayIso === 'string' ? body.todayIso.trim().slice(0, 16) : '';
    const emails = sanitizeCompactEmails(body?.emails);

    if (emails.length === 0) {
      res.status(400).json({ error: 'Filtered emails array required' });
      return;
    }

    const serialized = JSON.stringify({ todayIso, emails });
    if (serialized.length > MAX_PAYLOAD_CHARS) {
      res.status(413).json({ error: 'Filtered email batch exceeds maximum allowed size' });
      return;
    }

    const contentHash = crypto.createHash('sha256').update(serialized).digest('hex');
    const cacheKey = `${userId}:${contentHash}`;
    const now = Date.now();

    const memHit = gmailResultCache.get(cacheKey, now);
    if (memHit) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: true, cached: true, result: memHit });
      return;
    }

    if (userId !== 'anon') {
      const dbHit = await readUserKvCache(req, userId, GMAIL_DB_CACHE_KEY);
      if (dbHit && dbHit.cacheKey === cacheKey && Number(dbHit.expiresAt) > now && dbHit.result) {
        gmailResultCache.set(cacheKey, dbHit.result, Number(dbHit.expiresAt) - now, now);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({ ok: true, available: true, cached: true, result: dbHit.result });
        return;
      }
    }

    if (!checkRateLimit('gmail-extract', userId, 10)) {
      res.status(429).json({ error: 'Rate limit exceeded. Try again in a few minutes.' });
      return;
    }

    const generated = await runOnce(userId, 'gmail-extract', { todayIso, emails }, generateGmailActionReminders);
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

    gmailResultCache.set(cacheKey, generated);
    if (userId !== 'anon') {
      scheduleUserKvCacheWrite(req, userId, GMAIL_DB_CACHE_KEY, {
        cacheKey,
        result: generated,
        expiresAt: Date.now() + CACHE_TTL_MS
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, available: true, cached: false, result: generated });
  }
});
