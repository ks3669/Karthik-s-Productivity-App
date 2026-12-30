import assert from 'node:assert/strict';
import { openSite } from './newVersion.mjs';
import { openGuest } from './notes.mjs';
import { places, saved } from './openNote.mjs';

// The editor of the notes is a large file, and on weak wifi it comes long after the list. Here it comes late, while
// somebody is typing, or not at all. After one visit it is there without any network.

const EDITOR = /\/assets\/NoteEditing-[^/]*\.js$/;
const DESKTOP = { viewport: { width: 1280, height: 720 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };
const [WEEKEND] = saved().map(({ title }) => title);

/** Opens Notes, and the editor waits on its way until `arrive`. */
async function openEarly(browser, origin, screen) {
  let arrive;
  const wifi = { asked: 0, isLost: false };
  const wait = new Promise(resolve => { arrive = resolve; });
  const guest = await openGuest(browser, origin, screen, saved(), context => context.route(EDITOR, async route => {
    wifi.asked += 1;
    await wait;
    return wifi.isLost ? route.abort('connectionreset') : route.continue();
  }));
  const { page } = guest;
  return {
    ...guest,
    wifi,
    arrive,
    title: page.getByLabel('Note title'),
    early: page.locator('textarea[aria-label="Note body"]'),
    sheet: page.locator('.ProseMirror'),
    press: name => page.getByRole('button', { name, exact: true }).click(),
    until: async (isSo, what) => {
      for (let i = 0; !isSo(); i++) {
        assert(i < 80, what);
        await page.waitForTimeout(50);
      }
    }
  };
}

/** From the white line over the title into the text, and the editor comes in the middle of a word. */
async function typing(browser, origin, screen) {
  const { page, row, line, wifi, arrive, title, early, sheet, press, until, done } = await openEarly(browser, origin, screen);
  await until(() => wifi.asked === 1, 'It is asked for as soon as the list is there');
  await press('New note');
  await page.locator('[aria-label="Note title"]:focus').waitFor();
  await page.keyboard.type('Seeds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Peas');
  await page.keyboard.press('Enter');
  const words = 'and beans, and also a few of the old tomatoes that grew by the wall';
  const typed = page.keyboard.type(words, { delay: 25 });
  await page.waitForTimeout(500);
  assert.equal(await sheet.count(), 0);
  arrive();
  await typed;
  await sheet.waitFor();
  assert.equal(await early.count(), 0);
  assert.equal(await title.inputValue(), 'Seeds');
  assert.deepEqual(await sheet.locator('p').allInnerTexts(), ['Peas', words], 'Not one letter is lost, and none is in another place');
  // From here on it is the whole editor.
  await page.keyboard.press('Enter');
  await page.keyboard.type('- Milk');
  await sheet.locator('ul > li').getByText('Milk').waitFor();
  await press('Back to Notes');
  await row('Seeds').getByText('Peas · and beans').waitFor();
  // Words in the white line lead straight into the text.
  await line.fill('ideas for spring');
  await line.press('Enter');
  await page.keyboard.type('Tomatoes');
  assert.deepEqual([await title.inputValue(), await sheet.innerText()], ['Ideas for spring', 'Tomatoes']);
  assert.equal(wifi.asked, 1);
  await done();
}

/** Enter in the white line and at once the next words, with nothing but the list there. */
async function straightOn(browser, origin) {
  const { page, row, line, arrive, title, early, sheet, done } = await openEarly(browser, origin, PHONE);
  await line.fill('ideas for spring');
  await line.press('Enter');
  await page.keyboard.type('Tomatoes by the wall ');
  assert.deepEqual([await title.inputValue(), await early.inputValue()], ['Ideas for spring', 'Tomatoes by the wall ']);
  // All of it is saved already. The editor is still held back, and Safari's engine would wait for it.
  await page.reload({ waitUntil: 'commit' });
  await row('Ideas for spring').getByText('Tomatoes by the wall').click();
  await page.getByRole('button', { name: 'Edit note' }).click();
  await page.locator('textarea[aria-label="Note body"]:focus').waitFor();
  await page.keyboard.type(', and ');
  arrive();
  await sheet.waitFor();
  await page.keyboard.type('peas');
  assert.match(await sheet.innerText(), /^Tomatoes by the wall ?, and peas$/);
  await done();
}

/** A note can be read before the editor is there, and no word moves when it comes. */
async function reading(browser, origin, screen) {
  const { page, arrive, sheet, done } = await openEarly(browser, origin, screen);
  await page.locator('.note-library-title').getByText(WEEKEND, { exact: true }).click();
  await page.locator('.note-reader-body h2').getByText('Food').waitFor();
  await page.waitForTimeout(600);
  // The same words are looked for in both, only the sheet has another name.
  await page.locator('.note-editor').evaluate(text => text.classList.add('ProseMirror'));
  const before = await places(page);
  assert(before.length > 15, 'Every line is looked at');
  await page.locator('.note-editor').evaluate(text => text.classList.remove('ProseMirror'));
  arrive();
  await sheet.waitFor();
  await page.waitForTimeout(400);
  assert.deepEqual(await places(page), before, `No word moves at ${screen.viewport.width}`);
  await done();
}

/** It gets lost each time. The list says so and stays usable, and one press asks for it again. */
async function lost(browser, origin) {
  const { page, row, wifi, arrive, title, early, sheet, press, done } = await openEarly(browser, origin, DESKTOP);
  wifi.isLost = true;
  arrive();
  const said = page.locator('.editor-lost');
  await said.getByText('The editor did not arrive.').waitFor({ timeout: 20_000 });
  await press('New note');
  await page.keyboard.type('Seeds');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Peas and beans');
  assert.deepEqual([await title.inputValue(), await early.inputValue()], ['Seeds', 'Peas and beans']);
  await press('Back to Notes');
  await row('Seeds').getByText('Peas and beans').waitFor();
  wifi.isLost = false;
  await press('Try again');
  await said.waitFor({ state: 'detached' });
  await row('Seeds').getByText('Peas and beans').click();
  await sheet.getByText('Peas and beans').waitFor();
  await done();
}

/** After one visit to the list, without opening a note, everything is there without any network. */
async function withoutNetwork(browser) {
  const site = await openSite();
  const context = await browser.newContext({ serviceWorkers: 'allow', reducedMotion: 'reduce', ...DESKTOP });
  context.setDefaultTimeout(10_000);
  const page = await context.newPage();
  await page.goto(site.origin + '/#notes');
  await page.locator('.note-library-card').first().waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  site.close();
  const line = page.getByRole('textbox', { name: 'Write a note' });
  await page.reload();
  await line.fill('on the plane');
  await line.press('Enter');
  await page.locator('.ProseMirror[contenteditable=true]:focus').waitFor();
  await page.keyboard.type('- Water');
  await page.locator('.ProseMirror li').getByText('Water').waitFor();
  await page.reload();
  await page.locator('.note-library-card').filter({ hasText: 'On the plane' }).getByText('Water').waitFor();
  await context.close();
}

export async function checkLateEditor(browser, origin) {
  await Promise.all([
    typing(browser, origin, DESKTOP),
    typing(browser, origin, PHONE),
    straightOn(browser, origin),
    reading(browser, origin, DESKTOP),
    reading(browser, origin, PHONE),
    lost(browser, origin),
    withoutNetwork(browser)
  ]);
  console.log('Notes before the editor is there: typing into it, reading, an editor that gets lost, and no network at all passed');
}
