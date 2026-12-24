import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// What is on the Settings page is set once and then forgotten, so a row that gets lost is easily missed.
// This names every row with its controls, as a guest and signed in, and then uses them: what each one
// does, what it says when it fails, and where the keyboard is afterwards. At the end it opens the
// longest forms on small phones and asks whether everything can be read and pressed there.
// All people, words and passphrases are made up.

const NOTES = 'karthik_playground_notes_v1';
const REMINDERS = 'karthik_playground_reminders_v1';
const NOTES_BIN = 'karthik_playground_notes_trash_v1';
const REMINDERS_BIN = 'karthik_playground_reminders_trash_v1';
const TIMER = 'karthik_playground_pomodoro_v1';
const SUMMARY = 'karthik_playground_briefing_cache_v3';
const PASSPHRASE = 'Browser fixture only 123';
const uid = '00000000-0000-4000-8000-0000000000a1';
const DESKTOP = { viewport: { width: 1280, height: 900 } };

const note = (id, title) => ({ id, title, html: `<p>Words of ${title}</p>`, createdAt: 1, updatedAt: 2 });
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

/** Every row and what can be done in it. A row or a control that is missing here has been lost. */
const LOOK = [
  '# Look',
  'Light or dark: Light, Dark, Match device',
  'Colors: Plum Velvet, Studio Monochrome, Classic Ocean, Matcha Sage, Desert Sandstone, Lavender Dusk',
  'Snow: Snow',
  '# Focus Timer',
  'Minutes: Focus, Short break, Long break',
  'Chime: Chime',
  'Start the next round by itself: Start the next round by itself',
  '# Privacy and dictation',
  'Stays on this device: Privacy Policy'
];
const DATA = ['Dictation language: Voice dictation language', '# Your data',
  'Backup: Download everything as PDF, Download everything as Word, Download everything as CSV, Download everything as Markdown, Download everything as JSON',
  'Home summary: Clear'];
const GUEST_ROWS = ['# Guest session: Sign in or sign up', ...LOOK, ...DATA, '# Clear guest workspace: Clear data', 'Your guest number: guest_…'];
const ACCOUNT_ROWS = ['# @ann: Change profile picture, Sign out everywhere', 'Sync: Sync now', 'This browser: Sign out here',
  'Private vault · Off: Turn on vault', 'Password: Send reset email', ...LOOK, 'Smart Search: Smart Search', ...DATA,
  'Reload from the cloud: Reload', '# Delete my account: Delete my account…', 'Your account is kept in Supabase Cloud.'];

export async function checkSettings(browser, origin) {
  await Promise.all([[guest, smallScreens], [account, vault]].map(async walks => {
    for (const walk of walks) await walk(browser, origin);
  }));
  console.log('Settings: every row for guests and accounts, the vault, wrong turns, keyboard and small phones passed');
}

async function until(isTrue, words) {
  for (let i = 0; i < 100; i += 1) {
    if (await isTrue()) return;
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  assert.fail(words);
}

/** Opens Settings on a made-up server. `server` can be changed on the way, for example to fail. */
async function open(browser, origin, screen, signedIn) {
  const errors = [];
  const server = { rows: new Map([[NOTES, [note('cloud', 'Cloud plan')]]]), fails: false, mail: 'sent', mails: [], pulls: [], signouts: [], vaults: 0 };
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true, ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  let session = signedIn;
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/auth') {
      const { action, scope } = request.postDataJSON();
      if (action === 'signout') {
        session = false;
        server.signouts.push(scope || 'global');
        return json({ ok: true, confirmed: true });
      }
      return session ? json({ ok: true, access_token: 't', expires_at: Date.now() / 1000 + 3600,
        user: { id: uid, email: 'ann@example.invalid', user_metadata: { username: 'ann' } } }) : json({}, 401);
    }
    if (url.pathname === '/api/search-model')
      return json({ state: 'on', model: 'gte-base-1', codes: Buffer.alloc(request.postDataJSON().texts.length * 768, 1).toString('base64') });
    if (url.hostname !== 'mock.supabase.co') return json({ available: false });
    if (url.pathname === '/auth/v1/recover') {
      server.mails.push(request.postDataJSON().email);
      return server.mail === 'sent' ? json({}) : json({ msg: server.mail }, 429);
    }
    if (url.pathname.endsWith('/rpc/account_device_key')) return json(Buffer.alloc(32, 5).toString('base64'));
    if (url.pathname.endsWith('/rpc/enable_workspace_vault')) {
      const { ring, payloads } = request.postDataJSON();
      server.vaults += 1;
      server.rows = new Map(Object.entries({ e2ee_keyring_v1: ring, ...payloads }));
      return route.fulfill({ status: 204 });
    }
    if (url.pathname.includes('/rpc/smart_search_'))
      return json(url.pathname.endsWith('codes') ? [] : server.rows.has('e2ee_keyring_v1') ? 'vault' : 'on');
    if (url.pathname.endsWith('/playground_kv')) {
      if (server.fails) return json({ message: 'no service' }, 503);
      if (request.method() !== 'GET') {
        for (const { key, value } of request.postDataJSON()) server.rows.set(key, value);
        return route.fulfill({ status: 201 });
      }
      server.pulls.push(url.searchParams.has('updated_at') ? 'news' : 'everything');
      return json([...server.rows].map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() })));
    }
    return json(request.postDataJSON()?.action === 'count' ? 0 : { items: [], avatars: {}, notices: [] });
  });
  await context.addInitScript(saved => {
    try {
      if (localStorage.getItem('settings-walk')) return;
      for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
    } catch {
      // A blank page has no storage to save to.
    }
  }, { 'settings-walk': 'saved', karthik_playground_seed10_v1: 'done', 'karthik_pg_cat_sweep_v2::guest': '1',
    ...(!signedIn && Object.fromEntries(Object.entries(GUEST).map(([key, value]) => [key, JSON.stringify(value)]))) });
  const page = await context.newPage();
  await page.goto(`${origin}/#settings`);
  await page.getByText(signedIn ? '@ann' : 'Guest session', { exact: true }).waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  const row = name => page.getByRole('group', { name, exact: true });
  const hasKeyboard = part => until(() => part.evaluate(one => one === document.activeElement), `the keyboard is on ${part}`);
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
    /** The whole page in short: a line for each row, with the names of what can be pressed or typed in. */
    rows: () => page.locator('.settings').evaluate(settings => {
      const nameOf = one => one.getAttribute('aria-label') ??
        [...(one.labels?.[0] ?? one).querySelectorAll('*'), one.labels?.[0] ?? one].flatMap(part => [...part.childNodes])
          .filter(part => part.nodeType === 3 && !part.parentElement.closest('.sr-only')).map(part => part.data.trim()).join('');
      const seen = (inside, what) => [...inside.querySelectorAll(what)].filter(one => !one.closest('dialog'));
      return seen(settings, 'h2, h3, .settings-foot').map(name => {
        const all = name.closest('.settings-who, .settings-row, .delete-account') ?? name;
        const controls = seen(all, 'button, a, input, select').map(nameOf);
        return (name.matches('h2') ? '# ' : '') + [name.innerText.trim().replace(/guest_\w+/, 'guest_…'), controls.join(', ')].filter(Boolean).join(': ');
      });
    }),
    async done() {
      assert.deepEqual(errors, [], 'no page error');
      await context.close();
    }
  };
}

async function guest(browser, origin) {
  const { page, button, press, row, rows, says, toast, stored, hasKeyboard, done } = await open(browser, origin, DESKTOP, false);
  assert.deepEqual(await rows(), GUEST_ROWS, 'every row of a guest');
  assert.equal(await page.title(), 'Settings · Productivity Hub');
  const body = page.locator('body');
  const look = async (attribute, value) => until(async () => await body.getAttribute(attribute) === value, `${attribute} is ${value}`);

  // Light, dark, and what the device says.
  await press('Dark');
  await look('data-active-mode', 'dark');
  await press('Match device');
  await look('data-active-mode', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await look('data-active-mode', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // Resting on a look shows the app in it, and the words say that nothing is chosen yet.
  const sample = name => page.locator('.look').filter({ hasText: name });
  const places = await page.locator('.look').evaluateAll(all => all.map(one => Math.round(one.getBoundingClientRect().top)));
  assert.deepEqual(places.map(top => places.indexOf(top)), [0, 0, 0, 3, 3, 3], 'six looks in two full rows');
  await sample('Lavender Dusk').hover();
  await page.getByText('This is Lavender Dusk. Press it to keep it.').waitFor();
  await look('data-theme-palette', 'lavender');
  await page.getByRole('heading', { name: 'Focus Timer' }).hover();
  await page.getByText('Rest the mouse on one to try it. Press it to keep it.').waitFor();
  await look('data-theme-palette', 'velvet');
  await sample('Matcha Sage').click();
  await page.mouse.move(640, 5);
  await look('data-theme-palette', 'matcha');

  // How much snow is only a question while it snows.
  const toggle = name => page.getByRole('switch', { name, exact: true });
  const amount = page.getByLabel('How much snow');
  assert.equal(await amount.count(), 0);
  await toggle('Snow').click();
  assert.deepEqual(await amount.locator('option').allInnerTexts(), ['Gentle', 'Balanced', 'Cozy flurry']);
  await amount.selectOption('Cozy flurry');
  await page.getByLabel('Voice dictation language').selectOption('German (DE)');
  await page.waitForTimeout(700);
  await page.reload();
  await look('data-theme-palette', 'matcha');
  await until(async () => await amount.inputValue() === 'blizzard', 'the amount of snow is kept');
  assert.equal(await page.getByLabel('Voice dictation language').inputValue(), 'de-DE');
  await toggle('Snow').click();
  await amount.waitFor({ state: 'detached' });

  // The timer has the same lengths and switches. A field that was emptied does not fill itself in between.
  const minutes = row('Minutes').getByLabel('Focus');
  await minutes.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  assert.equal(await minutes.inputValue(), '');
  await page.keyboard.type('30');
  await row('Minutes').getByLabel('Long break').fill('20');
  await toggle('Chime').click();
  await toggle('Start the next round by itself').click();
  await page.goto(`${origin}/#pomodoro`);
  await page.locator('#timerDisplay').getByText('30:00').waitFor();
  await press('Timer settings');
  assert.deepEqual(await page.locator('.timer-options').evaluate(options => [
    ...[...options.querySelectorAll('input')].map(field => field.value),
    ...[...options.querySelectorAll('[role=switch]')].map(one => one.getAttribute('aria-checked'))
  ]), ['30', '5', '20', 'false', 'true'], 'the timer page has what was set in Settings');
  await page.goto(`${origin}/#settings`);

  // Five kinds of files, and the one to read again has everything in it.
  for (const [kind, ending] of [['PDF', 'pdf'], ['Word', 'docx'], ['CSV', 'csv'], ['Markdown', 'md'], ['JSON', 'json']]) {
    const [file] = await Promise.all([page.waitForEvent('download'), press(`Download everything as ${kind}`)]);
    assert.match(file.suggestedFilename(), new RegExp(`^productivity-hub-\\d{4}-\\d\\d-\\d\\d\\.${ending}$`));
    await toast(`Downloaded ${file.suggestedFilename()}`);
    if (kind === 'JSON') assert.match(await readFile(await file.path(), 'utf8'), /Garden plan[^]*Water the plants|Water the plants[^]*Garden plan/);
  }
  await press('Clear');
  await button('Cleared').waitFor();
  assert.equal(await stored(SUMMARY), null, 'the old summary is gone');

  // Clearing is asked about. Only the answer deletes, and only what the words say.
  await press('Clear data');
  await press('Keep them');
  await hasKeyboard(button('Clear data'));
  assert.equal((await stored(NOTES)).length, 1);
  await press('Clear data');
  await page.getByRole('group', { name: 'This cannot be undone.' }).getByRole('button', { name: 'Delete reminders and notes' }).click();
  await toast('Your reminders and notes here are deleted');
  await hasKeyboard(button('Clear data'));
  await until(async () => await minutes.inputValue() === '25', 'the timer is set back');
  for (const [key, title] of [[NOTES, 'Garden plan'], [REMINDERS, 'Water the plants']])
    assert(!JSON.stringify(await stored(key)).includes(title), `${title} is deleted`);
  for (const [key, title] of [[NOTES_BIN, 'Old note'], [REMINDERS_BIN, 'Old reminder']])
    assert(JSON.stringify(await stored(key)).includes(title), `${title} stays in the Recycle Bin, as the words say`);

  // The side bar has a button with the same words.
  await page.locator('.settings').getByRole('button', { name: 'Sign in or sign up' }).click();
  await page.getByRole('dialog', { name: 'Welcome back' }).waitFor();
  await done();
}

async function account(browser, origin) {
  const { page, server, button, press, row, rows, says, toast, isRed, hasKeyboard, done } = await open(browser, origin, DESKTOP, true);
  await page.getByRole('switch', { name: 'Smart Search', checked: true }).waitFor();
  await says('Sync', /^Last synced at/);
  await button('Turn on vault').waitFor();
  assert.deepEqual(await rows(), ACCOUNT_ROWS, 'every row of an account');

  // A sync that fails says so, and offers to try again. So does loading everything again.
  server.fails = true;
  await press('Sync now');
  await press('Retry sync');
  await button('Retry sync').waitFor();
  assert.equal(await row('Sync').locator('.is-late').count(), 1, 'the reason has the colour of something that waits');
  await press('Reload');
  await press('Yes, reload');
  await says('Reload from the cloud', 'Loading did not work. Please try again in a moment.');
  assert.equal(await page.locator('.said-words').getByText('Everything is loaded again').count(), 0, 'it never says that it worked');
  server.fails = false;
  await press('Retry sync');
  await says('Sync', /^Last synced at/);

  // Reloading asks for everything, not only for the news, and what another device wrote is there.
  server.rows.set(NOTES, [{ ...note('phone', 'Written on the phone'), updatedAt: Date.now() }]);
  server.pulls = [];
  await press('Reload');
  await press('Not now');
  await hasKeyboard(button('Reload'));
  assert.deepEqual(server.pulls, [], 'nothing is loaded before the yes');
  await press('Reload');
  await press('Yes, reload');
  await toast('Everything is loaded again');
  assert(server.pulls.includes('everything'), `it asked for ${server.pulls}`);
  assert.equal(await row('Reload from the cloud').locator('.is-wrong').count(), 0, 'the old error is gone');
  await page.goto(`${origin}/#notes`);
  await page.getByText('Written on the phone').first().waitFor();
  await page.goto(`${origin}/#settings`);

  // The mail to reset the password. What went wrong stands where the explanation was, so nothing moves.
  const height = () => row('Password').evaluate(one => one.getBoundingClientRect().height);
  const before = await height();
  server.mail = 'Please wait a minute before you ask again.';
  await press('Send reset email');
  await says('Password', server.mail);
  await isRed(row('Password').getByText(server.mail));
  assert.equal(await height(), before, 'an error moves nothing');
  server.mail = 'sent';
  await press('Send reset email');
  await says('Password', 'Reset link sent to ann@example.invalid');
  assert.deepEqual(server.mails, ['ann@example.invalid', 'ann@example.invalid']);

  // A file that is no picture is refused without moving the pictures below.
  await press('Change profile picture');
  const pictures = page.locator('.picture-grid');
  const top = (await pictures.boundingBox()).y;
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('no picture') });
  await isRed(page.getByRole('alert').getByText('Choose a readable JPG, PNG or WebP up to 10 MB.'));
  assert.equal((await pictures.boundingBox()).y, top, 'the pictures stay where they are');
  await press('Close');

  // Signing out everywhere tells the server so, and leaves for Home.
  await press('Sign out everywhere');
  await page.getByRole('list', { name: 'Today', exact: true }).waitFor({ state: 'attached' });
  await until(() => server.signouts.length, 'the server is told');
  assert.deepEqual(server.signouts, ['global']);
  await done();
}

/** Turning the vault on is the one place where a lost sentence can cost somebody all of their notes. */
async function vault(browser, origin) {
  const { page, server, button, press, says, isRed, hasKeyboard, done } = await open(browser, origin, DESKTOP, true);
  const step = number => page.locator('.vault-setup > p').first().getByText(`Step ${number} of 2.`);
  const toKey = async () => {
    await press('Turn on vault');
    for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
    await page.keyboard.press('Enter');
    await step(2).waitFor();
  };
  await press('Turn on vault');
  await step(1).waitFor();
  await hasKeyboard(page.locator('.vault-setup > p').first());
  await page.getByText('Save your recovery key. Losing both means losing access to encrypted records.').waitFor();
  await page.getByText('With the vault on, Smart Search works only on this device.').waitFor();
  const next = button('Continue to recovery key');
  const place = (await next.boundingBox()).y;
  const wrong = async words => {
    await isRed(page.getByRole('alert').getByText(words));
    assert.equal((await next.boundingBox()).y, place, 'an error moves nothing');
  };
  await page.getByLabel('New vault passphrase').fill('short');
  await page.getByLabel('Confirm vault passphrase').fill('short');
  await next.click();
  await wrong('Vault passphrase must be at least 10 characters.');
  await page.getByLabel('New vault passphrase').fill(PASSPHRASE);
  await next.click();
  await wrong('Passphrases do not match.');
  await press('Cancel');
  await hasKeyboard(button('Turn on vault'));

  // Cancel in the second step throws the key away. The next one is another key, and nothing was encrypted.
  await toKey();
  const key = page.getByLabel('Generated recovery key');
  const thrownAway = await key.innerText();
  assert.match(thrownAway, /^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
  await press('Cancel');
  await key.waitFor({ state: 'detached' });
  await toKey();
  const kept = await key.innerText();
  assert.notEqual(kept, thrownAway);
  assert.equal(server.vaults, 0);
  assert.equal(await button('Encrypt my workspace now').isDisabled(), true, 'first the key has to be saved');
  const [file] = await Promise.all([page.waitForEvent('download'), press('Download .txt')]);
  assert.equal(file.suggestedFilename(), 'productivity-hub-recovery-key.txt');
  assert((await readFile(await file.path(), 'utf8')).includes(`Recovery key: ${kept}`), 'the file has the key that is shown');
  await page.getByText('I saved my recovery key somewhere safe.').click();
  await press('Encrypt my workspace now');
  await says('Private vault · On', 'End-to-end encryption is now active for your private cloud sync.');
  await button('Lock vault').waitFor();
  assert.equal(await page.getByText(kept).count(), 0, 'the key is gone from the page');
  assert(!JSON.stringify([...server.rows]).includes('Cloud plan'), 'the server cannot read the notes any more');

  // The key that was shown really opens the vault again.
  await press('Lock vault');
  await page.getByText('Unlock your private vault').waitFor();
  await press('Forgot it? Use the recovery key');
  await page.getByLabel('Recovery key').fill(kept);
  await press('Unlock with recovery key');
  await button('Lock vault').waitFor();
  await done();
}

/** In the page: every word that is broken in two, everything that lies over something else, and what a finger would miss. */
function readable() {
  const found = [];
  const visible = one => one.checkVisibility({ visibilityProperty: true }) && !one.closest('.sr-only, .look-sample');
  const label = one => (one.innerText || one.ariaLabel || one.tagName).trim().slice(0, 40);
  const text = document.createTreeWalker(document.querySelector('.settings'), NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) {
    if (!visible(node.parentElement) || node.parentElement.closest('select')) continue;
    // A recovery key may break, but only between its groups.
    for (const { 0: word, index } of node.data.matchAll(node.parentElement.matches('.vault-key') ? /\w+/g : /\S+/g)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
      const { left, right } = range.getBoundingClientRect();
      if (lines.size > 1) found.push(`"${word}" is broken`);
      if (left < 0 || right > innerWidth + 0.5) found.push(`"${word}" is cut off`);
    }
  }
  for (const line of document.querySelectorAll('.settings-line, .settings-who')) {
    const parts = [...line.children].map(one => [one, one.getBoundingClientRect()]);
    for (const [one, a] of parts) for (const [other, b] of parts)
      if (one !== other && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) found.push(`"${label(one)}" lies over "${label(other)}"`);
  }
  // What can be pressed has 40 points in height for a finger. A link inside a sentence is as high as its line.
  for (const one of document.querySelectorAll('.settings :is(button, select, input)')) {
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
  // The Tab key follows the eye: down the page, and from left to right.
  const stops = [...document.querySelectorAll('.settings :is(button, a, select, input:not([type=radio]))')].filter(visible).map(one => [one, one.getBoundingClientRect()]);
  for (let i = 1; i < stops.length; i += 1) {
    const [[one, a], [other, b]] = [stops[i - 1], stops[i]];
    if (b.bottom <= a.top || (b.top < a.bottom && b.right <= a.left)) found.push(`Tab goes back from "${label(one)}" to "${label(other)}"`);
  }
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page can be moved sideways');
  return found;
}

async function smallScreens(browser, origin) {
  for (const [width, signedIn] of [[320, false], [320, true], [375, true], [680, true], [820, false]]) {
    const { page, button, press, done } = await open(browser, origin,
      { viewport: { width, height: 700 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }, signedIn);
    const isReadable = async when => assert.deepEqual(await page.evaluate(readable), [], `${width} points wide, ${when}`);
    if (!signedIn) {
      await isReadable('as a guest');
      await press('Clear data');
      await isReadable('while it asks about clearing');
      assert.equal(await page.getByText('Rest the mouse on one').isVisible(), false, 'no words about a mouse without one');
    } else {
      await button('Turn on vault').waitFor();
      await isReadable('with an account');
      await press('Reload');
      await press('Delete my account…');
      await press('Turn on vault');
      await page.getByRole('switch', { name: 'Snow' }).click();
      await page.getByLabel('New vault passphrase').fill('short');
      await page.getByLabel('Confirm vault passphrase').fill('short');
      await press('Continue to recovery key');
      await page.getByRole('alert').waitFor();
      await isReadable('with everything open');
      for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
      await press('Continue to recovery key');
      await page.getByLabel('Generated recovery key').waitFor();
      await isReadable('with the recovery key');
    }
    await done();
  }
}
