import type { AppView } from '../core/theme/ThemeContext';

const prefetched = new Set<AppView>();
const PAGES: Partial<Record<AppView, () => Promise<unknown>>> = {
  pomodoro: () => import('../features/pomodoro'),
  reminder: () => import('../features/reminders'),
  // The list first. The editor is large and never holds it up.
  notes: () => import('../features/notes').then((page) => page.loadEditor()),
  settings: () => import('../features/settings/AccountSettingsPage')
};

/** Loads a page before it is asked for: when the mouse comes near, or a finger touches its button. */
export async function prefetchService(view: AppView): Promise<void> {
  if (prefetched.has(view)) return;
  prefetched.add(view);

  // Nobody has asked for the page yet, so nothing is wrong when it does not arrive. The next chance counts again.
  await PAGES[view]?.().catch(() => prefetched.delete(view));
}

/**
 * Loads the page that somebody came for at once, and pages that they may open next only after it. On weak wifi it
 * would else have to share the connection with them.
 */
export function prefetchFrom(first: AppView): () => void {
  let isOver = false;
  let stop = () => {};
  void prefetchService(first).then(() => {
    if (!isOver) stop = prefetchAllIdle();
  });
  return () => {
    isOver = true;
    stop();
  };
}

function prefetchAllIdle(): () => void {
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      : undefined;
  if (conn?.saveData) {
    return () => {};
  }

  // Only warm lightweight service chunks on idle; keep heavy Notes/TipTap strictly hover/tap-loaded.
  const run = () => {
    void prefetchService('pomodoro');
    void prefetchService('reminder');
  };

  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    const id = (
      window as Window & {
        requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback: (id: number) => void;
      }
    ).requestIdleCallback(run, { timeout: 1500 });
    return () =>
      (
        window as Window & {
          cancelIdleCallback: (id: number) => void;
        }
      ).cancelIdleCallback(id);
  }

  const timerId = globalThis.setTimeout(run, 600);
  return () => globalThis.clearTimeout(timerId);
}
