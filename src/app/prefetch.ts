import type { AppView } from '../core/theme/ThemeContext';

const prefetched = new Set<AppView>();
const PAGES: Partial<Record<AppView, () => Promise<unknown>>> = {
  pomodoro: () => import('../features/pomodoro'),
  reminder: () => import('../features/reminders'),
  notes: () => import('../features/notes'),
  settings: () => import('../features/settings/AccountSettingsPage')
};

/** Loads a page before it is asked for: when the mouse comes near, or a finger touches its button. */
export function prefetchService(view: AppView): void {
  if (prefetched.has(view)) return;
  prefetched.add(view);

  // Nobody has asked for the page yet, so nothing is wrong when it does not arrive. The next chance counts again.
  PAGES[view]?.().catch(() => prefetched.delete(view));
}

export function prefetchAllIdle(): () => void {
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      : undefined;
  if (conn?.saveData) {
    return () => {};
  }

  // Only warm lightweight service chunks on idle; keep heavy Notes/TipTap strictly hover/tap-loaded.
  const run = () => {
    prefetchService('pomodoro');
    prefetchService('reminder');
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
