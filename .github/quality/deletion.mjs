import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readDevice } from './storage.mjs';

// Deletes synthetic accounts through the real screens. The mock server follows the same
// rules as supabase/delete-account.sql, which has its own database tests.
const NOTES = 'karthik_playground_notes_v1';
const ids = { ann: '00000000-0000-4000-8000-0000000000a1', ben: '00000000-0000-4000-8000-0000000000b2' };
const note = title => [{ id: title, title, html: `<p>${title}</p>`, createdAt: 1, updatedAt: 2 }];
const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const until = async (check, what) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  assert.fail('Timed out: ' + what);
};

/** The service that every device talks to. */
function createServer(providers) {
  const server = { users: new Map(), sessions: new Map(), deletions: [], mode: 'normal', uploads: true, chosen: 'ann' };
  for (const [name, id] of Object.entries(ids)) {
    server.users.set(id, { name, rows: new Map([[NOTES, { value: note(`Words of ${name}`), at: new Date().toISOString() }]]) });
  }
  server.start = uid => {
    const id = 'session-' + server.sessions.size;
    server.sessions.set(id, { uid, fresh: true });
    return id;
  };
  server.alive = id => server.users.has(server.sessions.get(id)?.uid);
  server.answer = id => {
    const { uid } = server.sessions.get(id);
    const { name } = server.users.get(uid);
    return { ok: true, expires_at: Date.now() / 1000 + 3600,
      access_token: ['e30', part({ sub: uid, session_id: id, app_metadata: { providers } }), 'x'].join('.'),
      user: { id: uid, email: name + '@example.invalid', user_metadata: { username: name } } };
  };
  return server;
}

async function openDevice(browser, origin, server, signedInAs) {
  const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: true });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  const device = { context, errors, cookie: signedInAs ? server.start(ids[signedInAs]) : null };
  if (device.cookie) server.sessions.get(device.cookie).fresh = false;
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/auth') {
      const { action, email, password } = request.postDataJSON();
      if (action === 'signout') { device.cookie = null; return json({ ok: true, confirmed: true }); }
      if (action === 'signin') {
        if (server.mode === 'no-sign-in') return route.abort();
        const found = [...server.users].find(([, { name }]) => name + '@example.invalid' === email);
        if (!found || password !== 'synthetic-password') return json({ error: 'Invalid login credentials' }, 400);
        device.cookie = server.start(found[0]);
      } else if (!device.cookie || !server.alive(device.cookie)) { device.cookie = null; return json({}, 401); }
      return json(server.answer(device.cookie));
    }
    if (url.pathname === '/api/auth-oauth') {
      if (request.postDataJSON().action === 'start') {
        const answer = server.chosen ? 'code=x&oauth_state=y' : 'error=access_denied';
        return json({ ok: true, authorizeUrl: `${origin}/auth/callback?${answer}` });
      }
      device.cookie = server.start(ids[server.chosen]);
      return json(server.answer(device.cookie));
    }
    if (url.pathname === '/api/search-model') {
      const codes = Buffer.alloc(request.postDataJSON().texts.length * 768, 1).toString('base64');
      return json({ state: 'on', model: 'gte-base-1', codes });
    }
    if (url.hostname !== 'mock.supabase.co') return json({ available: false });
    const token = JSON.parse(Buffer.from((request.headers().authorization ?? '').split('.')[1] ?? 'e30', 'base64url'));
    const user = server.users.get(token.sub);
    if (url.pathname === '/auth/v1/user') return user ? json({ id: token.sub }) : json({ code: 'user_not_found' }, 403);
    if (url.pathname.includes('/rpc/smart_search_')) return json(url.pathname.endsWith('codes') ? [] : 'on');
    if (url.pathname.endsWith('/rpc/account_device_key'))
      return user ? json(Buffer.alloc(32, 5).toString('base64')) : json({ code: 'P0001', message: 'account_unavailable' }, 400);
    if (url.pathname.endsWith('/rpc/delete_my_account')) {
      assert.equal(request.postData(), '{}', 'the request named an account');
      server.deletions.push(token.sub);
      if (server.mode === 'refuse') return json({ code: '57014', message: 'canceling statement' }, 500);
      if (user && !server.sessions.get(token.session_id)?.fresh) return json({ code: 'P0001', message: 'fresh_sign_in_required' }, 400);
      if (server.mode === 'never-arrives') return route.abort();
      server.users.delete(token.sub);
      return server.mode === 'reply-lost' ? route.abort() : json(true);
    }
    if (url.pathname.endsWith('/playground_kv')) {
      if (request.method() === 'GET') {
        const since = url.searchParams.get('updated_at')?.slice(3);
        return json([...user?.rows ?? []].filter(([, row]) => !since || row.at > since)
          .map(([key, row]) => ({ key, value: row.value, updated_at: row.at })));
      }
      if (!server.uploads) return route.abort();
      if (!user) return json({ code: '23503', message: 'violates foreign key constraint' }, 409);
      for (const { key, value } of request.postDataJSON()) user.rows.set(key, { value, at: new Date().toISOString() });
      return route.fulfill({ status: 201 });
    }
    if (!user) return json({ code: 'P0001', message: 'verified_account_required' }, 400);
    return json(request.postDataJSON()?.action === 'count' ? 0 : { items: [], avatars: {}, notices: [] });
  });
  device.open = async view => {
    const page = await context.newPage();
    await page.goto(`${origin}/#${view}`);
    await page.locator('.ws-shell, .vault-unlock-card, .gate [role=alert]').first().waitFor();
    return page;
  };
  return device;
}

const panel = page => page.getByRole('region', { name: 'Delete my account' });
const press = (page, name) => panel(page).getByRole('button', { name, exact: true }).click();
const fits = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page is too wide');
const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await panel(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
async function confirmWithPassword(page) {
  await press(page, 'Delete my account…');
  await press(page, 'Continue');
  await panel(page).getByLabel('Password for ann@example.invalid').fill('synthetic-password');
  await press(page, 'Confirm it is me');
  await panel(page).getByLabel('To delete this account').waitFor();
}
async function deleteForever(page, name = 'ann') {
  await panel(page).getByLabel('To delete this account').fill(name);
  await press(page, 'Delete forever');
}
const profile = page => page.locator('.settings-who');
const isGuest = page => page.getByText('Guest session', { exact: true }).waitFor();
const deleted = page => page.getByText('Your account was deleted, together with everything in it.').waitFor();
const closedHere = page => page.getByText('This account was deleted, so it was closed on this device.').waitFor();
async function nothingLeft(page) {
  await page.waitForTimeout(400); // Give anything that would write late the chance to do so.
  const lines = (await page.evaluate(readDevice)).split('\n');
  const found = lines.filter(line => line.includes(ids.ann) || line.startsWith('karthik_playground_look_v1'));
  assert.deepEqual(found.map(line => line.slice(0, 90)), [], 'the account left something on the device');
}

/** Every refusal on the way, then a deletion with a second tab, unsent work and guest work. */
async function withPassword(browser, origin) {
  const server = createServer(['email']);
  const device = await openDevice(browser, origin, server, null);
  let page = await device.open('home');
  await page.evaluate(([key, notes]) => {
    localStorage.setItem(key, JSON.stringify(notes));
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('karthik_pg_cat_sweep_v2::guest', '1');
  }, [NOTES, note('Guest words')]);
  await page.close();
  device.cookie = server.start(ids.ann);
  server.sessions.get(device.cookie).fresh = false;

  // Smart search has read this account's notes, so its codes have to go too.
  page = await device.open('home');
  await until(async () => (await page.evaluate(readDevice)).includes('karthik_pg_search_codes_v1:'), 'the notes are read for search');
  await page.close();

  page = await device.open('settings');
  await press(page, 'Delete my account…');
  for (const promise of ['cannot be undone', 'disappear for everyone', 'stay there, without a link to you'])
    await panel(page).getByText(promise).waitFor();
  assert.equal(await panel(page).getByRole('button', { name: 'Delete forever' }).count(), 0);
  const [download] = await Promise.all([page.waitForEvent('download'), press(page, 'Download backup (.json)')]);
  assert.match(await readFile(await download.path(), 'utf8'), /Words of ann/);
  await panel(page).getByText(`Downloaded ${download.suggestedFilename()}. Check that you can open it.`).waitFor();
  await shot(page, 'delete-1-desktop');
  await press(page, 'Continue');
  assert.equal(await panel(page).getByRole('button', { name: /Google|Microsoft/ }).count(), 0);
  await panel(page).getByLabel('Password for').fill('wrong');
  await press(page, 'Confirm it is me');
  await panel(page).getByText('Invalid login credentials').waitFor();
  server.mode = 'no-sign-in';
  await press(page, 'Confirm it is me');
  await panel(page).getByText('Could not reach your account. Nothing was deleted. Check your connection and try again.').waitFor();
  server.mode = 'normal';
  await press(page, 'Cancel');
  await profile(page).getByText('@ann').waitFor();

  await confirmWithPassword(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await fits(page);
  await shot(page, 'delete-3-phone');
  await page.setViewportSize({ width: 1280, height: 850 });
  await deleteForever(page, 'someone');
  await panel(page).getByText('That does not match your username').waitFor();
  assert.deepEqual(server.deletions, [], 'something was sent before the username matched');

  // The server refuses, then the connection drops before the request arrives.
  server.mode = 'refuse';
  await deleteForever(page);
  await panel(page).getByText('could not be deleted. Nothing was deleted').waitFor();
  server.mode = 'never-arrives';
  await deleteForever(page);
  await panel(page).getByText('may or may not be deleted').waitFor();
  assert(server.users.has(ids.ann));
  // The sign-in became too old. It asks again instead of failing.
  server.mode = 'normal';
  server.sessions.forEach(session => { session.fresh = false; });
  await deleteForever(page);
  await panel(page).getByText('more than 10 minutes').waitFor();
  await panel(page).getByLabel('Password for').fill('synthetic-password');
  await press(page, 'Confirm it is me');

  // A second tab has work that was never uploaded.
  const other = await device.open('notes');
  server.uploads = false;
  const editor = other.locator('.ProseMirror[contenteditable=true]');
  const edit = other.getByRole('button', { name: 'Edit Note' }).first();
  if (!await editor.isVisible()) await other.getByText('Words of ann').first().click();
  await editor.or(edit).first().waitFor();
  if (await edit.isVisible()) await edit.click();
  await editor.click();
  await other.keyboard.type(' unsentwords');
  await until(async () => (await other.evaluate(readDevice)).includes('karthik_pg_sealed_v1::' + ids.ann), 'unsent work is saved');
  let asked = 0;
  for (const tab of [page, other]) tab.on('dialog', dialog => { asked++; void dialog.accept(); });
  await deleteForever(page, '@Ann');
  await deleted(page);
  await isGuest(page);
  await closedHere(other);
  await other.getByText('Guest words').first().waitFor();
  assert.equal(await other.getByText('unsentwords').count(), 0);
  assert.equal(asked, 0, 'it asked about saving work that no longer has an account');
  assert.equal(await other.getByText(/not uploaded yet|before its latest changes/).count(), 0);
  assert.equal(device.cookie, null, 'the sign-in cookie is still there');
  assert(!server.users.has(ids.ann) && server.users.has(ids.ben));
  await nothingLeft(page);
  const guest = await page.evaluate(readDevice);
  assert.match(guest, /Guest words/);
  assert.match(guest, /karthik_pg_cat_sweep_v2::guest/);
  assert(!guest.includes('unsentwords'));
  await page.reload();
  await isGuest(page);
  return device;
}

async function withGoogle(browser, origin) {
  const server = createServer(['google']);
  const device = await openDevice(browser, origin, server, 'ann');
  const page = await device.open('settings');
  const leave = async () => {
    await press(page, 'Delete my account…');
    await press(page, 'Continue');
    assert.equal(await panel(page).getByLabel('Password for').count(), 0, 'it asked for a password that does not exist');
    await press(page, 'Continue with Google');
  };
  server.chosen = null;
  await leave();
  await page.getByText('Sign-in was canceled. Nothing was deleted.').waitFor();
  await profile(page).getByText('@ann').waitFor();
  // That used up the reason for leaving. Opening the app again must not continue it.
  await page.goto('about:blank');
  await page.goto(origin + '/#settings');
  await panel(page).getByRole('button', { name: 'Delete my account…' }).waitFor();

  server.chosen = 'ben';
  await leave();
  await page.getByText('You signed in with a different account, so you were signed out. Nothing was deleted.').waitFor();
  await isGuest(page);
  assert.equal(await page.getByText('@ben').count(), 0);
  assert.equal(server.users.size, 2);
  assert.deepEqual(server.deletions, []);

  device.cookie = server.start(ids.ann);
  server.chosen = 'ann';
  await page.reload();
  // Back from Google the last step is on the screen, far down a long page, and the next key goes into its field.
  for (const [width, height] of [[375, 667], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await leave();
    const field = panel(page).getByLabel('To delete this account');
    await field.waitFor();
    await profile(page).getByText('@ann').waitFor();
    await page.waitForTimeout(400);
    const place = await field.evaluate(one => {
      const { left, width, top, height } = one.getBoundingClientRect();
      return { top, hasKeyboard: document.activeElement === one, isSeen: document.elementFromPoint(left + width / 2, top + height / 2) === one };
    });
    assert(place.hasKeyboard && place.isSeen, `The last step at ${width} x ${height}: ${JSON.stringify(place)}`);
    if (width === 375) await press(page, 'Cancel');
  }
  assert.deepEqual(server.deletions, [], 'returning from Google deleted something');
  // Waiting too long after returning is explained, and signing in once more continues.
  server.sessions.forEach(session => { session.fresh = false; });
  await deleteForever(page);
  await panel(page).getByText('more than 10 minutes').waitFor();
  assert(server.users.has(ids.ann));
  await press(page, 'Continue with Google');
  await deleteForever(page);
  await deleted(page);
  assert.deepEqual(server.deletions, [ids.ann, ids.ann]);
  assert(server.users.has(ids.ben));
  await nothingLeft(page);
  return device;
}

/** Other devices find out by themselves, and a lost reply does not hide a finished deletion. */
async function onOtherDevices(browser, origin) {
  const server = createServer(['email']);
  const devices = await Promise.all([1, 2, 3, 4].map(() => openDevice(browser, origin, server, 'ann')));
  const [page, idle, typing, closing] = await Promise.all(devices.map(device => device.open('settings')));
  // The last device is closed with an unsent change and opened again after the deletion.
  server.uploads = false;
  await closing.getByRole('switch', { name: 'Chime' }).click();
  await until(async () => (await closing.evaluate(readDevice)).includes('karthik_pg_sealed_v1::' + ids.ann), 'unsent work is saved');
  await closing.close();
  server.uploads = true;
  await confirmWithPassword(page);
  server.mode = 'reply-lost';
  await deleteForever(page);
  await deleted(page);
  await idle.evaluate(() => window.dispatchEvent(new Event('focus')));
  // This one saves a setting instead, which the server can no longer accept.
  await typing.evaluate(() => { window.dispatchEvent(new Event('blur')); });
  await typing.getByRole('switch', { name: 'Chime' }).click();
  for (const [device, tab] of [[devices[1], idle], [devices[2], typing]]) {
    await closedHere(tab);
    await isGuest(tab);
    await nothingLeft(tab);
    assert.equal(device.cookie, null);
    devices[0].errors.push(...device.errors);
    await device.context.close();
  }
  // The server only says that the session ended, so this device cannot promise the change is safe.
  const reopened = await devices[3].open('home');
  await reopened.getByText('If that account was deleted, they can no longer be opened').waitFor();
  assert.equal(await reopened.getByText('@ann').count(), 0);
  devices[0].errors.push(...devices[3].errors);
  await devices[3].context.close();
  return devices[0];
}

/** Someone who lost their vault passphrase can still delete the account. */
async function withLockedVault(browser, origin) {
  const server = createServer(['email', 'google']);
  const slot = { salt: 'A'.repeat(24), iterations: 600000, iv: 'A'.repeat(16), wrappedKey: 'A'.repeat(64) };
  server.users.get(ids.ann).rows = new Map([['e2ee_keyring_v1', { at: new Date().toISOString(),
    value: { __e2ee_keyring: 1, kid: 'demo', createdAt: 1, passphrase: slot, recovery: slot } }]]);
  const device = await openDevice(browser, origin, server, 'ann');
  const page = await device.open('home');
  await page.getByText('Unlock your private vault').waitFor();
  await page.setViewportSize({ width: 360, height: 740 });
  await press(page, 'Delete my account…');
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'H2', 'the keyboard position was lost');
  // The top and the bottom of the form can both be reached.
  await page.locator('.vault-unlock-card').evaluate(card => { card.scrollTop = 0; });
  assert((await page.locator('#vaultUnlockTitle').boundingBox()).y >= 0, 'the top is cut off');
  await page.locator('.vault-unlock-card').evaluate(card => { card.scrollTop = card.scrollHeight; });
  const keep = await panel(page).getByRole('button', { name: 'Keep my account' }).boundingBox();
  assert(keep.y + keep.height <= 740, 'the buttons cannot be reached');
  await panel(page).getByText('a backup is not possible here').waitFor();
  assert.equal(await panel(page).getByRole('button', { name: /backup/i }).count(), 0);
  await fits(page);
  await shot(page, 'delete-vault-phone');
  await press(page, 'Keep my account');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Delete my account…');
  // Leaving to Google and canceling there is explained on this screen too.
  await press(page, 'Delete my account…');
  await press(page, 'Continue');
  server.chosen = null;
  await press(page, 'Continue with Google');
  const reason = page.getByText('Sign-in was canceled. Nothing was deleted.');
  await reason.waitFor();
  await page.getByText('Unlock your private vault').waitFor();
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await reason.waitFor({ state: 'detached' });
  await confirmWithPassword(page);
  await deleteForever(page);
  await deleted(page);
  await nothingLeft(page);
  return device;
}

export async function checkDeletion(browser, origin) {
  const run = async (name, check) => {
    try {
      const { context, errors } = await check(browser, origin);
      await context.close();
      assert.deepEqual(errors, []);
    } catch (error) {
      error.message = `${name}: ${error.message}`;
      throw error;
    }
  };
  await Promise.all([run('password', withPassword), run('Google', withGoogle),
    run('other devices', onOtherDevices), run('vault', withLockedVault)]);
  console.log('Delete my account: password, Google, other tabs and devices, and a locked vault passed');
}
