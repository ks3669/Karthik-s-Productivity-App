import { generateAiBriefing } from '../local-notifier/briefing.mjs';

/**
 * Vercel Serverless endpoint (/api/briefing) sharing the exact same Gemini/OpenAI
 * helper used locally so online users get cached AI briefings via GEMINI_API_KEY.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || !body.payload || typeof body.fingerprint !== 'string') {
      res.status(400).json({ error: 'payload and fingerprint required' });
      return;
    }

    const generated = await generateAiBriefing(body.payload);
    if (!generated) {
      res.status(200).json({ ok: true, available: false });
      return;
    }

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
