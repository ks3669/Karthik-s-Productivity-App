import { waitUntil } from '@vercel/functions';
import { normalizeSupabaseUrl } from './ttlCache.mjs';

function getSupabaseRequestContext(req, userId) {
  const supabaseUrl = normalizeSupabaseUrl(process.env.VITE_SUPABASE_URL);
  const supabaseAnonKey = String(process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const authHeader = String(req?.headers?.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!supabaseUrl || !supabaseAnonKey || !token || !userId || userId === 'local') {
    return null;
  }
  return { supabaseUrl, supabaseAnonKey, token };
}

/**
 * Reads a server-cached JSON blob stored under the user's own `playground_kv`
 * row (enforced by existing Supabase RLS using the caller's Bearer JWT).
 * Fails soft (`null`) so offline/local workflows are never blocked.
 */
export async function readUserKvCache(req, userId, kvKey) {
  const ctx = getSupabaseRequestContext(req, userId);
  if (!ctx || !kvKey) return null;

  try {
    const url =
      `${ctx.supabaseUrl}/rest/v1/playground_kv` +
      `?user_id=eq.${encodeURIComponent(userId)}&key=eq.${encodeURIComponent(kvKey)}&select=value`;
    const res = await fetch(url, {
      headers: {
        apikey: ctx.supabaseAnonKey,
        Authorization: `Bearer ${ctx.token}`
      },
      signal: AbortSignal.timeout(2500)
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0]?.value !== undefined ? rows[0].value : null;
  } catch {
    return null;
  }
}

/**
 * Upserts a tiny JSON cache blob into the user's `playground_kv` row so
 * different devices and cold-started serverless instances share AI results.
 * Fails soft (`false`) without throwing.
 */
async function writeUserKvCache(req, userId, kvKey, value) {
  const ctx = getSupabaseRequestContext(req, userId);
  if (!ctx || !kvKey) return false;

  try {
    const res = await fetch(`${ctx.supabaseUrl}/rest/v1/playground_kv?on_conflict=user_id,key`, {
      method: 'POST',
      headers: {
        apikey: ctx.supabaseAnonKey,
        Authorization: `Bearer ${ctx.token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify([
        {
          user_id: userId,
          key: kvKey,
          value
        }
      ]),
      signal: AbortSignal.timeout(3000)
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Only the disposable AI result cache can finish after the response.
// Register the existing write once, with its original timeout and no retries.
export function scheduleUserKvCacheWrite(req, userId, kvKey, value) {
  if (userId === 'local') return;
  waitUntil(writeUserKvCache(req, userId, kvKey, value));
}
