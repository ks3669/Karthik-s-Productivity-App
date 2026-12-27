/** Runs beside the page, with no file of its own. */
const BESIDE = 'let t;onmessage=e=>{clearTimeout(t);t=setTimeout(postMessage,e.data,0)}';

/**
 * A clock that also goes in a tab behind another one. There browsers hold back the clocks of the page, in Chrome up
 * to half a minute, but not those of a worker. It also rings when the tab comes to the front or goes behind.
 */
export function steadyClock(ring: () => void) {
  let page = 0;
  let worker: Worker | undefined;
  let address = '';
  document.addEventListener('visibilitychange', ring);
  return {
    /** Rings after this time. The last call counts. */
    wait(ms: number) {
      window.clearTimeout(page);
      page = window.setTimeout(ring, ms);
      if (!document.hidden) return;
      try {
        if (!worker) {
          address = URL.createObjectURL(new Blob([BESIDE]));
          worker = new Worker(address);
          worker.onmessage = ring;
        }
        worker.postMessage(ms);
      } catch {
        // Without a worker the clock of the page is late, but it comes.
      }
    },
    stop() {
      window.clearTimeout(page);
      document.removeEventListener('visibilitychange', ring);
      worker?.terminate();
      URL.revokeObjectURL?.(address);
    }
  };
}

/** So long nobody else gets the same turn. It is time enough for the others to see what came of it. */
const KEEP_MS = 60_000;

/**
 * Several tabs of one browser reach the end in the same moment. The first one gets its turn at once and keeps it. The
 * next one gets a turn when the first is closed or a minute later, so it has to look whether there is still something to do.
 */
export function takeTurn(what: string, act: () => boolean): void {
  if (!navigator.locks) return void act();
  navigator.locks.request(what, async () => {
    if (act()) await new Promise((resolve) => { window.setTimeout(resolve, KEEP_MS); });
  }).catch(act);
}
