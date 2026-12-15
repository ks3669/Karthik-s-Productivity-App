import crypto from 'node:crypto';
import { checkRateLimit, verifyCallerUserId } from '../local-notifier/authGuard.mjs';
import { generatePrettifiedNote } from '../local-notifier/prettify.mjs';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const prettifyCache = new Map();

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

    const contentHash = crypto
      .createHash('sha256')
      .update(`${todayIso}|${title}|${text.slice(0, 6000)}`)
      .digest('hex');
    const cacheKey = `${auth.userId || 'anon'}:${contentHash}`;
    const hit = prettifyCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, available: true, cached: true, result: hit.result });
      return;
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

    if (prettifyCache.size > 300) prettifyCache.clear();
    prettifyCache.set(cacheKey, {
      result: generated,
      expiresAt: Date.now() + CACHE_TTL_MS
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, available: true, cached: false, result: generated });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Internal error' });
  }
}
