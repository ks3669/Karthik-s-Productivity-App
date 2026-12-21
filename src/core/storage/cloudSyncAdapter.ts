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
