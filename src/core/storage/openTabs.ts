/** The name of this tab, for what it leaves in the browser's storage. It has another one after each reload. */
export const tab = crypto.randomUUID();
const tabLock = 'playground-tab:';

// The browser releases this lock when the tab closes or crashes. That is how another
// tab knows that the unsent work left behind has no owner.
if (typeof navigator !== 'undefined' && navigator.locks) {
  void navigator.locks.request(tabLock + tab, () => new Promise<void>(() => {})).catch(() => {});
}

/** The names of all tabs that are open. Nobody is, in a browser that cannot say so. */
export async function openTabs(): Promise<Set<string>> {
  try {
    const { held = [] } = await navigator.locks.query();
    return new Set(held.map(({ name = '' }) => name.slice(tabLock.length)));
  } catch {
    return new Set();
  }
}
