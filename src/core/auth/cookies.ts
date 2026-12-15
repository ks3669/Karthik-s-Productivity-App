const GUEST_COOKIE_NAME = 'pg_guest_id';
const GUEST_LS_BACKUP_KEY = 'karthik_playground_guest_id_v1';
export const SESSION_COOKIE_NAME = 'pg_session_token';

export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const cookies = document.cookie ? document.cookie.split('; ') : [];
  const prefix = `${encodeURIComponent(name)}=`;
  for (const part of cookies) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

export function setCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === 'undefined') return;
  const secureFlag =
    typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax${secureFlag}`;
}

export function deleteCookie(name: string): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${encodeURIComponent(name)}=; Max-Age=0; Path=/; SameSite=Lax`;
}

export function getOrCreateGuestCookieId(): string {
  const existing = getCookie(GUEST_COOKIE_NAME);
  if (existing) return existing;

  let fallbackId: string | null = null;
  try {
    fallbackId = window.localStorage.getItem(GUEST_LS_BACKUP_KEY);
  } catch {
    // Ignore storage errors.
  }

  const nextId =
    fallbackId ||
    `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  setCookie(GUEST_COOKIE_NAME, nextId, 365 * 24 * 60 * 60);
  try {
    window.localStorage.setItem(GUEST_LS_BACKUP_KEY, nextId);
  } catch {
    // Ignore quota errors.
  }
  return nextId;
}
