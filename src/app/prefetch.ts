import type { AppView } from '../core/theme/ThemeContext';
import { askAgain } from '../core/utils/askAgain';

/**
 * Everybody who needs a page at the same time waits for the same one. A second `import()` of it would not wait for its
 * styles, and the page would stand there without them. One that got lost is asked for again the next time.
 */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let coming: Promise<T> | null = null;
  return () => {
    coming ??= askAgain(load).catch((error: unknown) => {
      coming = null;
      throw error;
    });
    return coming;
  };
}

/** The pages that are files of their own. Load them only from here. */
export const PAGES = {
  pomodoro: once(() => import('../features/pomodoro')),
  reminder: once(() => import('../features/reminders')),
  notes: once(() => import('../features/notes')),
  settings: once(() => import('../features/settings/AccountSettingsPage')),
  about: once(() => import('../features/about/AboutPage'))
};

/** Loads a page before it is asked for: when the mouse comes near, or a finger touches its button. */
export async function prefetchService(view: AppView): Promise<void> {
  if (view === 'home') return;
  try {
    const page = await PAGES[view]();
    // The list of notes first. The editor is large and never holds it up.
    if ('loadEditor' in page) await page.loadEditor();
  } catch {
    // Nobody has asked for the page yet, so nothing is wrong when it does not arrive.
  }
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
