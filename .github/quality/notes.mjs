import assert from 'node:assert/strict';

// The list of notes: one white line starts a note, what a note can do shows without moving a word, a
// deleted note comes back with one press, and a note that was looked for elsewhere is found in the
// list, whatever is open there. The workspace is a guest with made-up notes.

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
    looking(browser, origin),
    deleting(browser, origin),
    twoPages(browser, origin),
    onPhones(browser, origin)
  ]);
  console.log('Notes: the white line, finding a note from elsewhere, deleting with Undo, two pages and phones passed');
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
