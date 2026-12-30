import assert from 'node:assert/strict';
import { DESKTOP, NOTES, REMINDERS, note, open, until } from './account.mjs';
import { openToday } from './leaves.mjs';
import { WINDOWS } from './windowList.mjs';

// The keyboard in every window that lies on top of the app. Whoever cannot see the screen, or uses no mouse, is
// where the keyboard is. So a window takes it when it opens, keeps it while it is there, and gives it back. Else
// somebody presses buttons that lie behind the window, like "Delete reminder", without knowing it.

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const reminder = (id, title, schedule = null) => ({ id, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule });
const saved = {
  [REMINDERS]: [
    reminder('dentist', 'Call the dentist'), reminder('mom', 'Call mom back'), reminder('plumber', 'Call the plumber'),
    // Late, with a time of day: the sprint asks about it instead of starting two minutes.
    reminder('meeting', 'Team meeting', { date: '2026-01-05', time: '08:00', repeat: 'none' })
  ],
  [NOTES]: [note('plan', 'Garden plan')]
};
/** A press this soon after a new window counts as the second half of the last one. */
const SETTLED = 450;

/** Where the keyboard is, seen from the window on top. */
const look = page => page.evaluate(() => {
  const top = [...document.querySelectorAll('[aria-modal="true"], dialog[open]')].at(-1);
  const at = document.activeElement;
  const name = (at.getAttribute('aria-label') || at.textContent || at.getAttribute('placeholder') || '').trim().slice(0, 40);
  return { isOpen: Boolean(top), isInside: Boolean(top?.contains(at)), isNative: top?.tagName === 'DIALOG',
    words: at === document.body ? 'nowhere' : `${at.tagName.toLowerCase()} "${name}"` };
});
/**
 * What the app loads ahead, after its first page, has arrived with its styles. While they are on their way Safari's
 * engine does not know yet that the page behind is off. Then it takes the keyboard to nowhere when anything there asks.
 * So no part of the app may ask in that moment (`hasWindow`), and a walk asks only after it.
 */
const allHasArrived = page => page.waitForFunction(() => {
  const styles = [...document.querySelectorAll('link[rel=stylesheet]')];
  return styles.every(one => one.sheet) && ['OpenedNote', 'reminders', 'pomodoro'].every(file => styles.some(one => one.href.includes(`/assets/${file}-`)));
});
const start = (browser, origin, one, screen) =>
  open(browser, origin, screen, one.as !== 'guest', `/#${one.on}`, { saved, ...(one.as === 'nameless' && { username: '' }) });

async function keyboardIn(browser, origin, one, way) {
  const wrong = [];
  const app = await start(browser, origin, one, way === 'tap' ? PHONE : DESKTOP);
  const { page } = app;
  await one.before?.(page);
  const { by, back = by.at(-1) } = (way === 'tap' && one.onPhone) || one;
  for (const [i, find] of by.entries()) {
    const button = find(page);
    if (i > 0) await page.waitForTimeout(SETTLED);
    // Some buttons leave the keyboard where somebody is writing. Then it belongs there again.
    await page.evaluate(() => { window.wasAt = document.activeElement === document.body ? null : document.activeElement; });
    if (way === 'keyboard') {
      await button.focus();
      await page.keyboard.press('Enter');
    } else await (way === 'tap' ? button.tap() : button.click());
  }
  await until(async () => (await look(page)).isOpen, `${one.name} opens`);
  await page.waitForTimeout(SETTLED);
  const first = await look(page);
  if (!first.isInside) wrong.push(`after opening the keyboard is on ${first.words}`);
  // Nothing behind it can be pressed, by nobody. For its own windows the browser does that.
  const isOn = first.isNative ? [] : await page.evaluate(() => [...document.querySelectorAll('.ws-shell button')]
    .filter(one => one.checkVisibility() && !one.closest('[inert], .said-place')).map(one => one.getAttribute('aria-label') || one.textContent));
  if (isOn.length) wrong.push(`the page behind it is still on: ${isOn.slice(0, 3).join(', ')}`);
  // A page that has just loaded wants the keyboard. It does not get it from a window that lies on top.
  await allHasArrived(page);
  await page.evaluate(() => [...document.querySelectorAll('.ws-shell button')].find(one => one.checkVisibility()).focus());
  const still = await look(page);
  if (!still.isInside) wrong.push(`the page behind it takes the keyboard to ${still.words}, from ${first.words}`);
  for (const key of ['Tab', 'Shift+Tab']) {
    const out = new Set();
    for (let i = 0; i < 14; i += 1) {
      await page.keyboard.press(key);
      const now = await look(page);
      // From a window of the browser itself, Tab may lead to the buttons of the browser. They are nowhere in the page.
      if (!now.isInside && !(now.isNative && now.words === 'nowhere')) out.add(now.words);
    }
    if (out.size) wrong.push(`${key} gets out to ${[...out].slice(0, 3).join(', ')}`);
  }
  await page.keyboard.press('Escape');
  // One that goes away fades out, and that takes longer on a slow machine.
  if (!one.stays) await until(async () => !(await look(page)).isOpen, '').catch(() => {});
  await page.waitForTimeout(SETTLED);
  if (!one.stays && await page.locator('.ws-shell > [inert], .ws-stage > [inert]').count()) wrong.push('after closing the page is still switched off');
  const last = await look(page);
  if (last.isOpen !== Boolean(one.stays)) wrong.push(`after Escape it is ${last.isOpen ? 'still open' : 'gone'}`);
  if (!one.stays) {
    // Safari does not give the keyboard to a button that is pressed with the mouse, so there it has no way back.
    const hadIt = way === 'keyboard' || browser.browserType().name() !== 'webkit';
    const isBack = await back(page).evaluate(part => [part, window.wasAt].includes(document.activeElement)).catch(() => false);
    if (hadIt && !isBack) wrong.push(`after closing the keyboard is on ${last.words}`);
  }
  await app.done();
  return wrong;
}

const twoMinutes = page => page.getByRole('button', { name: 'Start 2-minute ignition for: Call mom back' }).filter({ visible: true }).first();

/** Search over another window: only the one on top hears the keys. */
async function twoWindows(browser, origin) {
  const { page, done } = await open(browser, origin, DESKTOP, true, '/#reminder', { saved });
  const [below, above] = [page.getByRole('dialog', { name: '2-Minute Ignition for Call mom back' }), page.getByRole('dialog', { name: 'Quick command palette' })];
  const isIn = part => part.evaluate(one => one.contains(document.activeElement));
  await twoMinutes(page).click();
  await below.waitFor();
  await page.keyboard.press('ControlOrMeta+k');
  await until(() => isIn(above), 'the search on top has the keyboard');
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press(i % 3 ? 'Tab' : 'Shift+Tab');
    assert(await isIn(above), 'Tab stays in the search on top');
  }
  await page.keyboard.press('Escape');
  await above.waitFor({ state: 'detached' });
  assert(await isIn(below), 'the window below is still there and has the keyboard again');
  await page.keyboard.press('Escape');
  await below.waitFor({ state: 'detached' });

  // The browser keeps its own windows on top of everything. A search below one would be out of sight.
  await page.getByRole('button', { name: /^Notifications/ }).filter({ visible: true }).first().click();
  await page.locator('dialog[open]').waitFor();
  await page.keyboard.press('ControlOrMeta+k');
  await page.waitForTimeout(SETTLED);
  assert.equal(await above.count(), 0, 'no search opens below a window of the browser');
  await done();
}

/** Enter that is held down opens the window and presses nothing in it. After "Done" its button is gone, and the keyboard is still somewhere. */
async function heldDown(browser, origin) {
  const { page, stored, done } = await open(browser, origin, DESKTOP, false, '/#reminder', { saved });
  const isDone = async () => (await stored(REMINDERS)).find(({ id }) => id === 'mom').completed;
  await twoMinutes(page).focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  const inFront = page.getByRole('dialog');
  await inFront.waitFor();
  assert.equal(await isDone(), false, 'Enter that is held down does not press "Done"');
  await inFront.getByRole('button', { name: 'Done', exact: true }).focus();
  await page.keyboard.press('Enter');
  await inFront.waitFor({ state: 'detached' });
  assert.equal(await isDone(), true);
  assert.notEqual((await look(page)).words, 'nowhere', 'after "Done" the keyboard is where the reminder was');
  await done();
}

/** A note takes long to load, and meanwhile somebody opens the window to sign in. The password goes there and not into the note. */
async function lateNote(browser, origin) {
  const { page, stored, done } = await open(browser, origin, DESKTOP, false, '/#home', { saved: { [REMINDERS]: [] } });
  let arrive;
  const arrives = new Promise(resolve => { arrive = resolve; });
  const app = await page.evaluate(() => document.querySelector('script[type=module]').src);
  await page.route(url => /\/assets\/(index|notes)-[^/]*\.js$/.test(url.pathname) && url.href !== app, async route => { await arrives; await route.fallback(); });
  await page.reload();
  await (await openToday(page)).getByRole('button', { name: /^Go on with/ }).click();
  await page.getByRole('button', { name: 'Sign in or sign up' }).click();
  const password = page.getByRole('dialog').getByLabel('Password', { exact: true });
  await password.click();
  await page.keyboard.type('made-');
  assert.equal(await page.getByLabel('Note body').count(), 0, 'the note is still on its way');
  arrive();
  await page.getByLabel('Note body').waitFor();
  await page.waitForTimeout(SETTLED);
  await page.keyboard.type('up-word');
  const written = await password.inputValue();
  assert.equal(written, 'made-up-word', `the password is written into its field: ${written}, the keyboard is on ${(await look(page)).words}`);
  assert(!JSON.stringify(await stored(NOTES)).includes('up-word'), 'and not into the note');
  await done();
}

/** Safari puts the keyboard nowhere in a window of its own while a part of the app is still loading. Then the app does it. */
async function forgotten(browser, origin) {
  const wrong = [];
  for (const name of ['Profile picture', 'Notifications']) {
    const one = WINDOWS.find(window => window.name === name);
    const { page, done } = await start(browser, origin, one, DESKTOP);
    await page.evaluate(() => {
      const real = HTMLDialogElement.prototype.showModal;
      HTMLDialogElement.prototype.showModal = function () {
        real.call(this);
        document.activeElement.blur();
      };
    });
    await one.by[0](page).click();
    await page.locator('dialog[open]').waitFor();
    await until(async () => (await look(page)).isInside, '').catch(() => {});
    const { isInside, words } = await look(page);
    if (!isInside) wrong.push(`${name}, when the browser forgets the keyboard: it is on ${words}`);
    await done();
  }
  return wrong;
}

export async function checkWindows(browser, origin) {
  const wrong = [];
  const jobs = WINDOWS.flatMap(one => ['mouse', 'keyboard', ...(one.screens ? [] : ['tap'])]
    .map(way => [`${one.name}, by ${way}`, () => keyboardIn(browser, origin, one, way)]));
  jobs.unshift(['Two windows', () => twoWindows(browser, origin)], ['Enter held down', () => heldDown(browser, origin)], ['A late note', () => lateNote(browser, origin)], ['Forgotten', () => forgotten(browser, origin)]);
  const count = jobs.length;
  await Promise.all(Array.from({ length: 2 }, async () => {
    for (let job; (job = jobs.shift());) {
      const [name, run] = job;
      const found = await run().catch(error => [String(error.message).split('\n').slice(0, 3).join(' ')]);
      wrong.push(...(found ?? []).map(words => `${name}: ${words}`));
    }
  }));
  assert.deepEqual(wrong.sort(), []);
  console.log(`The keyboard goes into every window, stays there and comes back: ${WINDOWS.length} windows, ${count} ways passed`);
}
