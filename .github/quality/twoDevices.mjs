import assert from 'node:assert/strict';
import { answerRows, serverRows, signals } from './serverRows.mjs';

// One person is signed in on two devices and uses both at once. In the first two parts no signal gets through, so each
// device hears of the other only when it asks the server, once a minute, and until then it does not know what the
// other one saved. In the last part the database tells them.
// Nothing may get lost, nothing deleted may come back, and in the end both show the same.
// The person, the work and the server are made up.
const NOTES = 'karthik_playground_notes_v1';
const REMINDERS = 'karthik_playground_reminders_v1';
const BIN = { [REMINDERS]: 'karthik_playground_reminders_trash_v1', [NOTES]: 'karthik_playground_notes_trash_v1' };
const uid = '00000000-0000-4000-8000-0000000000b2';
const reminder = (id, title) => ({ id, title, tag: 'General', completed: false, createdAt: 1, updatedAt: 1,
  subReminders: [], schedule: null });
const note = (id, title, text) => ({ id, title, html: `<p>${text}</p>`, createdAt: 1, updatedAt: 1 });

async function until(check, what) {
  let seen;
  for (let i = 0; i < 80; i++) {
    if ((seen = await check()) === true) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail(`${what}. Seen instead: ${JSON.stringify(seen)}`);
}

/** Two browsers of their own, with one account on one server. */
async function openDevices(browser, origin, view, saved, person = uid) {
  const rows = serverRows(saved);
  const problems = [];
  let saves = 0;
  let downloads = 0;
  const open = async screen => {
    const network = { isOn: true };
    // On weak wifi the part that listens for signals can get lost. Here that happens once on every device.
    let isLost = false;
    const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', ...screen });
    context.setDefaultTimeout(8000);
    context.on('weberror', error => problems.push(error.error().message));
    await context.addInitScript(() => { try { localStorage.setItem('karthik_playground_seed10_v1', 'done'); } catch { /* A blank page. */ } });
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (!isLost && /\/otherDevices-[^/]*\.js$/.test(url.pathname)) {
        isLost = true;
        return route.abort('connectionreset');
      }
      if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
      if (!network.isOn) return route.abort();
      if (url.pathname === '/api/auth') return route.fulfill({ json: { ok: true, access_token: 't', expires_at: Date.now() / 1000 + 3600,
        user: { id: person, email: 'bea@example.invalid', user_metadata: { username: 'bea' } } } });
      if (url.pathname.endsWith('/rpc/account_device_key')) return route.fulfill({ json: Buffer.alloc(32, 7).toString('base64') });
      if (url.pathname.endsWith('/playground_kv')) {
        if (request.method() === 'GET') downloads += 1;
        else saves += 1;
        return answerRows(route, rows);
      }
      return route.fulfill({ json: url.hostname === 'mock.supabase.co' ? { items: [], avatars: {} } : { available: false } });
    });
    const device = {
      network, close: () => context.close(),
      async openPage() {
        device.page = await context.newPage();
        await device.page.goto(`${origin}/#${view}`);
        await device.page.locator('.ws-shell').waitFor();
      }
    };
    await device.openPage();
    return device;
  };
  const devices = [await open({ viewport: { width: 1280, height: 900 } }), await open({ viewport: { width: 390, height: 844 } })];
  const [computer, phone] = devices;
  /** Asks the server at once instead of within a minute. A page that is busy with the last answer does not ask again, so it is told until it does. */
  const look = async ({ page }) => {
    let isThere = false;
    const answer = page.waitForResponse(response => response.url().includes('/playground_kv') && response.request().method() === 'GET')
      .finally(() => { isThere = true; });
    while (!isThere) {
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await Promise.race([answer, new Promise(resolve => setTimeout(resolve, 200))]);
    }
  };
  const titles = key => (rows.get(key) ?? []).map(({ title, purged }) => (purged ? `${title} (gone)` : title)).sort();
  return {
    rows, computer, phone, look, problems, titles, count: () => ({ saves, downloads }),
    untilSaved: (key, list, bin, what) => until(() => {
      const now = [titles(key), titles(BIN[key])];
      return JSON.stringify(now) === JSON.stringify([[...list].sort(), [...bin].sort()]) || now;
    }, what),
    /** Both look a few times. After that, neither of them has anything left to send. */
    async untilQuiet(what) {
      for (const device of [computer, phone, computer, phone]) await look(device);
      await computer.page.waitForTimeout(400);
      const count = saves;
      for (const device of [computer, phone, computer, phone]) await look(device);
      await computer.page.waitForTimeout(400);
      assert.equal(saves, count, what);
    },
    async close() {
      assert.deepEqual(problems, []);
      for (const { close } of devices) await close();
    }
  };
}

async function checkReminders(browser, origin) {
  const world = await openDevices(browser, origin, 'reminder', {
    [REMINDERS]: ['Water the plants', 'Buy stamps', 'Pay rent'].map((title, i) => reminder('r' + i, title))
  });
  const { computer, phone, look } = world;
  const composer = ({ page }) => page.getByLabel('New primary reminder');
  const box = ({ page }, title) => page.getByLabel('Toggle reminder: ' + title, { exact: true });
  const add = async (device, title) => {
    await composer(device).fill(title);
    await composer(device).press('Enter');
    await box(device, title).waitFor();
  };
  for (const device of [computer, phone]) await box(device, 'Pay rent').waitFor();

  // A shopping list of two people. Neither device asks the server in between.
  const things = [];
  for (const thing of ['milk', 'bread', 'apples']) {
    for (const [device, who] of [[computer, 'Computer'], [phone, 'Phone']]) {
      await add(device, `${who} ${thing}`);
      things.push(`${who} ${thing}`);
      await until(() => world.titles(REMINDERS).includes(`${who} ${thing}`), 'A new reminder is saved');
    }
  }
  const start = ['Water the plants', 'Buy stamps', 'Pay rent'];
  await world.untilSaved(REMINDERS, [...start, ...things], [], 'Everything that two devices added is there');
  await look(computer);
  for (const device of [computer, phone]) for (const thing of things) await box(device, thing).waitFor();

  // Both in the same moment, and then both without a network.
  await Promise.all([composer(computer).fill('At once here'), composer(phone).fill('At once there')]);
  await Promise.all([composer(computer).press('Enter'), composer(phone).press('Enter')]);
  things.push('At once here', 'At once there');
  await world.untilSaved(REMINDERS, [...start, ...things], [], 'Two changes of the same moment are both there');
  for (const { network } of [computer, phone]) network.isOn = false;
  await add(computer, 'Tunnel here');
  await add(phone, 'Tunnel there');
  things.push('Tunnel here', 'Tunnel there');
  for (const { network } of [computer, phone]) network.isOn = true;
  await Promise.all([look(computer), look(phone)]);
  await world.untilSaved(REMINDERS, [...start, ...things], [], 'What two devices did without a network is all there');
  console.log('Two devices of one account add things at the same time, with and without a network, and nothing is lost');

  // One deletes something, and the other one goes on without knowing that.
  await computer.page.getByLabel('Delete reminder: Buy stamps').click();
  await until(() => world.titles(BIN[REMINDERS]).includes('Buy stamps'), 'A deleted reminder is in the bin');
  await add(phone, 'After the deletion');
  things.push('After the deletion');
  await world.untilSaved(REMINDERS, ['Water the plants', 'Pay rent', ...things], ['Buy stamps'], 'A deletion stays when the other device saves next');
  await computer.page.getByRole('button', { name: 'More', exact: true }).click();
  await computer.page.locator('.menu').getByRole('button', { name: /^Recycle Bin/ }).click();
  const old = computer.page.locator('.recycle-item').filter({ hasText: 'Buy stamps' });
  await old.getByRole('button', { name: 'Delete permanently: Buy stamps' }).click();
  await old.getByRole('button', { name: 'Delete permanently', exact: true }).click();
  await until(() => world.titles(BIN[REMINDERS]).includes('Buy stamps (gone)'), 'It is gone for good');
  await add(phone, 'Last one');
  things.push('Last one');
  await world.untilSaved(REMINDERS, ['Water the plants', 'Pay rent', ...things], ['Buy stamps (gone)'], 'What is gone for good stays gone');
  await world.untilQuiet('Two devices that show the same send nothing more');
  await world.untilSaved(REMINDERS, ['Water the plants', 'Pay rent', ...things], ['Buy stamps (gone)'], 'Nothing changes any more');
  await world.close();
  console.log('What one device deleted stays deleted when the other one saves, and both become quiet');
}

const openNote = ({ page }, title) => page.locator('.note-library-title').getByText(title, { exact: true }).first().click();
const back = ({ page }) => page.getByRole('button', { name: /^(Back to Notes|All Notes)$/ }).filter({ visible: true }).first().click();
const write = async (device, title, words) => {
  const { page } = device;
  await openNote(device, title);
  const editor = page.locator('.ProseMirror[contenteditable=true]');
  const edit = page.getByRole('button', { name: 'Edit Note' }).first();
  await editor.or(edit).first().waitFor();
  if (await edit.isVisible()) await edit.click();
  await editor.click();
  // Right behind the last word. The End key goes somewhere else on another system: on Linux it left the list.
  await editor.evaluate(all => {
    const texts = document.createTreeWalker(all, NodeFilter.SHOW_TEXT);
    let last = texts.nextNode();
    for (let one = last; one; one = texts.nextNode()) if (one.data.trim()) last = one;
    getSelection().collapse(last, last.length);
  });
  await page.keyboard.type(words);
};

async function checkNotes(browser, origin) {
  const toBuy = ['Milk', 'Bread'].map(words => '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label>' +
    `<div><p>${words}</p></div></li>`).join('');
  const world = await openDevices(browser, origin, 'notes', { [NOTES]: [note('trip', 'Trip plan', 'Train at nine.'), note('list', 'Packing', 'Tent.'),
    { ...note('shop', 'Shopping', ''), html: `<ul data-type="taskList">${toBuy}</ul>` }] });
  const { computer, phone, look } = world;
  const text = title => world.rows.get(NOTES).filter(item => item.title.startsWith(title)).map(({ html }) => html.replace(/<[^>]+>/g, '')).join(' | ');
  // Two notes in one list: each device writes in another one, and does not know of the other.
  await write(computer, 'Trip plan', ' Bring the tickets.');
  await write(phone, 'Packing', ' And two mats.');
  await until(() => text('Trip plan').includes('tickets') && text('Packing').includes('mats') || [text('Trip plan'), text('Packing')],
    'What was written in two notes on two devices is all there');
  await world.untilQuiet('Nobody sends the notes again and again');
  assert.equal(world.rows.get(NOTES).length, 3);

  // Both write in the same note. It has the words of both, and nobody gets an extra note.
  await look(phone);
  for (const { network } of [computer, phone]) network.isOn = false;
  await computer.page.keyboard.type(' From the computer.');
  await phone.page.keyboard.type(' And a lamp.');
  await back(phone);
  await write(phone, 'Trip plan', ' From the phone.');
  await phone.page.waitForTimeout(300);
  for (const { network } of [computer, phone]) network.isOn = true;
  await Promise.all([look(computer), look(phone)]);
  await until(() => ['tickets', 'From the computer.', 'From the phone.'].every(words => text('Trip plan').includes(words)) &&
    text('Packing').includes('lamp') || [text('Trip plan'), text('Packing')], 'Both texts of one note are there');

  // On the computer a list is only open to read. A tick there comes before it has heard of what the phone wrote in the list.
  await back(computer);
  await openNote(computer, 'Shopping');
  const boxes = computer.page.locator('.note-reader-body input[type=checkbox]');
  await boxes.first().waitFor();
  await back(phone);
  await write(phone, 'Shopping', ' and rolls');
  await until(() => text('Shopping').includes('Bread and rolls') || text('Shopping'), 'What the phone wrote in the list is saved');
  await boxes.first().click();
  await until(() => {
    const { html } = world.rows.get(NOTES).find(({ id }) => id === 'shop');
    return (html.includes('data-checked="true"') && html.includes('Bread and rolls')) || html;
  }, 'The list has the tick and the new words');
  await world.untilQuiet('Notes that two devices wrote in come to rest');
  assert.deepEqual(world.titles(NOTES), ['Packing', 'Shopping', 'Trip plan']);
  await computer.page.locator('.note-reader-body').getByText('Bread and rolls', { exact: true }).waitFor();
  assert.equal(await boxes.first().isChecked(), true);
  assert.equal(await phone.page.locator('.ProseMirror input[type=checkbox]').first().isChecked(), true);
  console.log('Notes written on two devices at the same time keep all their words, and a tick goes together with them');

  // The phone writes without a network, and its page is closed before it could send that. When it is opened again, nobody
  // knows any more what its text was made from. So the computer's text stays in the note, and the other one is right behind it.
  const packed = world.rows.get(NOTES).find(({ title }) => title === 'Packing').html.slice(0, -4);
  await back(phone);
  phone.network.isOn = false;
  await write(phone, 'Packing', ' Warm socks.');
  await phone.page.waitForTimeout(300);
  await phone.page.close();
  await back(computer);
  await write(computer, 'Packing', ' Sun hat.');
  await until(() => text('Packing').includes('Sun hat.') || text('Packing'), 'What the computer wrote is saved');
  phone.network.isOn = true;
  await phone.openPage();
  const versions = () => world.rows.get(NOTES).filter(({ title }) => title.startsWith('Packing')).map(({ title, html }) => [title, html]);
  const both = [['Packing', `${packed} Sun hat.</p>`], ['Packing (other version)', `${packed} Warm socks.</p>`]];
  await until(() => JSON.stringify(versions()) === JSON.stringify(both) || versions(), 'Both texts are there after the page was closed');
  await world.untilQuiet('A page that was opened again comes to rest');
  assert.deepEqual(versions(), both);
  assert.deepEqual(world.titles(NOTES), ['Packing', 'Packing (other version)', 'Shopping', 'Trip plan']);
  await back(computer);
  for (const { page } of [computer, phone]) await page.locator('.note-library-title').getByText('Packing (other version)', { exact: true }).waitFor();
  await world.close();
  console.log('What was written on a page that was closed before it could send is there after opening it again');
}

export async function checkTwoDevices(browser, origin) {
  await Promise.all([checkReminders(browser, origin), checkNotes(browser, origin)]);
}

/** Nobody asks the server here. The database says that something was saved, and the other device shows it. */
export async function checkSignals(browser, origin) {
  const person = '00000000-0000-4000-8000-0000000000b3';
  const world = await openDevices(browser, origin, 'reminder', {
    [REMINDERS]: [reminder('r0', 'Water the plants')], [NOTES]: [note('trip', 'Trip plan', 'Train at nine.')]
  }, person);
  const { computer, phone, rows } = world;
  const box = ({ page }, title) => page.getByLabel('Toggle reminder: ' + title, { exact: true });
  for (const device of [computer, phone]) await box(device, 'Water the plants').waitFor();
  signals.follow(person, rows);
  // Until now they were refused, like before the SQL was run. They try again by themselves, after about five seconds.
  await until(() => signals.listening(person) === 2 || signals.joins.length, 'Both listen after a refusal');

  const things = [];
  for (const [here, there, who] of [[computer, phone, 'computer'], [phone, computer, 'phone'], [computer, phone, 'computer again']]) {
    const start = Date.now();
    await here.page.getByLabel('New primary reminder').fill(`From the ${who}`);
    await here.page.getByLabel('New primary reminder').press('Enter');
    await box(there, `From the ${who}`).waitFor();
    things.push(Date.now() - start);
  }
  await computer.page.getByLabel('Delete reminder: Water the plants').click();
  await box(phone, 'Water the plants').waitFor({ state: 'detached' });
  console.log(`What one device saves is on the other one at once (${things.join(', ')} ms), without asking for it`);

  // The same note is open on both, and both write at the same time. Each sentence stays in one piece, so nobody's
  // cursor went somewhere else when the words of the other one came in.
  for (const { page } of [computer, phone]) await page.evaluate(() => { location.hash = 'notes'; });
  await write(computer, 'Trip plan', ' Tickets.');
  await phone.page.locator('.note-library-summary').getByText('Tickets.').waitFor();
  await write(phone, 'Trip plan', ' Lamp.');
  const editor = ({ page }) => page.locator('.ProseMirror[contenteditable=true]');
  await editor(computer).getByText('Lamp.').waitFor();
  const [one, other] = [' The computer goes on with a longer sentence here.', ' And the phone has a lot to say as well.'];
  await Promise.all([computer.page.keyboard.type(one, { delay: 120 }), phone.page.keyboard.type(other, { delay: 150 })]);
  const saved = () => rows.get(NOTES).map(({ html }) => html).join(' | ');
  const isWhole = words => words.includes(one.trim()) && words.includes(other.trim());
  await until(() => isWhole(saved()) || saved(), 'Both sentences are saved in one piece');
  for (const device of [computer, phone]) await until(async () => {
    const words = await editor(device).innerText();
    return isWhole(words) || words;
  }, 'Both devices show both sentences');
  assert.deepEqual(world.titles(NOTES), ['Trip plan']);

  // A running timer is saved too. Afterwards nobody answers the save of the other one with one of their own.
  for (const { page } of [computer, phone]) await page.evaluate(() => { location.hash = 'pomodoro'; });
  await computer.page.locator('#startPauseBtn').click();
  await phone.page.locator('#timerStatus').getByText('Focusing').waitFor();
  await phone.page.locator('#startPauseBtn').click();
  await computer.page.locator('#timerStatus').getByText('Focusing').waitFor({ state: 'detached' });
  await computer.page.waitForTimeout(3000);
  const before = world.count();
  await computer.page.waitForTimeout(3000);
  const after = world.count();
  assert.equal(after.saves, before.saves, 'Nobody saves any more');
  // Each of them may have looked once in between, because a minute was over.
  assert.ok(after.downloads - before.downloads <= 2, 'Nobody downloads any more');
  await world.close();
  console.log('Two devices write in one note at the same time and share a timer, and then both are quiet');
}
