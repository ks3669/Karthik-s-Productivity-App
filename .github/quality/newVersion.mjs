import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { openToday } from './leaves.mjs';

// A release arrives while the app is open. All other walks block the service worker, the part of the app
// that works offline and brings new versions. Here it is on, and a small server plays the live site.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };

/** The built app. With every release it calls itself by another number, and `gone` are files that it no longer has. */
export async function openSite() {
  const site = { version: 1, gone: /^$/ };
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://site').pathname;
    if (path.startsWith('/api/')) return response.writeHead(401, { 'content-type': 'application/json' }).end('{}');
    const file = path === '/' ? '/index.html' : path;
    let body = site.gone.test(path) ? null : await readFile(join('dist', file)).catch(() => null);
    if (body === null) return response.writeHead(404).end();
    // The same file under another address, so that the page can see that it is another version.
    if (file === '/index.html') body = String(body).replace('<head>', `<head><meta name="release" content="${site.version}">`)
      .replace('src="/assets/', `src="/assets/${'./'.repeat(site.version - 1)}`);
    if (file === '/sw.js') body = String(body).replace(/(url:"index\.html",revision:")\w+/, `$1release${site.version}`);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  site.origin = `http://127.0.0.1:${server.address().port}`;
  site.close = () => { server.closeAllConnections(); server.close(); };
  return site;
}

const release = page => page.locator('meta[name="release"]').getAttribute('content');
/** The page looks for a new version, as it does every time it is opened. */
const findNew = page => page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  await registration.update();
  while (!registration.waiting) await new Promise(resolve => setTimeout(resolve, 50));
});
/** Somebody does something. From then on the page is theirs, and a new version waits. */
const touch = page => page.keyboard.press('Shift');
const hide = (page, isHidden) => page.evaluate(hidden => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
}, isHidden);
/** Time goes by. Then it is still the same page, or the new version is there. */
async function later(page, minutes, expected) {
  await page.clock.runFor(minutes * 60_000);
  if (expected !== undefined) await page.waitForFunction(version => document.querySelector('meta[name="release"]')?.content === version, String(expected));
  else await page.waitForTimeout(700);
}

async function usedBefore(browser, site, options = {}) {
  const context = await browser.newContext({ serviceWorkers: 'allow', reducedMotion: 'reduce', ...options });
  context.setDefaultTimeout(10_000);
  const open = async () => {
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(site.origin + '/#reminder');
    await page.getByLabel('New primary reminder').waitFor();
    return page;
  };
  const page = await open();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  return { context, open, page };
}

/** Somebody writes while the new version arrives. Not one letter gets lost, and it comes when nobody looks. */
async function checkWriting(browser, site) {
  const { context, page } = await usedBefore(browser, site);
  const field = page.getByLabel('New primary reminder');
  await field.click();
  await page.keyboard.type('Call the den');
  site.version = 2;
  await findNew(page);
  await page.keyboard.type('tist');
  await later(page, 1);
  assert.equal(await field.inputValue(), 'Call the dentist', 'Every letter is there');
  await hide(page, true);
  await later(page, 5);
  assert.equal(await field.inputValue(), 'Call the dentist', 'Half a reminder waits, also when nobody looks');
  await hide(page, false);
  await field.press('Enter');
  await page.getByLabel('Toggle reminder: Call the dentist').waitFor();
  assert.equal(await field.inputValue(), '');
  await later(page, 5);
  assert.equal(await release(page), '1', 'Nothing changes while somebody looks at it');
  // Half a sentence on Home waits too, although another page is open.
  const home = page.locator('.today').getByRole('searchbox', { name: /notes and reminders, or add one/ });
  const go = view => page.evaluate(name => { location.hash = name; }, view);
  await go('home');
  await openToday(page);
  await home.fill('Ask Mia about');
  await go('reminder');
  await field.waitFor();
  await hide(page, true);
  await later(page, 5);
  assert.equal(await release(page), '1', 'It waits for the sentence on Home');
  await hide(page, false);
  await go('home');
  await openToday(page);
  assert.equal(await home.inputValue(), 'Ask Mia about');
  await home.fill('');
  await go('reminder');
  await field.waitFor();
  await hide(page, true);
  await later(page, 2, 2);
  await page.getByLabel('Toggle reminder: Call the dentist').waitFor();
  await context.close();
}

/** Two tabs, and one has half a sentence in it. The new version waits for that one too. */
async function checkOtherTab(browser, site) {
  const { context, open, page } = await usedBefore(browser, site);
  const other = await open();
  await other.getByLabel('New primary reminder').fill('Buy a present for');
  const now = String(site.version);
  await touch(page);
  site.version += 1;
  await findNew(page);
  await hide(page, true);
  await later(page, 3);
  assert.equal(await release(page), now, 'It waits for the other tab');
  assert.equal(await other.getByLabel('New primary reminder').inputValue(), 'Buy a present for');
  await other.close();
  await later(page, 2, site.version);
  // Opened anew after all tabs were closed, the app is the new one at once.
  await touch(page);
  site.version += 1;
  await findNew(page);
  await page.close();
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(await release(await open()), String(site.version));
  await context.close();
}

/**
 * A phone stops an app that is out of sight, and all its clocks. It is opened again after hours, and nobody loads the page.
 * So it asks for a new version itself, and shows it before somebody begins.
 */
async function checkComingBack(browser, site) {
  const { context, page } = await usedBefore(browser, site);
  await touch(page);
  await hide(page, true);
  site.version += 1;
  // Hours go by, and nothing runs in the meantime.
  await page.clock.setSystemTime(Date.now() + 5 * 3_600_000);
  assert.equal(await release(page), String(site.version - 1));
  await hide(page, false);
  await page.waitForFunction(version => document.querySelector('meta[name="release"]')?.content === version, String(site.version));
  await page.getByLabel('New primary reminder').waitFor();
  await context.close();
}

/** A page from before the app knew how to wait would keep its old version. There the new one takes over at once. */
async function checkOldPage(browser, site) {
  const { context, page } = await usedBefore(browser, site);
  await page.evaluate(async () => { for (const name of await caches.keys()) if (name.startsWith('new-version')) await caches.delete(name); });
  site.version += 1;
  await page.evaluate(async () => {
    const changed = new Promise(resolve => { navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }); });
    await (await navigator.serviceWorker.getRegistration()).update();
    await changed;
  });
  await context.close();
}

/** Without a service worker, the files of an open page are gone after a release. It fetches the new version by itself. */
async function checkWithout(browser, site) {
  const { context, page } = await usedBeforeWithout(browser, site);
  site.version += 1;
  site.gone = /AccountSettingsPage-.*\.js$/;
  const failed = page.waitForResponse(response => site.gone.test(response.url()) && response.status() === 404);
  // The page asks for the site again. By then all files of the new version are there.
  await page.route(site.origin + '/', async route => { site.gone = /^$/; await route.continue(); });
  await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).first().click();
  await failed;
  await page.waitForFunction(version => document.querySelector('meta[name="release"]')?.content === version, String(site.version));
  await page.getByRole('heading', { name: 'Settings' }).first().waitFor();
  assert.equal(await page.getByText('Something went wrong').count(), 0);
  await context.close();
}
async function usedBeforeWithout(browser, site) {
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  context.setDefaultTimeout(10_000);
  // The page loads other pages in advance when it has nothing to do. Here the release is quicker.
  await context.addInitScript(() => { window.requestIdleCallback = () => 0; });
  const page = await context.newPage();
  await page.goto(site.origin + '/#home');
  await page.locator('.ws-shell').waitFor();
  return { context, page };
}

export async function checkNewVersion(browser) {
  await Promise.all([checkWriting, checkOtherTab, checkComingBack, checkOldPage, checkWithout].map(async walk => {
    const site = await openSite();
    try {
      await walk(browser, site);
    } finally {
      site.close();
    }
  }));
  console.log('A new version waits for half a sentence, for the other tab and until nobody looks, and is there when somebody comes back');
}
