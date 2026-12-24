import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The one quiet line under the line to add a reminder. It once was three filled strips, and a button
// lay on the words. So this measures, on wide and narrow screens, that nothing lies on anything, and
// that only one thing is offered at a time. The workspace is a guest with made-up reminders.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
const REMINDERS = 'karthik_playground_reminders_v1';
const DENTIST = 'Call the dentist to move my appointment';
const INVOICE = 'Send the December invoice';
const LONG = 'Ask the landlord about the heating, the broken window in the kitchen and the new lock for the front door';

const open = (id, title, more = {}) => ({
  id, title, tag: 'General', category: null, completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [],
  schedule: { date: '2026-12-24', time: null, repeat: 'none' }, ...more
});
const SAVED = [
  open('dentist', DENTIST, { category: 'health' }),
  open('invoice', INVOICE, { category: 'finance', postponeCount: 2 }),
  open('landlord', LONG, { category: 'home' }),
  open('books', 'Return the library books', { category: 'study', completed: true, completedAt: NOW.getTime() - 600_000 })
];

const unit = (vector) => vector.map((x) => x / Math.hypot(...vector));
const mix = (...parts) => unit(parts[0][1].map((_, i) => parts.reduce((sum, [share, vector]) => sum + share * vector[i], 0)));

/**
 * The small model is a download of 26 MB, so another one stands in and reads these few titles. What
 * comes after the reading is real: the weights of the app name the category, and the app compares.
 */
export function readings() {
  const file = new URL('../../src/features/smartSchedule/models/bge-small-heads-v4.json', import.meta.url);
  const { classes, weights } = JSON.parse(readFileSync(file, 'utf8')).heads.category;
  const middle = weights[0].map((_, i) => weights.reduce((sum, one) => sum + one[i], 0) / classes.length);
  const kind = (name) => unit(weights[classes.indexOf(name)].map((x, i) => x - middle[i]));
  /** Something of its own, so that two reminders of one category are not alike. */
  const about = (at) => middle.map((_, i) => (i === at ? 1 : 0));
  const dentist = mix([0.6, kind('health')], [0.8, about(3)]);
  const invoice = mix([0.6, kind('finance')], [0.8, about(40)]);
  const heating = mix([0.6, kind('home')], [0.8, about(90)]);
  return [
    ['dentist|dental checkup', dentist],
    ['invoice', invoice],
    // A little like the invoice, as the real model sees it too: 0.70, just above the limit.
    ['parcel', mix([0.72, invoice], [0.72, kind('errands')])],
    ['landlord|heating', heating],
    ['library|novel', mix([0.6, kind('study')], [0.8, about(150)])]
  ];
}

/** Runs in the page before the app starts. Its answers can be made to fail with `window.modelFails`. */
export function standInModel(readings) {
  /** Any other text is about something of its own, and in no category for sure. */
  const own = text => {
    const at = [...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 384, 7);
    return Array.from({ length: 384 }, (_, i) => (i === at ? 0.8 : 0) + 0.6 / Math.sqrt(384) * (i % 2 ? 1 : -1));
  };
  window.Worker = class extends EventTarget {
    postMessage({ id, type, text = '' }) {
      const embedding = readings.find(([words]) => new RegExp(words, 'i').test(text))?.[1] ?? own(text);
      const data = window.modelFails ? { id, type: 'error', message: 'offline' }
        : { id, type: type === 'warmup' ? 'ready' : 'embedding', embedding };
      setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data })), 20);
    }
    terminate() {}
  };
}

/** Runs in the page before the app starts. */
function saveAsGuest([key, reminders, isOn]) {
  try {
    if (localStorage.getItem('saved-for-this-check')) return;
    localStorage.setItem('saved-for-this-check', '1');
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    if (isOn) localStorage.setItem('karthik_pg_smart_categories_enabled_v1', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

export async function checkSuggestions(browser, origin) {
  const phone = (width) => ({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
  const computer = (width) => ({ viewport: { width, height: 860 } });
  // Three pages at a time, which is enough for GitHub's machine.
  await Promise.all([
    [[oneAtATime, computer(1240)], [turningOn, phone(390)]],
    [[nothingCovered, computer(1720)], [nothingCovered, phone(390)]],
    [[nothingCovered, computer(820)], [nothingCovered, phone(320)]]
  ].map(async walks => {
    for (const [walk, screen] of walks) await walk(browser, origin, screen);
  }));
  console.log('Suggestions: one quiet line at a time, on every width without a button on the words passed');
}

async function openGuest(browser, origin, screen, isOn = true) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', reducedMotion: 'reduce', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, SAVED, isOn]);
  await context.addInitScript(standInModel, readings());
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    errors.push(`Left the page: ${url.href}`);
    return route.abort();
  });
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(origin + '/#reminder');
  const field = page.getByLabel('New primary reminder');
  await field.waitFor();
  const line = page.getByRole('status', { name: 'Suggestion' });
  if (isOn) await hasRead(page, SAVED.length);
  return {
    page, field, line,
    says: words => line.getByText(words).waitFor(),
    press: name => line.getByRole('button', { name, exact: true }).click(),
    /** Somebody looks before pressing again. Faster than this counts as a double click. */
    look: () => page.waitForTimeout(400),
    saved: () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), REMINDERS),
    async done() {
      assert.deepEqual(errors, [], 'No page error, and no request left the test server');
      await context.close();
    }
  };
}

/** Nothing can be like the saved ones before the model has read them, which takes a moment after opening. */
async function hasRead(page, count) {
  for (let i = 0; i < 100; i += 1) {
    const found = await page.evaluate(async () => {
      if (!(await indexedDB.databases()).some(one => one.name === 'karthik_pg_dejavu_v1')) return 0;
      const db = await new Promise((resolve, reject) => {
        const opening = indexedDB.open('karthik_pg_dejavu_v1');
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      const counting = db.objectStoreNames.contains('vectors') && db.transaction('vectors').objectStore('vectors').count();
      const number = counting ? await new Promise(resolve => { counting.onsuccess = () => resolve(counting.result); }) : 0;
      db.close();
      return number;
    });
    if (found >= count) return;
    await page.waitForTimeout(100);
  }
  throw new Error('The model never read the saved reminders');
}

async function oneAtATime(browser, origin, screen) {
  const { page, field, line, says, press, look, saved, done } = await openGuest(browser, origin, screen);
  const picked = page.locator('.rem-picked');

  // A close one first: it can save a double. The category comes after it was closed.
  await field.fill('Move my dental checkup to another time');
  await says(`Similar task: ${DENTIST}`);
  assert.equal(await line.getByText('Health').count(), 0, 'Only one thing at a time');
  assert.deepEqual(await line.locator('.ai').allInnerTexts(), ['Similar task:'], 'Only what the model decided is pink');
  await press('Dismiss suggestion');
  await says('Health might fit');
  assert.equal(await line.getByText('Similar task').count(), 0);
  await look();
  await press('Dismiss suggestion');
  await line.locator('.notice').waitFor({ state: 'detached' });
  // Nothing is left, so it takes no room. Closing takes a frame, also with reduced motion.
  await page.waitForFunction(() => document.querySelector('.suggestion').getBoundingClientRect().height === 0);
  await field.press('End');
  await field.pressSequentially(' soon');
  await page.waitForTimeout(900);
  assert.equal(await line.locator('.notice').count(), 0, 'What was closed does not come back with the next letter');

  // One that is hardly alike waits behind the category. The day is said once, in the line itself.
  await field.fill('');
  await field.fill('Return the parcel tomorrow 3pm');
  await says('Errands might fit');
  assert.equal(await page.locator('.reminder-composer .understood').innerText(), 'Tomorrow, 3:00 PM');
  assert.doesNotMatch(await line.innerText(), /tomorrow|3:00|will save/i, 'Nobody says the day a second time');
  // The next one stands in the same place, and a double click must not answer that one too.
  await line.getByRole('button', { name: 'Apply', exact: true }).dblclick();
  await picked.getByText('Errands', { exact: true }).waitFor();
  await says(`Similar task: ${INVOICE} · moved a few times`);
  assert.doesNotMatch(await line.innerText(), /\d/, 'Nobody counts how often');
  assert.equal(await field.evaluate(one => one === document.activeElement), true, 'The letters go on in the line');
  await field.press('Enter');
  await line.locator('.notice').waitFor({ state: 'detached' });
  const [added] = await saved();
  assert.deepEqual([added.title, added.category, added.schedule.date, added.schedule.time], ['Return the parcel', 'errands', '2026-12-24', '15:00']);

  // Finished ones only say so. And the words can become a step of the one that is there already.
  await field.fill('Return the novel');
  await says('Study might fit');
  await press('Dismiss suggestion');
  await says('Done before: Return the library books');
  assert.equal(await line.getByRole('button').count(), 1, 'Nothing can be added to a finished one');
  await field.fill('');
  await field.fill('Find the dentist letter');
  await says(`Similar task: ${DENTIST}`);
  await press('Add as a step');
  await page.locator('.said-words').getByText(`Added as a step to “${DENTIST}”`).waitFor();
  assert.equal(await field.inputValue(), '');
  assert.deepEqual((await saved()).find(one => one.id === 'dentist').subReminders.map(one => one.title), ['Find the dentist letter']);
  await done();
}

/** Every word of the line and every button in it, as they lie on the screen. */
const layout = line => line.evaluate(one => {
  const box = ({ left, top, right, bottom }) => ({ left, top, right, bottom });
  const notice = one.querySelector('.notice');
  const text = notice.querySelector('.notice-text');
  const words = [];
  const walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    // What is cut off with "…" is not on the screen.
    words.push(...[...range.getClientRects()].map(box).filter(at => at.top < text.getBoundingClientRect().bottom - 2));
  }
  const place = selector => box(document.querySelector(selector).getBoundingClientRect());
  return {
    words,
    buttons: [...notice.querySelectorAll('button')].map(button => ({ name: button.ariaLabel ?? button.innerText, ...box(button.getBoundingClientRect()) })),
    line: box(notice.getBoundingClientRect()),
    above: place('.reminder-composer'),
    below: place('.rem-picks-line'),
    fill: getComputedStyle(notice).backgroundColor,
    width: innerWidth,
    scrolls: document.documentElement.scrollWidth > innerWidth
  };
});
const lieOnEachOther = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

async function isTidy(line, where) {
  const { words, buttons, above, below, fill, width, scrolls, ...at } = await layout(line);
  assert(words.length && buttons.length, `${where}: there is something to measure`);
  assert.equal(fill, 'rgba(0, 0, 0, 0)', `${where}: only words, no box`);
  assert.equal(scrolls, false, `${where}: nothing is wider than the page`);
  for (const button of buttons) {
    const name = `${where}: “${button.name}”`;
    assert(!words.some(word => lieOnEachOther(word, button)), `${name} lies on the words`);
    assert(!buttons.some(other => other !== button && lieOnEachOther(other, button)), `${name} lies on another button`);
    assert(button.left >= 0 && button.right <= width, `${name} is on the screen`);
    assert(button.top >= above.bottom - 0.5, `${name} lies on the line to add`);
    assert(above.top < below.top && above.left < below.left && above.right <= below.left || button.bottom <= below.top + 0.5, `${name} lies on what comes below`);
  }
  assert(at.line.top >= above.bottom - 0.5, `${where}: the words are below the line to add`);
}

async function nothingCovered(browser, origin, screen) {
  const { page, field, line, says, press, look, done } = await openGuest(browser, origin, screen);
  const at = `${screen.viewport.width} wide`;
  await field.fill('Move my dental checkup to another time');
  await says(`Similar task: ${DENTIST}`);
  await isTidy(line, `${at}, a similar task`);
  await press('Dismiss suggestion');
  await says('Health might fit');
  await isTidy(line, `${at}, a category`);
  // The longest words, and an answer next to them.
  await field.fill('Is the heating on');
  await says(/^Similar task: Ask the landlord/);
  await isTidy(line, `${at}, a long title`);
  await field.fill('Return the parcel tomorrow 3pm');
  await says('Errands might fit');
  await press('Apply');
  await says(`Similar task: ${INVOICE}`);
  await isTidy(line, `${at}, below a chosen category`);
  await look();
  // Nothing is known about new words for a moment, and the page below stays where it is. The letter and
  // the measuring are one step, or a slow computer would already have the next answer.
  const [before, after] = await field.evaluate(async one => {
    const look = () => {
      const [line, below] = ['.reminder-composer', '.rem-now'].map(name => document.querySelector(name).getBoundingClientRect().top);
      return { below: Math.round(below - line), said: document.querySelectorAll('.rem-offer .notice').length };
    };
    const before = look();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(one, `${one.value}s`);
    one.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve));
    return [before, look()];
  });
  assert.deepEqual(after, { below: before.below, said: 0 }, `${at}: old words go at once, and the page does not jump`);
  await done();
}

async function turningOn(browser, origin, screen) {
  const { page, field, line, says, press, look, done } = await openGuest(browser, origin, screen, false);
  await field.fill('Return the parcel tomorrow 3pm');
  await says('Smart categories run privately on your device');
  await isTidy(line, 'The offer to turn it on');
  await page.evaluate(() => { window.modelFails = true; });
  await press('Enable smart categories (26 MB)');
  await field.fill('Return the parcel');
  await says('Smart categories couldn’t load.');
  await isTidy(line, 'After it failed');
  await page.evaluate(() => { window.modelFails = false; });
  await look();
  await press('Retry');
  await says('Errands might fit');
  await done();
}
