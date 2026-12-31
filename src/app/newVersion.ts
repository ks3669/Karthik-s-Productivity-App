/** Tells `public/sw-wait.js` that the pages in this browser say when a new version may take over. */
const MARK = 'new-version-waits-v1';
const HIDDEN_FOR_MS = 60_000;
const UNTOUCHED_FOR_MS = 10 * 60_000;
/** Somebody has just opened the app, or come back to it, and has not begun with anything yet. */
const JUST_CAME_FOR_MS = 15_000;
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

/** A browser looks for a new version only when a page is opened. An app on a phone stays open for days, so it asks itself. */
async function lookForNew(): Promise<void> {
  const registration = await navigator.serviceWorker?.getRegistration();
  // Without the internet there is nothing to find.
  await registration?.update().catch(() => {});
}

/**
 * A new version comes in the background and waits until the page is out of sight, or nobody has touched it for a while.
 * Then the page loads again by itself. A phone stops an app that is out of sight, and its clocks with it. So the new
 * version also comes in the moment somebody opens the app or comes back to it, before they touch anything.
 * When all tabs are closed, the browser changes it.
 */
export function keepUpToDate(register: (options: { immediate: boolean; onNeedRefresh(): void }) => unknown): void {
  let touchedAt = Date.now();
  let hiddenAt = Date.now();
  let cameAt = Date.now();
  for (const name of ['pointerdown', 'keydown', 'wheel', 'scroll']) {
    window.addEventListener(name, () => {
      touchedAt = Date.now();
      cameAt = -Infinity;
    }, { capture: true, passive: true });
  }

  const takeOver = async () => {
    const now = Date.now();
    const isQuiet = document.visibilityState === 'hidden' ? now - hiddenAt >= HIDDEN_FOR_MS
      : now - cameAt < JUST_CAME_FOR_MS || now - touchedAt >= UNTOUCHED_FOR_MS;
    if (!isQuiet || wouldLoseSomething()) return;
    const waiting = (await navigator.serviceWorker?.getRegistration())?.waiting;
    if (!waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', loadAgain);
    waiting.postMessage({ type: 'TAKE_OVER_IF_ALONE' });
  };
  document.addEventListener('visibilitychange', () => {
    const wasAwayFor = Date.now() - hiddenAt;
    hiddenAt = touchedAt = Date.now();
    if (document.visibilityState === 'hidden' || wasAwayFor < HIDDEN_FOR_MS) return;
    cameAt = Date.now();
    void takeOver();
    void lookForNew();
  });
  let isWaiting = false;
  register({
    immediate: true,
    onNeedRefresh() {
      void takeOver();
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
