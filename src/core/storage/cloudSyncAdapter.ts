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
 * JSON for the database, which only takes whole characters. Half of an emoji that was cut in two
 * becomes "�", and so does a zero character.
 */
export function jsonForDatabase(value: unknown): string {
  const json = JSON.stringify(value);
  // There they are written as \ud83c and \u0000. Looking for them first is much quicker for a long list.
  if (!/\\u(0000|d[89a-f])/.test(json)) return json;
  // A backslash that somebody typed is doubled, so what follows it stays.
  return json.replace(/\\(?:u(0000|d[89a-f]..)|.)/g, (sign, notWhole) => notWhole ? '�' : sign);
}
