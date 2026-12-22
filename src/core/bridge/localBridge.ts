import { getCachedKeyring, isVaultLockedForUser } from '../crypto/e2eeSession';
import { getActiveUserScopeId } from '../storage/scope';

/**
 * Returns true only when running against the local Mac companion server
 * (`localhost` / `127.0.0.1`), preventing unnecessary 404 requests to Vercel.
 */
export function isLocalCompanionAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/**
 * Calls a local-only `/api/*` endpoint when running locally and resolves to
 * `null` immediately on remote deployments without making a network request.
 */
export async function localBridgeFetch(
  path: string,
  init?: RequestInit
): Promise<Response | null> {
  if (!isLocalCompanionAvailable()) return null;
  const uid = getActiveUserScopeId();
  if (uid && (getCachedKeyring(uid) || isVaultLockedForUser(uid)) && /^\/api\/(notes|reminders)\b/.test(path)) return null;
  try {
    return await fetch(path, init);
  } catch {
    return null;
  }
}
