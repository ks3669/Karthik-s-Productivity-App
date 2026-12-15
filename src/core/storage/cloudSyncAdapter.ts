import type { StorageAdapter } from './StorageAdapter';
import { localStore } from './localStore';

export interface CloudSyncConfig {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  vapidPublicKey?: string;
}

/**
 * Normalizes a Supabase project URL by trimming whitespace and stripping any
 * accidentally pasted `/rest/v1`, `/auth/v1`, or trailing slashes.
 */
export function normalizeSupabaseUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  return trimmed
    .replace(/\/+(?:rest|auth|storage)\/v1\/*$/i, '')
    .replace(/\/+$/, '') || undefined;
}

export function getCloudSyncConfig(): CloudSyncConfig {
  return {
    supabaseUrl: normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL),
    supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() || undefined,
    vapidPublicKey: import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim() || undefined
  };
}

export function isCloudSyncConfigured(): boolean {
  const cfg = getCloudSyncConfig();
  return Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);
}

/**
 * Local-first StorageAdapter ready to mirror writes to a remote Supabase/REST
 * table once VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
 */
export function createCloudAwareStore(userId?: string): StorageAdapter {
  const cfg = getCloudSyncConfig();

  return {
    async get<T>(key: string, fallback: T): Promise<T> {
      const localVal = await localStore.get(key, fallback);
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !userId) {
        return localVal;
      }
      try {
        const res = await fetch(
          `${cfg.supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}&key=eq.${encodeURIComponent(key)}&select=value`,
          {
            headers: {
              apikey: cfg.supabaseAnonKey,
              Authorization: `Bearer ${cfg.supabaseAnonKey}`
            }
          }
        );
        if (res.ok) {
          const rows = (await res.json()) as Array<{ value?: T }>;
          if (rows[0]?.value !== undefined) {
            await localStore.set(key, rows[0].value);
            return rows[0].value;
          }
        }
      } catch {
        // Offline-first fallback to localStore.
      }
      return localVal;
    },

    async set<T>(key: string, value: T): Promise<void> {
      await localStore.set(key, value);
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !userId) return;
      try {
        await fetch(`${cfg.supabaseUrl}/rest/v1/playground_kv`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
            apikey: cfg.supabaseAnonKey,
            Authorization: `Bearer ${cfg.supabaseAnonKey}`
          },
          body: JSON.stringify({
            user_id: userId,
            key,
            value,
            updated_at: new Date().toISOString()
          })
        });
      } catch {
        // Keep local copy safely queued offline.
      }
    },

    async remove(key: string): Promise<void> {
      await localStore.remove(key);
    }
  };
}

/**
 * Helper for subscribing the user's device to VAPID Web Push when deployed online.
 */
export async function subscribeToWebPush(): Promise<PushSubscription | null> {
  const { vapidPublicKey } = getCloudSyncConfig();
  if (!vapidPublicKey || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  if (existing) return existing;

  const padding = '='.repeat((4 - (vapidPublicKey.length % 4)) % 4);
  const base64 = (vapidPublicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const keyArray = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    keyArray[i] = raw.charCodeAt(i);
  }
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyArray
  });
}
