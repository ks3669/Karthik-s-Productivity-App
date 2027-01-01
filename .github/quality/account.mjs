import assert from 'node:assert/strict';
import { answerLikeVercel } from './liveSite.mjs';
import { answerRows, serverRows } from './serverRows.mjs';

// One made-up person with some work and a made-up server, for the checks of Settings and of signing in.
// All names, words and passphrases are made up.

export const NOTES = 'karthik_playground_notes_v1';
export const REMINDERS = 'karthik_playground_reminders_v1';
export const NOTES_BIN = 'karthik_playground_notes_trash_v1';
export const REMINDERS_BIN = 'karthik_playground_reminders_trash_v1';
const TIMER = 'karthik_playground_pomodoro_v1';
export const SUMMARY = 'karthik_playground_briefing_cache_v3';
export const PASSPHRASE = 'Browser fixture only 123';
const uid = '00000000-0000-4000-8000-0000000000a1';
export const DESKTOP = { viewport: { width: 1280, height: 900 } };

export const note = (id, title) => ({ id, title, html: `<p>Words of ${title}</p>`, createdAt: 1, updatedAt: 2 });
const reminder = (id, title) => ({ id, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: null });
const GUEST = {
  [NOTES]: [note('plan', 'Garden plan')],
  [REMINDERS]: [reminder('plants', 'Water the plants')],
  [NOTES_BIN]: [{ ...note('old', 'Old note'), deletedAt: Date.now() }],
  [REMINDERS_BIN]: [{ ...reminder('gone', 'Old reminder'), deletedAt: Date.now() }],
  [TIMER]: { durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 1500, isRunning: false,
    endTime: null, completedFocusSessions: 12, soundEnabled: true, autoStart: false, taskLabel: '' },
  [SUMMARY]: { text: 'An old summary' }
};

export async function until(isTrue, words) {
  for (let i = 0; i < 100; i += 1) {
    if (await isTrue()) return;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  assert.fail(typeof words === 'function' ? await words() : words);
}
/**
 * Stops the clock of the page a moment from now. On a busy machine that moment can be over before the page hears of it,
 * and a clock cannot be stopped in the past. Then it is asked again, with more time.
 */
export async function stopClock(page) {
  for (const ahead of [1000, 3000, 10_000]) {
    const isOver = await page.clock.pauseAt(await page.evaluate(() => Date.now()) + ahead).then(() => false, error => {
      if (!/to the past/.test(error.message) || ahead === 10_000) throw error;
      return true;
    });
    if (!isOver) return;
  }
}

/**
 * A double click on one spot, whatever is there for the second press. The clock of the page stands still for it: on a
 * slow machine the second press would else come so late that the app rightly takes it for a wish of its own.
 */
export async function doubleTap(page, button, { height = 0.5, gap = 150 } = {}) {
  await button.click({ trial: true });
  const box = await button.boundingBox();
  await stopClock(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * height);
  for (const clickCount of [1, 2]) {
    if (clickCount === 2) await page.clock.runFor(gap);
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
  }
  await page.clock.resume();
}

/** Waits until nothing in this part of the page moves any more. A set time is not enough: a busy machine takes longer to fold something shut. */
export const standsStill = (page, part) => {
  let wasStill = false;
  return until(async () => {
    const isStill = await page.evaluate(name => [...document.querySelectorAll(name)].every(one =>
      one.getAnimations({ subtree: true }).every(({ playState, effect }) => playState !== 'running' || effect.getComputedTiming().endTime === Infinity)), part);
    const rests = isStill && wasStill;
    wasStill = isStill;
    return rests;
  }, `${part} stands still`);
};

/** Waits until something that folds open shows its words. While it is still shut, Safari's engine says it has none. */
export const opened = part => until(async () => (await part.first().innerText()).trim(), 'it opens and shows its words');

/**
 * Opens the app on a made-up server, as a guest with some work or signed in as Ann. `server` can be
 * changed on the way: `fails` or `offline` for the notes, `slow` to let them wait, `auth` for one answer
 * about signing in. `saved` is other work for this person, by its name in the storage, and `now` is a
 * time for the clock of the page. With `google` the site offers that way too, and it is the address of
 * whoever signs in there.
 */
export async function open(browser, origin, screen, signedIn, address = '/#settings', { username = 'ann', called, saved = {}, now, google, rows, late } = {}) {
  const errors = [];
  const server = { rows: rows ?? serverRows({ [NOTES]: [note('cloud', 'Cloud plan')], ...saved }), fails: false, offline: false, slow: null,
    auth: {}, asked: [], username, called, email: 'ann@example.invalid', mail: 'sent', mails: [], pulls: [], signouts: [], vaults: 0 };
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  let session = signedIn;
  const user = () => ({ id: uid, email: server.email, user_metadata: { username: server.username, called: server.called } });
  // A page whose clock is ahead would else think that its sign-in is over.
  const opened = () => ({ ok: true, access_token: 't', expires_at: Math.max(Date.now(), now ?? 0) / 1000 + 3600, user: user() });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.origin === origin && !url.pathname.startsWith('/api/')) {
      if (late?.file.test(url.pathname)) {
        late.asked = true;
        await late.arrives;
      }
      if (!google || !url.pathname.endsWith('.js')) return route.continue();
      const { body, headers } = await answerLikeVercel(url.pathname);
      return route.fulfill({ headers, body: String(body).replace(/(\{BASE_URL:[^{}]*)\}/, '$1,VITE_OAUTH_GOOGLE_ENABLED:"true"}') });
    }
    if (google && url.pathname === '/api/auth-oauth') {
      if (request.postDataJSON().action === 'start') return json({ ok: true, authorizeUrl: `${origin}/auth/callback?code=x&oauth_state=y` });
      session = true;
      server.email = google;
      return json(opened());
    }
    if (url.pathname === '/api/auth') {
      const { action, scope, ...asked } = request.postDataJSON();
      if (action === 'signout') {
        session = false;
        server.signouts.push(scope || 'global');
        return json({ ok: true, confirmed: true });
      }
      if (action !== 'refresh') server.asked.push({ action, ...asked });
      if (asked.called) server.called = asked.called;
      const answer = await server.auth[action];
      if (answer === 'offline') return route.abort();
      if (answer) return json(answer.at(-1), answer.length > 1 ? answer[0] : 200);
      if (action === 'set-username') {
        server.username = asked.username;
        return json({ ok: true, user: user() });
      }
      if (action === 'resend' || action === 'end-link') return json({ ok: true });
      if (action !== 'refresh') session = true;
      if (asked.email) server.email = asked.email;
      return session ? json(opened()) : json({}, 401);
    }
    if (url.pathname === '/api/search-model')
      return json({ state: 'on', model: 'gte-base-1', codes: Buffer.alloc(request.postDataJSON().texts.length * 768, 1).toString('base64') });
    if (url.hostname !== 'mock.supabase.co') return json({ available: false });
    if (url.pathname === '/auth/v1/recover') {
      if (server.mail === 'offline') return route.abort();
      server.mails.push(request.postDataJSON().email);
      return server.mail === 'sent' ? json({}) : json({ msg: server.mail }, 429);
    }
    if (url.pathname.endsWith('/rpc/account_device_key')) return json(Buffer.alloc(32, 5).toString('base64'));
    if (url.pathname.endsWith('/rpc/enable_workspace_vault')) {
      const { ring, payloads } = request.postDataJSON();
      server.vaults += 1;
      server.rows = serverRows({ e2ee_keyring_v1: ring, ...payloads });
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.includes('/rpc/smart_search_'))
      return json(url.pathname.endsWith('codes') ? [] : server.rows.has('e2ee_keyring_v1') ? 'vault' : 'on');
    if (url.pathname.endsWith('/playground_kv')) {
      await server.slow;
      if (server.offline) return route.abort();
      if (server.fails) return json({ message: 'no service' }, 503);
      if (request.method() === 'GET') server.pulls.push(url.searchParams.has('updated_at') ? 'news' : 'everything');
      return answerRows(route, server.rows);
    }
    return json(request.postDataJSON()?.action === 'count' ? 0 : { items: [], avatars: {}, notices: [] });
  });
  await context.addInitScript(saved => {
    try {
      if (localStorage.getItem('made-up-guest')) return;
      for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
    } catch {
      // A blank page has no storage to save to.
    }
  }, { 'made-up-guest': 'saved', karthik_playground_seed10_v1: 'done', 'karthik_pg_cat_sweep_v2::guest': '1',
    ...(!signedIn && Object.fromEntries(Object.entries({ ...GUEST, ...saved }).map(([key, value]) => [key, JSON.stringify(value)]))) });
  const page = await context.newPage();
  if (now) await page.clock.install({ time: now });
  // Firefox says that a page has loaded only once a file that is held back is there as well.
  await page.goto(origin + address, late && { waitUntil: 'commit' });
  await page.locator('.ws-shell, .gate').first().waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  const row = name => page.getByRole('group', { name, exact: true });
  const hasKeyboard = part => until(() => part.evaluate(one => one === document.activeElement),
    async () => `the keyboard is on ${part}, not on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))}`);
  return {
    page, server, button, row, hasKeyboard, until,
    press: name => button(name).click(),
    says: (name, words) => row(name).getByText(words).waitFor(),
    toast: words => page.locator('.said-words').getByText(words).waitFor(),
    /** Whether the words are red like an error. Honey is for what is late or waits. */
    isRed: async part => assert(await part.evaluate(one => {
      const sample = document.body.appendChild(document.createElement('i'));
      sample.style.color = 'var(--pal-danger)';
      const red = getComputedStyle(sample).color;
      sample.remove();
      return getComputedStyle(one).color === red;
    }), `${part} is red`),
    stored: key => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key),
    async done() {
      assert.deepEqual(errors, [], 'no page error');
      await context.close();
    }
  };
}

/**
 * In the page: every word that is broken in two, everything that lies over something else, and what a
 * finger would miss. `inside` names the part to look at. Give it to `page.evaluate`.
 */
export function readable(inside) {
  const found = [];
  const visible = one => one.checkVisibility({ visibilityProperty: true }) && !one.closest('.sr-only, .look-sample');
  const label = one => (one.innerText || one.ariaLabel || one.tagName).trim().slice(0, 40);
  const part = document.querySelector(inside);
  // What moves sideways in a box of its own, like the weeks of a year on a phone, is read after it was moved into view.
  const movesSideways = one => {
    let up = one;
    while (up && up !== part && !(up.scrollWidth > up.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(up).overflowX))) up = up.parentElement;
    return up && up !== part;
  };
  const text = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    if (!visible(node.parentElement) || node.parentElement.closest('select')) continue;
    if (movesSideways(node.parentElement)) node.parentElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // A line may end after a hyphen, as in "end-to-end" or between the groups of a recovery key.
    for (const { 0: word, index } of node.data.matchAll(/[^\s-]+/g)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
      const { left, right } = range.getBoundingClientRect();
      if (lines.size > 1) found.push(`"${word}" is broken`);
      if (left < 0 || right > innerWidth + 0.5) found.push(`"${word}" is cut off`);
    }
  }
  for (const line of part.querySelectorAll('.settings-line, .settings-who')) {
    const parts = [...line.children].map(one => [one, one.getBoundingClientRect()]);
    for (const [one, a] of parts) for (const [other, b] of parts)
      if (one !== other && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) found.push(`"${label(one)}" lies over "${label(other)}"`);
  }
  // What can be pressed has 40 points in height for a finger. A link inside a sentence is as high as its line.
  for (const one of part.querySelectorAll('button, select, input, textarea')) {
    const target = one.labels?.length && one.matches('[type=checkbox], [type=radio]') ? one.labels[0] : one;
    if (!visible(target)) continue;
    target.scrollIntoView({ block: 'center' });
    const { left, right, top, bottom } = target.getBoundingClientRect();
    const middle = (top + bottom) / 2;
    const isMine = y => {
      const hit = document.elementFromPoint((left + right) / 2, y);
      return target.contains(hit) || hit?.closest('label') === target;
    };
    if (left < 0 || right > innerWidth + 0.5) found.push(`"${label(target)}" is cut off`);
    if (!target.matches('.auth-check') && !(isMine(middle - 19) && isMine(middle + 19))) found.push(`"${label(target)}" is too low for a finger`);
  }
  // The Tab key follows the eye: down the page, and from left to right. Only the X of a window comes last on purpose.
  // What scrolls on its own, like the pictures to choose from, is compared inside its own box.
  const box = one => {
    let up = one.parentElement;
    while (up && !(up.scrollHeight > up.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(up).overflowY))) up = up.parentElement;
    return up;
  };
  // Where the arrow keys go on, as in a chart, the Tab key has one stop and never comes to the others.
  const stops = [...part.querySelectorAll('button, a, select, textarea, input:not([type=radio])')].filter(one => visible(one) && one.tabIndex >= 0 && !one.matches('.dialog-close'))
    .map(one => [one, one.getBoundingClientRect()]);
  for (let i = 1; i < stops.length; i += 1) {
    const [[one, a], [other, b]] = [stops[i - 1], stops[i]];
    if (box(one) !== box(other)) continue;
    if (b.bottom <= a.top || (b.top < a.bottom && b.right <= a.left)) found.push(`Tab goes back from "${label(one)}" to "${label(other)}"`);
  }
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page can be moved sideways');
  return found;
}
