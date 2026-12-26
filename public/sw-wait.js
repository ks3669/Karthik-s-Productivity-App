/*
 * Part of the service worker (vite.config.ts). A new version of the app is loaded in the background, and
 * then it waits. The open page knows when nobody would lose anything, and tells it (src/app/newVersion.ts).
 */
const openPages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

// A page from before this file existed never tells it. It would keep its old version for as long as its
// tab is open, so there the new one takes over at once, as it always did. Newer pages leave this mark.
self.addEventListener('install', (event) => {
  event.waitUntil(self.caches.has('new-version-waits-v1').then((waits) => (waits ? undefined : self.skipWaiting())));
});

// Another tab may have words that are not saved, and it would lose the files of its version.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'TAKE_OVER_IF_ALONE') return;
  event.waitUntil(openPages().then((pages) => (pages.length === 1 ? self.skipWaiting() : undefined)));
});
