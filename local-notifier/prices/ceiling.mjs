import { normalizeSupabaseUrl } from '../ttlCache.mjs';

const PATIENCE_MS = 3000;
const ANSWERS = ['on', 'resting', 'closed'];

/**
 * Counts one look in the app's own database, where all running copies of the function count together. `limits.mjs`
 * cannot do that: it counts in memory. How many looks a day has is one number in `supabase/price-check.sql`.
 *
 * It takes nothing and knows no other file of the price check, so nothing about a look can get into the database: not
 * the company, not the website, not who asks. It signs in with the public key of the app, never as a person.
 *
 * 'on': there was room, and the look is counted. 'resting': today is full. 'closed': the price check is switched off.
 * 'failed': nobody knows, so nobody may look.
 */
export async function takeOneLook() {
  const address = normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const apikey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!address || !apikey) return 'failed';
  try {
    const response = await fetch(`${address}/rest/v1/rpc/price_check_take`, {
      method: 'POST',
      // Both must hold the very same key. Supabase takes its new kind of key in the second one only then.
      headers: { apikey, Authorization: `Bearer ${apikey}`, 'Content-Type': 'application/json' },
      body: '{}',
      // The key must not travel on to another address.
      redirect: 'error',
      signal: AbortSignal.timeout(PATIENCE_MS)
    });
    const answer = response.status === 200 ? await response.json() : null;
    return ANSWERS.includes(answer) ? answer : 'failed';
  } catch {
    return 'failed';
  }
}
