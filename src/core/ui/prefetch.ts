import type { ServiceKey } from '../theme/ThemeContext';

const prefetched = new Set<ServiceKey>();

export function prefetchService(service: ServiceKey): void {
  if (prefetched.has(service)) return;
  prefetched.add(service);

  if (service === 'pomodoro') {
    void import('../../features/pomodoro');
  } else if (service === 'reminder') {
    void import('../../features/reminders');
  } else if (service === 'notes') {
    void import('../../features/notes');
  }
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
