import { lazy, type ComponentType } from 'react';
import type { AppView } from '../core/theme/ThemeContext';
import { askAgain } from '../core/utils/askAgain';

/** Asks for a file, and knows what was in it from then on. */
interface Load<T> {
  (): Promise<T>;
  there?: T;
}

/**
 * Everybody who needs a page at the same time waits for the same one. A second `import()` of it would not wait for its
 * styles, and the page would stand there without them. One that got lost is asked for again the next time.
 */
function once<T>(load: () => Promise<T>): Load<T> {
  let coming: Promise<T> | null = null;
  const ask: Load<T> = () => {
    coming ??= askAgain(load).then(
      (all) => (ask.there = all),
      (error: unknown) => {
        coming = null;
        throw error;
      }
    );
    return coming;
  };
  return ask;
}

/**
 * A page out of its file. When that was loaded before, the page is there at once. React would else show "Loading…" for
 * a moment the first time, and then keep it for 300 ms so that it does not flicker.
 */
export function pageOf<T, Props>(load: Load<T>, pick: (all: T) => ComponentType<Props>) {
  return lazy(() => {
    const { there } = load;
    if (!there) return load().then((all) => ({ default: pick(all) }));
    const page = { default: pick(there) };
    return { then: (take: (its: typeof page) => void) => take(page) } as Promise<typeof page>;
  });
}

/** The calendar shows the same reminders, with all that can be done with them. So it is the same page. */
const reminders = once(() => import('../features/reminders'));

/** The pages that are files of their own. Load them only from here. */
export const PAGES = {
  pomodoro: once(() => import('../features/pomodoro')),
  calendar: reminders,
  reminder: reminders,
  notes: once(() => import('../features/notes')),
  finance: once(() => import('../features/finance')),
  settings: once(() => import('../features/settings/AccountSettingsPage')),
  about: once(() => import('../features/about/AboutPage'))
};

/** What opens on top of a page. Small files, so each is there almost at once. */
export const LEAVES = {
  today: once(() => import('../features/home/TodayPage')),
  start: once(() => import('../features/home/StartPage')),
  reminder: once(() => import('../features/reminders/OpenedReminder')),
  note: once(() => import('../features/notes/OpenedNote'))
};
/** What falls open below the line on Home. The line itself is there from the first moment on. */
export const loadFound = once(() => import('../features/home/components/FindRest'));
/** The search is not on the first screen either. */
export const loadPalette = once(() => import('./CommandPalette'));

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
 * Loads the page that somebody came for at once, and what they may open next only after it, the small things first.
 * On weak wifi it would else have to share the connection with them.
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

/** Runs it when nothing else is to do, and never for somebody who asked their browser to save data. */
export function whenIdle(run: () => void): () => void {
  const conn =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      : undefined;
  if (conn?.saveData) {
    return () => {};
  }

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

/** Only warm lightweight service chunks on idle; keep heavy Notes/TipTap strictly hover/tap-loaded. */
const prefetchAllIdle = () =>
  whenIdle(async () => {
    const soon = [LEAVES.start, loadFound, LEAVES.today, loadPalette, LEAVES.reminder, LEAVES.note];
    await Promise.allSettled(soon.map((load) => load()));
    void prefetchService('reminder');
    void prefetchService('pomodoro');
  });
