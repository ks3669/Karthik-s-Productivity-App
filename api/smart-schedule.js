import { checkRateLimit, createProtectedPostHandler } from '../local-notifier/authGuard.mjs';
import { runOnce } from '../local-notifier/pendingAi.mjs';
import { generateAiSmartSchedule } from '../local-notifier/smartSchedule.mjs';
import { BoundedTtlCache } from '../local-notifier/ttlCache.mjs';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_TITLE_CHARS = 140;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const scheduleResultCache = new BoundedTtlCache({
  maxEntries: 500,
  ttlMs: CACHE_TTL_MS
});

// Exported for tests to simulate Vercel cold starts.
export function clearSmartScheduleCacheForTest() {
  scheduleResultCache.clear();
}

function normalizeCacheTitle(title) {
  return title.toLowerCase().replace(/\s+/g, ' ').trim();
}

export default createProtectedPostHandler({
  async handle({ res, body, userId }) {
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const todayIso = typeof body?.todayIso === 'string' ? body.todayIso.trim() : '';
    const isWeekendToday = Boolean(body?.isWeekendToday);

    if (!title) {
      res.status(400).json({ error: 'title required' });
      return;
    }
    if (title.length > MAX_TITLE_CHARS) {
      res.status(413).json({ error: 'Task title is too long' });
      return;
    }
    if (todayIso && !ISO_DATE_RE.test(todayIso)) {
      res.status(400).json({ error: 'Invalid todayIso date' });
      return;
    }

    const now = Date.now();
    const cacheKey = `${userId}:${isWeekendToday ? 'we' : 'wd'}:${normalizeCacheTitle(title)}`;
    const memHit = scheduleResultCache.get(cacheKey, now);
    if (memHit) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: true, cached: true, suggestion: memHit });
      return;
    }

    if (!checkRateLimit('smart-schedule', userId, 20)) {
      res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
      return;
    }

    const payload = {
      task: title,
      ...(todayIso ? { today: todayIso } : {})
    };
    const generated = await runOnce(userId, 'smart-schedule', payload, generateAiSmartSchedule);
    if (!generated) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: false });
      return;
    }

    scheduleResultCache.set(cacheKey, generated, CACHE_TTL_MS, now);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, available: true, cached: false, suggestion: generated });
  }
});
