import { isSameOriginRequest } from '../local-notifier/authGuard.mjs';
import { isAwake, MODEL, readTexts } from '../local-notifier/search/reader.mjs';
import { normalizeSupabaseUrl } from '../local-notifier/ttlCache.mjs';

const MAX_TEXTS = 32;
const MAX_LETTERS = 500;

// Signs, emoji and other scripts take the model about four times as long as Latin letters.
const effort = (text) => Math.min(1000, text.length + 3 * (text.match(/[^ a-z0-9]/gi)?.length ?? 0));

/** The texts of a request, or null if anything about them is not as the app sends it. */
function textsIn(body) {
  let texts;
  try {
    texts = (typeof body === 'string' ? JSON.parse(body) : body)?.texts;
  } catch {
    return null;
  }
  const isFine = Array.isArray(texts) && texts.length <= MAX_TEXTS &&
    texts.every((text) => typeof text === 'string' && text.trim() && text.length <= MAX_LETTERS);
  return isFine ? texts : null;
}

/**
 * Turns texts into codes for smart search. It runs on our own server, saves nothing, logs
 * nothing and passes nothing on. An empty list only wakes the model up.
 * The database checks the person, their yes, and the daily limit before anything is read.
 */
export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const refuse = (status, error) => { res.status(status).json({ error }); };

  if (req.method !== 'POST') return refuse(405, 'Method not allowed');
  if (!isSameOriginRequest(req)) return refuse(403, 'Cross-site request denied');
  const supabaseUrl = normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const apikey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !apikey) return refuse(503, 'Smart search unavailable');
  const authorization = String(req.headers?.authorization || '');
  if (!/^Bearer \S+$/.test(authorization)) return refuse(401, 'Authentication required');

  const texts = textsIn(req.body);
  if (!texts) return refuse(400, 'Invalid texts');

  try {
    const answer = await fetch(`${supabaseUrl}/rest/v1/rpc/smart_search_spend`, {
      method: 'POST',
      headers: { apikey, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts: texts.length, letters: texts.reduce((sum, text) => sum + effort(text), 0), woke: !isAwake()
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (answer.status === 401 || answer.status === 403) return refuse(401, 'Authentication required');
    if (!answer.ok) return refuse(503, 'Smart search unavailable');
    const state = await answer.json();
    if (typeof state !== 'string') return refuse(503, 'Smart search unavailable');
    if (state !== 'on') {
      res.status(200).json({ state });
      return;
    }
    const codes = await readTexts(texts);
    res.status(200).json({ state, model: MODEL, codes: codes.toString('base64') });
  } catch {
    refuse(500, 'Internal server error');
  }
}
