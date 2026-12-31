import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openToday } from './leaves.mjs';

// On weak wifi, like in a plane, a file gets lost on the way now and then. On the first visit nothing is stored yet.
// One lost file was once enough for an empty page, a timer that was a black disc, or a window that nobody could see.
// Here each important file gets lost, once or every time, and the page has to come anyway.

/** The first script and the first styles, by the names the page itself asks for. Other parts can begin with "index" too. */
const [APP, STYLES] = ['js', 'css'].map(kind => {
  const [name] = readFileSync('dist/index.html', 'utf8').match(new RegExp(`/assets/index-[^"/]*\\.${kind}`));
  return new RegExp(name.replaceAll('.', '\\.') + '$');
});
const isStyled = page => page.waitForFunction(() => {
  const home = document.querySelector('.home');
  return home && getComputedStyle(home).display === 'flex';
});

/** Runs in the page, each time it is loaded. The empty page before the first one keeps nothing. */
function countLoads() {
  try {
    sessionStorage.setItem('page-loads', Number(sessionStorage.getItem('page-loads')) + 1);
  } catch { /* That is the empty one. */ }
}

/**
 * A first visit on which this file gets lost so many times. `asked` counts how often the page wanted it, and `loadedFor`
 * checks how often the page itself was loaded. The first script can be asked for once more after the app is there: parts that are
 * loaded ahead name it as something they need, and Safari's engine asks for it again then. And Firefox asks for a lost
 * file once more by itself, so there the page is loaded less often. It is never loaded once too much.
 */
async function visit(browser, origin, file, times, { before, address = '/#home', answer = route => route.continue() } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 760 } });
  context.setDefaultTimeout(10_000);
  await context.addInitScript(countLoads);
  if (before) await context.addInitScript(before);
  const page = await context.newPage();
  const wifi = { asked: 0, times, answer };
  await page.route(file, route => {
    wifi.asked += 1;
    return wifi.asked <= wifi.times ? route.abort('connectionreset') : wifi.answer(route);
  });
  await page.goto(origin + address, { waitUntil: 'commit' });
  const loadedFor = async lost => {
    const loads = await page.evaluate(() => Number(sessionStorage.getItem('page-loads')));
    const isFirefox = browser.browserType().name() === 'firefox';
    assert(loads === lost + 1 || (isFirefox && loads >= 1 && loads <= lost), `Once, and again for each of ${lost} times that the app got lost, not ${loads} times`);
  };
  return { page, wifi, loadedFor, close: () => context.close() };
}

/** Runs in the page: writes down each notice when it appears. Some stand there for half a second, too short to look for them. */
function writeDownNotices() {
  const seen = () => JSON.parse(sessionStorage.getItem('notices') ?? '[]');
  new MutationObserver(() => {
    const words = document.querySelector('#root > div > p[role=status]')?.textContent;
    if (words && seen().at(-1) !== words) sessionStorage.setItem('notices', JSON.stringify([...seen(), words]));
  }).observe(document, { childList: true, subtree: true });
}

const wroteDown = async (page, words) => {
  const notices = await page.evaluate(() => JSON.parse(sessionStorage.getItem('notices')));
  assert.ok(notices?.includes(words), `The page said "${words}" on its way: ${notices}`);
};

async function appItself({ browser, origin }) {
  const { page, loadedFor, close } = await visit(browser, origin, APP, 2, { before: writeDownNotices });
  await page.locator('.home h1').waitFor();
  await isStyled(page);
  await loadedFor(2);
  await wroteDown(page, 'Weak connection. Trying again…');
  await close();
}

/** Somebody presses the link in a mail, and the app gets lost at that moment. What the link said still has to be told. */
async function linkOfAMail({ browser, origin }) {
  const { page, loadedFor, close } = await visit(browser, origin, APP, 1, { address: '/#error=access_denied&error_code=otp_expired' });
  await page.getByText(/^This link is too old or was used already\./).waitFor();
  await loadedFor(1);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('mail-link')), null);
  await close();
}

/** The wifi drops out for a moment, and everything that was on its way is gone, also what the head of the page asks for. */
async function allAtOnce({ browser, origin }) {
  const { page, wifi, close } = await visit(browser, origin, /\.(js|css)$/, Infinity);
  await page.getByText('Weak connection. Trying again…').waitFor();
  assert.ok(wifi.asked >= 4);
  wifi.times = 0;
  await page.locator('.home h1').waitFor();
  await isStyled(page);
  await page.locator('.sea-hills').waitFor();
  await close();
}

/** Nothing is lost, it only takes long. Then the page says so instead of staying empty. */
async function appIsSlow({ browser, origin }) {
  // It is slow from the first visit on. After a reload a browser may have the app in its memory and not ask for it.
  const answer = async route => { await new Promise(resolve => setTimeout(resolve, 5000)); await route.continue(); };
  const { page, close } = await visit(browser, origin, APP, 0, { before: writeDownNotices, answer });
  await page.locator('.home h1').waitFor({ timeout: 20_000 });
  await wroteDown(page, 'Loading…');
  assert.equal(await page.getByText('Loading…', { exact: true }).count(), 0);
  await close();
}

/** After about a minute it stops and says so. The next try is up to the person. */
async function appNeverComes({ browser, origin }) {
  const { page, wifi, close } = await visit(browser, origin, APP, Infinity, {
    before: () => sessionStorage.setItem('loaded-again', '6')
  });
  await page.getByText('The page did not arrive. Your connection may be too weak.').waitFor();
  wifi.times = 0;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('.home h1').waitFor();
  await close();
}

async function styles({ browser, origin }) {
  const { page, wifi, close } = await visit(browser, origin, STYLES, 2);
  await isStyled(page);
  assert.equal(await page.locator('link[data-lost]').count(), 0);
  assert.ok(wifi.asked >= 3);
  await close();
}

/** The timer is loaded ahead. When somebody opens it, its styles have to be there too. */
async function stylesOfAPage({ browser, origin }) {
  const { page, close } = await visit(browser, origin, /\/assets\/pomodoro-[^/]*\.css$/, 1);
  await page.getByRole('button', { name: 'Focus' }).filter({ visible: true }).first().click();
  await page.locator('.timer').waitFor();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.timer')).display === 'flex');
  await close();
}

/** The page in the address is asked for twice, early and when it is drawn. It never stands there before its styles, however slow they are. */
async function stylesOfTheFirstPage({ browser, origin }) {
  const answer = async route => { await new Promise(resolve => setTimeout(resolve, 1500)); await route.continue(); };
  const before = () => new MutationObserver((_, observer) => {
    if (![...document.querySelectorAll('h1')].some(title => title.textContent === 'Settings')) return;
    observer.disconnect();
    const styles = document.querySelector('link[rel=stylesheet][href*="/AccountSettingsPage-"]');
    window.wasDressed = Boolean(styles?.sheet);
  }).observe(document, { childList: true, subtree: true });
  const { page, wifi, close } = await visit(browser, origin, /\/assets\/AccountSettingsPage-[^/]*\.css$/, 0, { address: '/#settings', before, answer });
  await page.waitForFunction(() => 'wasDressed' in window);
  assert.equal(await page.evaluate(() => window.wasDressed), true, 'The page comes together with its styles');
  assert.equal(wifi.asked, 1);
  await close();
}

/** What makes windows fade in never comes. They have to be there all the same, and to go away again. */
async function whatMoves({ browser, origin }) {
  const { page, wifi, close } = await visit(browser, origin, /\/assets\/motionFeatures-/, Infinity);
  await page.getByRole('button', { name: 'Sign in' }).filter({ visible: true }).first().click();
  const window = page.getByRole('dialog');
  await window.waitFor();
  assert.ok(wifi.asked >= 1);
  assert.equal(await window.evaluate(element => {
    let seen = 1;
    for (let one = element; one; one = one.parentElement) seen *= Number(getComputedStyle(one).opacity);
    return seen;
  }), 1, 'A window can be seen without the file that makes it fade in');
  await page.keyboard.press('Escape');
  await window.waitFor({ state: 'detached' });
  await close();
}

/** The list of today and the page to start with are files of their own. When one does not come, Home is there again and says so. */
async function whatOpens({ browser, origin }) {
  for (const [file, button, inside] of [[/\/assets\/TodayPage-[^/]*\.js$/, '.home-count', '.today'], [/\/assets\/OpenedReminder-[^/]*\.js$/, '.today .row-title', '.opened']]) {
    const { page, wifi, close } = await visit(browser, origin, file, Infinity, {
      before: () => localStorage.setItem('karthik_playground_reminders_v1', JSON.stringify([
        { id: 'cake', title: 'Pick up cake', tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: { date: new Date().toLocaleDateString('en-CA'), time: null, repeat: 'none' } }
      ]))
    });
    if (button !== '.home-count') await page.locator('.home-count').click();
    const from = page.locator(button).filter({ visible: true }).first();
    await from.click();
    // It asks a few times before it gives up, and says meanwhile that it is loading.
    await page.waitForFunction(() => {
      const sheet = document.querySelector('.leaf-place.is-top .leaf-body');
      return sheet && !sheet.childElementCount && getComputedStyle(sheet, '::before').content.includes('Loading');
    });
    await page.getByText('That did not open. Check your connection and try again.').waitFor({ timeout: 20_000 });
    await page.locator('.leaf-place').nth(button === '.home-count' ? 0 : 1).waitFor({ state: 'detached' });
    wifi.times = 0;
    await page.waitForTimeout(500);
    await from.click();
    await page.locator(inside).first().waitFor();
    await close();
  }
}

/** A browser extension puts a file of its own into the page, and that one does not come. Nobody may lose a word by it. */
async function notOurs({ browser, origin }) {
  const { page, close } = await visit(browser, origin, /nothing-gets-lost/, 0, { before: () => {
    addEventListener('DOMContentLoaded', () => {
      document.head.append(Object.assign(document.createElement('script'), { type: 'module', src: '/not-ours.js' }));
    });
  } });
  const line = (await openToday(page)).getByPlaceholder('Find or add anything').first();
  await line.fill('Buy a present for');
  await page.evaluate(() => new Promise(resolve => {
    const one = Object.assign(document.createElement('script'), { type: 'module', src: '/assets/not-there.js' });
    one.addEventListener('error', resolve);
    document.head.append(one);
  }));
  await page.waitForTimeout(1500);
  assert.equal(await line.inputValue(), 'Buy a present for', 'What somebody is typing stays');
  await close();
}

/** The app arrives, but it breaks before it shows anything. Then the page does not say "Loading…" for ever. */
async function appBreaks({ browser, origin }) {
  const answer = route => route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("made up")' });
  const { page, wifi, close } = await visit(browser, origin, APP, 0, { before: writeDownNotices, answer });
  await page.getByText('The page could not start.').waitFor({ timeout: 20_000 });
  await wroteDown(page, 'Loading…');
  wifi.answer = route => route.continue();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('.home h1').waitFor();
  await close();
}

export async function checkLostFiles(browser, origin) {
  await Promise.all([appItself, linkOfAMail, allAtOnce, appIsSlow, appNeverComes, styles, stylesOfAPage, stylesOfTheFirstPage, whatMoves, whatOpens, notOurs, appBreaks].map(walk => walk({ browser, origin })));
  console.log('On weak wifi the page asks again for the app, its styles and what moves, and nothing stays empty or invisible');
}
