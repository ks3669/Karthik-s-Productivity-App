import assert from 'node:assert/strict';
import { open, PASSPHRASE } from './account.mjs';

// The list of notes: one white line starts a note, and keeps its words when somebody leaves. What a note
// can do shows without moving a word, a deleted note comes back with one press, and a note that was looked
// for elsewhere is found in the list, whatever is open there. The workspace is a guest with made-up notes.

const NOTES = 'karthik_playground_notes_v1';
const lastWeek = Date.UTC(2026, 0, 5);
const saved = () => Array.from({ length: 24 }, (_, index) => ({
  id: `note-${index}`, title: `Chapter ${index}`, html: `<p>What chapter ${index} is about</p>`, createdAt: lastWeek, updatedAt: lastWeek
}));

/** Runs in the page before the app starts. Saves the made-up notes once, as a guest's own. */
function saveAsGuest([key, notes]) {
  try {
    if (localStorage.getItem('notes-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(notes));
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('notes-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

const DESKTOP = { viewport: { width: 1280, height: 720 } };
const WIDE = { viewport: { width: 1900, height: 1000 } };
const PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };

export async function checkNotes(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([
    starting(browser, origin, DESKTOP),
    starting(browser, origin, PHONE),
    leaving(browser, origin, DESKTOP),
    leaving(browser, origin, PHONE),
    twoWindows(browser, origin),
    leavingAnAccount(browser, origin),
    lockedMeanwhile(browser, origin),
    looking(browser, origin),
    deleting(browser, origin),
    twoPages(browser, origin),
    onPhones(browser, origin)
  ]);
  console.log('Notes: the white line, leaving it, finding a note from elsewhere, deleting with Undo, two pages and phones passed');
}

/**
 * Waits until the editor of a note that has just opened is ready for a press on its first letter. For 20 ms it takes
 * a cursor there for one that the browser put there, and goes back to its own. Nobody aims that fast, but a test does.
 */
export async function untilSettled(page) {
  await page.locator('.ProseMirror:focus').waitFor();
  // A page lets its timers go in their order, so this one comes after the one of the editor.
  await page.evaluate(() => new Promise(done => setTimeout(done, 20)));
}

/** Opens Notes for a guest, and gives the tools every walk uses. */
export async function openGuest(browser, origin, screen, notes = saved()) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [NOTES, notes]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      errors.push('Left this computer: ' + url.href);
      return route.abort();
    }
    return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
  });
  const page = await context.newPage();
  await page.goto(origin + '/#notes');
  const row = title => page.locator('.note-library-card').filter({ has: page.getByText(title, { exact: true }) });
  await row(notes[0].title).waitFor();
  return {
    page,
    row,
    line: page.getByRole('textbox', { name: 'Write a note' }),
    said: page.getByRole('status').filter({ has: page.locator('.said') }),
    /** Lit, and in sight between the top bar and the end of the window. */
    async found(title) {
      await page.locator('.note-library-card.just-found').getByText(title, { exact: true }).waitFor();
      const seen = await row(title).evaluate(el => {
        const { top, bottom } = el.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      });
      assert(seen, title + ' is in sight');
    },
    async done() {
      assert.deepEqual(errors, []);
      await context.close();
    }
  };
}

/** The white line. Its words are the title, and what is typed next belongs to the text. */
async function starting(browser, origin, screen) {
  const { page, row, line, done } = await openGuest(browser, origin, screen);
  await line.fill('ideas for spring');
  await line.press('Enter');
  await page.locator('.ProseMirror[contenteditable=true]:focus').waitFor();
  await page.keyboard.type('Tomatoes by the wall');
  assert.equal(await page.getByLabel('Note title').inputValue(), 'Ideas for spring');
  await page.reload();
  await row('Ideas for spring').getByText('Tomatoes by the wall').waitFor();
  assert.equal(await line.inputValue(), '', 'The white line is free again');
  // Without words it starts an empty one. Nothing written, nothing kept.
  await page.getByRole('button', { name: 'New note' }).click();
  await page.locator('[aria-label="Note title"]:focus').waitFor();
  await page.getByRole('button', { name: 'Back to Notes' }).click();
  await row('Ideas for spring').waitFor();
  assert.equal(await page.locator('.note-library-card').count(), 25);
  // Enter leads from the title into the text, however quickly somebody types.
  await page.getByRole('button', { name: 'New note' }).click();
  await page.locator('[aria-label="Note title"]:focus').waitFor();
  await page.keyboard.type('Seeds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Peas and beans');
  assert.equal(await page.getByLabel('Note title').inputValue(), 'Seeds');
  assert.equal(await page.locator('.ProseMirror').innerText(), 'Peas and beans');
  await done();
}

/** The words in the white line and the open note that they become. */
function atTheLine(page) {
  const line = page.getByRole('textbox', { name: 'Write a note' });
  const title = page.getByLabel('Note title');
  return {
    line,
    title,
    /** Types with the keyboard, like a person. */
    async write(words) {
      await line.click();
      await page.keyboard.type(words, { delay: 15 });
    },
    /** Whoever comes back does nothing but type: the cursor stands behind the last letter. */
    async goOn(words, whole) {
      await page.locator('[aria-label="Note title"]:focus').waitFor();
      await page.keyboard.type(words, { delay: 15 });
      assert.equal(await title.inputValue(), whole);
    },
    goTo: name => page.locator('.ws-sidebar, .ws-mobile-dock').getByRole('button', { name, exact: true }).last().click(),
    back: () => page.getByRole('button', { name: 'Back to Notes' }).click(),
    /**
     * Another tab is in front, or this one again. A browser that is run by a program never says so itself.
     * Gives back what a guest has saved in this very moment, because a phone may stop the page right after it.
     */
    look: isAway => page.evaluate(([isAway, key]) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (isAway ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => isAway });
      document.dispatchEvent(new Event('visibilitychange'));
      return JSON.parse(localStorage.getItem(key) ?? '[]').map(({ title }) => title);
    }, [isAway, NOTES])
  };
}

/** Leaving words in the white line counts like Enter. Whoever comes back goes on in them, and there is one note. */
async function leaving(browser, origin, screen) {
  const { page, row, done } = await openGuest(browser, origin, screen);
  const { line, title, write, goOn, goTo, back, look } = atTheLine(page);
  const newest = many => page.locator('.note-library-title').evaluateAll((all, many) => all.slice(0, many).map(one => one.textContent), many);

  // Another page of the app. Nothing opens there, and Home knows the note already.
  await write('call the ');
  await goTo('Home');
  await page.locator('body[data-view="home"]').getByRole('button', { name: 'Go on with “Call the”', exact: true }).waitFor();
  assert.equal(await title.count(), 0);
  await goTo('Notes');
  await goOn('landlord', 'Call the landlord');
  await page.keyboard.press('Enter');
  await page.locator('.ProseMirror[contenteditable=true]:focus').waitFor();
  await page.keyboard.type('About the heating', { delay: 15 });
  await back();
  await row('Call the landlord').getByText('About the heating').waitFor();
  assert.equal(await line.inputValue(), '', 'The white line is free again');

  // Another tab, twice, and back.
  await write('half a tho');
  assert.deepEqual((await look(true)).slice(0, 2), ['Half a tho', 'Call the landlord'], 'It is saved in that moment');
  await look(false);
  await look(true);
  await look(false);
  await goOn('ught', 'Half a thought');
  await back();
  assert.deepEqual(await newest(3), ['Half a thought', 'Call the landlord', 'Chapter 0']);

  // The page is loaded again, as after a new version.
  await write('before loading again');
  await page.reload();
  await row('Before loading again').waitFor();
  assert.equal(await line.inputValue(), '');
  assert.equal(await title.count(), 0);

  // In the middle of a word that is put together, as in Japanese or with the keyboard of most phones.
  const keys = await page.context().newCDPSession(page);
  const together = text => keys.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await line.click();
  await together('か');
  await together('かばん');
  await goTo('Home');
  await goTo('Notes');
  await goOn('!', 'かばん!');
  await back();
  assert.equal(await line.inputValue(), '');

  // Escape, which many press by habit, throws nothing away. Only spaces are no note.
  await write('still here');
  await page.keyboard.press('Escape');
  assert.equal(await line.inputValue(), 'still here');
  await line.fill('');
  await write('   ');
  await goTo('Home');
  await goTo('Notes');
  await row('Chapter 0').waitFor();
  assert.equal(await title.count(), 0);
  assert.deepEqual(await newest(5), ['かばん!', 'Before loading again', 'Half a thought', 'Call the landlord', 'Chapter 0']);
  assert.equal(await page.locator('.note-library-card').count(), 28);
  await done();
}

/** Two windows stand side by side with other words in each line. One is closed and one is hidden: one note for each. */
async function twoWindows(browser, origin) {
  const { page, row, done } = await openGuest(browser, origin, DESKTOP);
  const other = await page.context().newPage();
  await other.goto(origin + '/#notes');
  const [here, there] = [page, other].map(atTheLine);
  await here.write('from the first one');
  await there.write('entered there');
  await other.keyboard.press('Enter');
  await row('Entered there').waitFor();
  assert.equal(await here.line.inputValue(), 'from the first one', 'What another window saves leaves this line alone');
  await there.back();
  await there.write('from the second one');
  await other.goto('about:blank');
  await here.look(true);
  await here.look(false);
  await here.goOn('!', 'From the first one!');
  await here.back();
  await row('From the second one').waitFor();
  await page.reload();
  for (const title of ['From the first one!', 'From the second one', 'Entered there']) await row(title).waitFor();
  assert.equal(await page.locator('.note-library-card').count(), 27);
  await done();
}

/** What the server of a made-up account has, as titles. */
const uploaded = server => server.rows.get(NOTES).map(({ title }) => title);

/** The words belong to whoever typed them: they are in the account before it is left, and never with the next person. */
async function leavingAnAccount(browser, origin) {
  const { page, server, button, press, until, done } = await open(browser, origin, DESKTOP, true, '/#notes');
  const { line, title, write, goTo } = atTheLine(page);
  const inList = words => page.locator('.note-library-title').getByText(words, { exact: true });
  // The page is closed while there is no connection. The words wait on this device, encrypted.
  await inList('Cloud plan').waitFor();
  server.offline = true;
  await write('without a connection');
  await page.reload();
  await button('Retry sync').waitFor();
  server.offline = false;
  await press('Retry sync');
  await inList('Without a connection').waitFor();
  await until(() => uploaded(server).length === 2, 'the words reach the account');

  // To sign out somebody goes to Settings, so the note is in the account before that.
  await write('only for Ann');
  await goTo('Settings');
  await until(() => uploaded(server).length === 3, 'the words reach the account');
  await press('Sign out here');
  await page.getByText('Guest session', { exact: true }).waitFor();
  await page.goto(origin + '/#notes');
  await line.waitFor();
  assert.deepEqual([await line.inputValue(), await title.count(), await inList('Only for Ann').count()], ['', 0, 0]);
  assert.deepEqual(uploaded(server), ['Only for Ann', 'Without a connection', 'Cloud plan']);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...localStorage })), /only for ann/i);
  await done();
}

/** A vault that is locked in one window takes the page away in the other one. The words are in the vault by then. */
async function lockedMeanwhile(browser, origin) {
  const { page, server, button, press, done } = await open(browser, origin, DESKTOP, true);
  await press('Turn on vault');
  for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
  await page.keyboard.press('Enter');
  await page.getByText('I saved my recovery key somewhere safe.').click();
  await press('Encrypt my workspace now');
  await button('Lock vault').waitFor();

  const other = await page.context().newPage();
  const { write, goOn, back } = atTheLine(other);
  const unlock = async tab => {
    await tab.getByPlaceholder('Enter your vault passphrase').fill(PASSPHRASE);
    await tab.getByRole('button', { name: 'Unlock vault', exact: true }).click();
  };
  await other.goto(origin + '/#notes');
  await unlock(other);
  await write('half a tho');
  await press('Lock vault');
  await other.getByText('Unlock your private vault').waitFor();
  await unlock(other);
  await goOn('ught', 'Half a thought');
  await back();
  assert.deepEqual(await other.locator('.note-library-title').allInnerTexts(), ['Half a thought', 'Cloud plan']);
  assert(!JSON.stringify([...server.rows]).includes('Half a tho'), 'The server cannot read it');
  await done();
}

/** A note that was picked in the search window is shown and lit, by mouse and with Enter. */
async function looking(browser, origin) {
  const { page, row, found, done } = await openGuest(browser, origin, DESKTOP);
  const pick = async (title, byMouse) => {
    await page.keyboard.press('Control+k');
    await page.getByLabel(/^Search, jump/).fill(title);
    const hit = page.locator('.cmd-item').first();
    await hit.getByText(title, { exact: true }).waitFor();
    if (byMouse) await hit.click();
    else await page.keyboard.press('Enter');
    await found(title);
  };
  await pick('Chapter 20', true);
  await page.goto(origin + '/#home');
  await page.locator('body[data-view="home"] .ws-shell').waitFor();
  await pick('Chapter 21', false);
  // Something else is open on the page: a search that does not show it, the bin, another note.
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('Chapter 3');
  await row('Chapter 21').waitFor({ state: 'detached' });
  await pick('Chapter 22', true);
  await page.locator('.bin-open-btn').click();
  await pick('Chapter 18', false);
  await page.getByText('Chapter 17', { exact: true }).click();
  await page.locator('.note-reader-body').waitFor();
  await pick('Chapter 2', true);
  await done();
}

/** With the mouse on a note its tools appear and nothing moves. Deleting is one press, and so is taking it back. */
async function deleting(browser, origin) {
  const { page, row, said, found, done } = await openGuest(browser, origin, DESKTOP);
  const places = () => page.locator('.note-library-card :is(.row-title, .row-when, .note-library-summary)').evaluateAll(all =>
    all.slice(0, 30).map(el => Object.values(el.getBoundingClientRect().toJSON()).map(Math.round).join()));
  await page.mouse.move(640, 5);
  const before = await places();
  const shown = title => row(title).locator('.note-facts').evaluate(el => getComputedStyle(el).opacity);
  assert.equal(await shown('Chapter 3'), '0');
  await row('Chapter 3').hover();
  await page.waitForTimeout(400);
  assert.equal(await shown('Chapter 3'), '1', 'The mouse on a note shows when it was made and how long it is');
  assert.deepEqual(await places(), before, 'The mouse on a note moves nothing');

  await page.getByRole('button', { name: 'Delete note: Chapter 3' }).click();
  await row('Chapter 3').waitFor({ state: 'detached' });
  await said.getByText('Moved to the Recycle Bin: Chapter 3').waitFor();
  await page.keyboard.press('Control+z');
  await found('Chapter 3');
  // From the bin the line leads back to the note.
  await page.getByRole('button', { name: 'Delete note: Chapter 9' }).click();
  await page.locator('.bin-open-btn').click();
  await page.getByRole('button', { name: 'Put it back: Chapter 9' }).click();
  await said.getByText('Put back: Chapter 9').waitFor();
  await said.getByRole('button', { name: 'Show it' }).click();
  await found('Chapter 9');
  await done();
}

/** On a wide page the notes stand on two pages, line by line. */
async function twoPages(browser, origin) {
  const { page, row, done } = await openGuest(browser, origin, WIDE);
  const box = title => row(title).boundingBox();
  const [first, second, third] = await Promise.all(['Chapter 0', 'Chapter 1', 'Chapter 2'].map(box));
  assert.equal(first.y, second.y, 'The second note stands beside the first one');
  assert(second.x > first.x + first.width, 'It stands on the other page');
  assert.equal(third.x, first.x);
  assert(third.y >= first.y + first.height);
  const line = await page.locator('.note-start').boundingBox();
  assert(line.x + line.width < second.x, 'The white line belongs to the first page');
  await done();
}

/** Without a mouse everything waits behind one button, and opens in the note itself. */
async function onPhones(browser, origin) {
  const { page, row, said, found, done } = await openGuest(browser, origin, PHONE);
  const more = title => page.getByRole('button', { name: 'More for: ' + title });
  const word = (title, name) => page.getByRole('group', { name: 'More for: ' + title }).getByRole('button', { name });
  await more('Chapter 4').tap();
  await row('Chapter 4').getByText(/^Created Jan 5\b/).waitFor();
  await word('Chapter 4', 'Pin to top').tap();
  await row('Chapter 4').getByLabel('Pinned').waitFor();
  assert.equal(await page.locator('.note-library-title').first().innerText(), 'Chapter 4');
  await more('Chapter 6').tap();
  await word('Chapter 6', 'Delete').tap();
  await row('Chapter 6').waitFor({ state: 'detached' });
  await said.getByRole('button', { name: 'Undo' }).tap();
  await found('Chapter 6');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Nothing hangs out at the side');
  await done();
}
