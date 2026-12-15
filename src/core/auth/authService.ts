import { isCloudSyncConfigured } from '../storage/cloudSyncAdapter';
import type { AuthAdapter } from './AuthAdapter';
import { localServerAuthAdapter } from './localServerAuthAdapter';
import { supabaseAuthAdapter } from './supabaseAuthAdapter';

/**
 * Selects Supabase Auth automatically once online credentials exist; otherwise
 * uses the shared local Node server vault (sharing accounts across Chrome, Safari,
 * and Antigravity's browser) with transparent IndexedDB fallback.
 */
export function getActiveAuthAdapter(): AuthAdapter {
  return isCloudSyncConfigured() ? supabaseAuthAdapter : localServerAuthAdapter;
}
