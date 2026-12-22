import crypto from 'node:crypto';
import { checkRateLimit, createProtectedPostHandler } from '../local-notifier/authGuard.mjs';
import { generateAiDiagram } from '../local-notifier/diagram.mjs';
import { runOnce } from '../local-notifier/pendingAi.mjs';
import { BoundedTtlCache } from '../local-notifier/ttlCache.mjs';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_TEXT_CHARS = 6000;
const MAX_TITLE_CHARS = 200;

const diagramResultCache = new BoundedTtlCache({
  maxEntries: 200,
  ttlMs: CACHE_TTL_MS
});

// Exported for tests to simulate Vercel cold starts.
export function clearDiagramCacheForTest() {
  diagramResultCache.clear();
}

export default createProtectedPostHandler({
  async handle({ res, body, userId }) {
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const title =
      typeof body?.title === 'string' ? body.title.trim().slice(0, MAX_TITLE_CHARS) : '';

    if (!text) {
      res.status(400).json({ error: 'text required' });
      return;
    }
    if (text.length > MAX_TEXT_CHARS) {
      res.status(413).json({ error: 'Note text is too long (max 6,000 characters).' });
      return;
    }

    const now = Date.now();
    const contentHash = crypto
      .createHash('sha256')
      .update(JSON.stringify([process.env.GEMINI_MODEL, title, text]))
      .digest('hex');
    const cacheKey = `${userId}:${contentHash}`;

    const memHit = diagramResultCache.get(cacheKey, now);
    if (memHit) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: true, cached: true, result: memHit });
      return;
    }

    if (!checkRateLimit('diagram', userId, 8)) {
      res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
      return;
    }

    const generated = await runOnce(userId, 'diagram', { title, text }, generateAiDiagram);
    if (!generated) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: false });
      return;
    }

    diagramResultCache.set(cacheKey, generated, CACHE_TTL_MS, now);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, available: true, cached: false, result: generated });
  }
});
