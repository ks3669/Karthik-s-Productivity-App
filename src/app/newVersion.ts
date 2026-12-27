/** Tells `public/sw-wait.js` that the pages in this browser say when a new version may take over. */
const MARK = 'new-version-waits-v1';
const HIDDEN_FOR_MS = 60_000;
const UNTOUCHED_FOR_MS = 10 * 60_000;
const LOOK_EVERY_MS = 30_000;

/** An open note or window would be closed. */
const OPEN = '[contenteditable="true"], .note-sheet, .note-reader-body, [role="dialog"], [role="alertdialog"], dialog[open]';
const TEXT = /^(text|search|email|url|tel|password)$/;
const going = new Set<string>();

/** For something that would end when the page loads again, like the sound of the running timer. */
export function holdNewVersion(name: string, isOn: boolean): void {
  if (isOn) going.add(name);
  else going.delete(name);
}

/** Whether somebody would miss something after the page has loaded again. When in doubt, yes. */
export function wouldLoseSomething(): boolean {
  if (going.size || document.querySelector(OPEN)) return true;
  const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
  if (fields.some((field) => field.value && (field.tagName === 'TEXTAREA' || TEXT.test(field.type)))) return true;
  // Whatever asks before the tab is closed has something that is not saved yet.
  return !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}

function loadAgain(): void {
  if (!wouldLoseSomething()) window.location.reload();
}

/**
 * A new version comes in the background and waits until the page is out of sight, or nobody has touched it
 * for a while. Then the page loads again by itself. When all tabs are closed, the browser changes it.
 */
export function keepUpToDate(register: (options: { immediate: boolean; onNeedRefresh(): void }) => unknown): void {
  let touchedAt = Date.now();
  let hiddenAt = Date.now();
  for (const name of ['pointerdown', 'keydown', 'wheel', 'scroll']) {
    window.addEventListener(name, () => { touchedAt = Date.now(); }, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => { hiddenAt = touchedAt = Date.now(); });

  const takeOver = async () => {
    const isQuiet = document.visibilityState === 'hidden' ? Date.now() - hiddenAt >= HIDDEN_FOR_MS
      : Date.now() - touchedAt >= UNTOUCHED_FOR_MS;
    if (!isQuiet || wouldLoseSomething()) return;
    const waiting = (await navigator.serviceWorker.getRegistration())?.waiting;
    if (!waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', loadAgain);
    waiting.postMessage({ type: 'TAKE_OVER_IF_ALONE' });
  };
  let isWaiting = false;
  register({
    immediate: true,
    onNeedRefresh() {
      if (!isWaiting) window.setInterval(() => void takeOver(), LOOK_EVERY_MS);
      isWaiting = true;
    }
  });
  if ('caches' in window) void caches.open(MARK).catch(() => {});
  window.addEventListener('vite:preloadError', () => void loadOtherVersion());
}

/**
 * Some browsers have no service worker, for example in a private window. After a release, an open page asks
 * there for a file that is gone. Loading it again helps if the site has another version now.
 */
async function loadOtherVersion(): Promise<void> {
  const entry = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  const page = await fetch('/', { cache: 'no-store' }).then((answer) => (answer.ok ? answer.text() : ''), () => '');
  if (entry && page.includes('type="module"') && !page.includes(entry)) loadAgain();
}
