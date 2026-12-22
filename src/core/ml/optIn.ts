const OPT_IN_STORAGE_KEY = 'karthik_pg_smart_categories_enabled_v1';
let enabledInMemory = false;

export function isBgeOptedIn(): boolean {
  try {
    return enabledInMemory || (typeof window !== 'undefined' && window.localStorage.getItem(OPT_IN_STORAGE_KEY) === '1');
  } catch {
    return false;
  }
}

export function setBgeOptIn(enabled: boolean): void {
  enabledInMemory = enabled;
  try {
    if (typeof window !== 'undefined') {
      if (enabled) window.localStorage.setItem(OPT_IN_STORAGE_KEY, '1');
      else window.localStorage.removeItem(OPT_IN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors (private mode).
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('playground:local-ml'));
}
