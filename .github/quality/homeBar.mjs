import assert from 'node:assert/strict';
import { NOTES, REMINDERS, open, until } from './account.mjs';
import { settled } from './leaves.mjs';

// The line below the button on Home finds everything and takes everything. This types into it as people do: what and
// when, only a day, a day and a time that do not exist, and thousands of pasted lines. With a mouse, with a finger, and
// on the smallest phone. All that falls open has to be in sight, and nothing may be saved that nobody meant.

/** Wednesday December 30, 2026, a little after seven in the evening. */
const NOW = Date.UTC(2026, 11, 30, 19, 4);
const COMPUTER = { name: 'computer', viewport: { width: 1440, height: 900 }, timezoneId: 'UTC' };
const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'UTC' };
const SMALL = { name: 'small phone', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, timezoneId: 'UTC' };
const TABLET = { name: 'tablet', viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, timezoneId: 'UTC' };
const saved = {
  [REMINDERS]: [['lunch', 'Family lunch', '2027-01-01', '12:30'], ['doctor', 'Doctor', '2027-01-01', '15:00'], ['card', 'Insurance card', null, null]]
    .map(([id, title, date, time]) => ({ id, title, tag: 'General', completed: false, createdAt: NOW - 60_000, subReminders: [], schedule: { date, time, repeat: 'none' } })),
  [NOTES]: []
};

export async function checkHomeBar(browser, origin) {
  await Promise.all([COMPUTER, PHONE].map(screen => addsAndAsks(browser, origin, screen)));
  await Promise.all([SMALL, TABLET].map(screen => hasRoom(browser, origin, screen)));
  await Promise.all([[COMPUTER, 'colors'], [PHONE, 'plain']].map(([screen, backdrop]) => hasRoom(browser, origin, screen, backdrop)));
  await Promise.all([manyLines(browser, origin, COMPUTER), manyLines(browser, origin, PHONE), nameOfTheMenu(browser, origin)]);
  console.log('Home: one line finds and adds anything, asks for days and times that do not exist, and before it makes thousands of reminders');
}

async function start(browser, origin, { name, ...how }, more = {}) {
  const app = await open(browser, origin, how, false, '/#home', { saved: { ...saved, ...more }, now: NOW });
  const { page } = app;
  const line = page.locator('.home .universal-search-input');
  const panel = page.locator('.home .universal-search-results');
  await page.locator('.home-start').waitFor();
  await settled(page);
  const field = async words => {
    await line.click();
    await line.fill(words);
    await panel.locator('.found-group, .found-question').first().waitFor();
    await settled(page);
  };
  return {
    ...app, name, line, panel, field,
    day: words => panel.locator('.found-day').filter({ hasText: words }),
    lit: () => panel.locator('.found-day[aria-pressed="true"]').getAttribute('aria-label'),
    first: () => panel.locator('.universal-result-btn.is-active .found-line').evaluate(line => [...line.children].map(one => one.textContent).join(' ')),
    /** What is saved under this name, and when it is. */
    isSaved: (title, date, time = null) => until(() => page.evaluate(([key, title, date, time]) => JSON.parse(localStorage.getItem(key))
      .some(one => one.title === title && one.schedule?.date === date && (one.schedule?.time ?? null) === time), [REMINDERS, title, date, time]), `${name}: "${title}" is saved for ${date} ${time}`),
    howMany: () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).length, REMINDERS)
  };
}

/** In the page: the line, what fell open below it, and what is free for both between the bar above and the buttons below. */
const places = () => {
  const box = part => part?.getBoundingClientRect().toJSON();
  const [stage, bar, line, panel] = ['.ws-stage-body', '.ws-bar', '.home .pill', '.home .universal-search-results'].map(part => box(document.querySelector(part)));
  const list = document.querySelector('.home .universal-search-results');
  return {
    top: bar.bottom, bottom: stage.bottom, line, panel, sideways: document.documentElement.scrollWidth - innerWidth, tooWide: list.scrollWidth - list.clientWidth,
    // Every button in it has its place inside of it, and words of a day are not cut.
    outside: [...list.querySelectorAll('button')].filter(one => { const { left, right } = one.getBoundingClientRect(); return left < panel.left - 1 || right > panel.right + 1; }).length,
    cut: [...list.querySelectorAll('.found-day > span, .found-answers > button, .found-asks')].filter(one => one.scrollWidth > one.clientWidth + 1).map(one => one.textContent),
    hidden: ['.hello', '.home-now'].filter(part => getComputedStyle(document.querySelector(part)).visibility === 'visible')
      .some(part => box(document.querySelector(part)).bottom > line.top && box(document.querySelector(part)).top < panel.bottom)
  };
};
const inSight = async ({ page, name }, what) => {
  const seen = await page.evaluate(places);
  const { top, bottom, line, panel } = seen;
  assert(line.top >= top - 1 && panel.top > line.bottom && panel.bottom <= bottom + 1 && panel.height > 100 && seen.sideways <= 0 && seen.tooWide <= 1 && !seen.outside && !seen.cut.length && !seen.hidden,
    `${name}: ${what} is in sight, with nothing below it: ${JSON.stringify(seen)}`);
};

async function addsAndAsks(browser, origin, screen) {
  const app = await start(browser, origin, screen);
  const { page, name, line, panel, field, day, lit, first, isSaved, howMany, hasKeyboard } = app;
  const place = () => page.locator('.home-start').boundingBox();
  const before = await place();

  // On a computer nobody has to press it first. The letters go in by themselves, also the first one.
  if (screen === COMPUTER) {
    await page.keyboard.type('visit grandma friday 3pm');
    await until(async () => await line.inputValue() === 'visit grandma friday 3pm', `${name}: every letter is in the line`);
    await panel.locator('.found-day').first().waitFor();
    await settled(page);
  } else await field('visit grandma friday 3pm');
  assert.equal(await lit(), 'Friday, January 1, 2 planned', `${name}: its day is lit, and says how full it is`);
  assert.equal(await first(), 'Remind me: Visit grandma Friday, 3:00 PM');
  await inSight(app, 'what the words become');
  await line.press('Enter');
  await isSaved('Visit grandma', '2027-01-01', '15:00');
  // The words leave the line once they are saved, not before.
  await until(async () => await line.inputValue() === '', `${name}: the line is empty again`);
  await until(async () => JSON.stringify(await place()) === JSON.stringify(before), `${name}: Home is as it was`);
  if (screen === COMPUTER) await hasKeyboard(line);

  // Without a day in the words, one press on a day is enough.
  await field('pay rent');
  assert.equal(await lit(), 'Today, nothing planned');
  await day('Sat').click();
  assert.equal(await lit(), 'Saturday, January 2, nothing planned');
  await panel.getByRole('button', { name: /^Remind me: Pay rent/ }).click();
  await isSaved('Pay rent', '2027-01-02');

  // A day that does not exist: only the day is asked for, and one press on it saves everything.
  const count = await howMany();
  await field('dentist jan 38 3pm');
  await panel.getByText('January has no 38. Which day?', { exact: true }).waitFor();
  await panel.getByText('Dentist, 3:00 PM is kept', { exact: true }).waitFor();
  await inSight(app, 'the question for the day');
  await line.press('Enter');
  assert.equal(await howMany(), count, `${name}: Enter does not save a day that does not exist`);
  await until(() => page.evaluate(() => Boolean(document.activeElement.closest('.when-day'))), `${name}: Enter leads to the days`);
  await panel.locator('[data-date="2027-01-08"]').click();
  await isSaved('Dentist', '2027-01-08', '15:00');

  // The same for a time, and an own one can be typed.
  await field('call the bank friday 3:80');
  await panel.getByText('3:80 is not a time. What time on Friday?', { exact: true }).waitFor();
  assert.deepEqual(await panel.locator('.found-answers > button').allInnerTexts(), ['3:00 PM', '3:08 PM', '3:30 PM', 'Any time']);
  await inSight(app, 'the question for the time');
  const own = panel.getByRole('textbox', { name: 'Another time', exact: true });
  await own.click();
  await hasKeyboard(own);
  await own.fill('3:45 pm');
  await own.press('Enter');
  await isSaved('Call the bank', '2027-01-01', '15:45');

  // Only a day is a way into the calendar.
  await field('friday');
  await panel.getByText('On Friday, January 1', { exact: true }).waitFor();
  assert.match(await first(), /^Open this day \d things$/);
  await line.press('Enter');
  await page.locator('body[data-view="calendar"]').waitFor();
  await page.getByRole('region', { name: 'Reminders for Friday, January 1' }).waitFor();
  await app.done();
}

/** Every kind of thing that can fall open has room, in every window and behind every background. */
async function hasRoom(browser, origin, screen, backdrop = 'picture') {
  const app = await start(browser, origin, screen, { karthik_playground_settings_v1: { palette: 'velvet', backdrop, homeMode: 'light' } });
  for (const words of ['call mom friday 3pm', 'insurance', 'dentist jan 38 3pm', 'dentist friday 3:80', 'friday']) {
    await app.field(words);
    await inSight(app, `"${words}"`);
  }
  // Pressed next to it, everything is there again, and the words wait.
  await app.page.locator('.ws-bar').click({ position: { x: 4, y: 4 } });
  await app.page.evaluate(() => document.activeElement.blur());
  await app.page.locator('.home-start').click({ trial: true });
  assert.equal(await app.line.inputValue(), 'friday');
  await app.done();
}

/** Five thousand lines are one note, and only after a question that many reminders. */
async function manyLines(browser, origin, screen) {
  const app = await start(browser, origin, screen);
  const { page, name, line, panel, button, howMany } = app;
  const paste = async count => {
    await line.click();
    await line.evaluate((field, count) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', Array.from({ length: count }, (_, at) => `Read page ${at + 1}`).join('\n'));
      // Firefox gives a made-up ClipboardEvent no words. So this one only looks like it.
      field.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData }));
    }, count);
    await page.locator('.find-list').getByText(`${count.toLocaleString('en-US')} lines`, { exact: true }).waitFor();
    await panel.locator('.universal-result-btn').first().waitFor();
    await settled(page);
  };
  const before = await howMany();
  await paste(5000);
  assert.deepEqual(await panel.locator('.found-title').allInnerTexts(), ['Save as one note', 'Make 5,000 reminders'], `${name}: a note comes first`);
  await inSight(app, 'what the lines can become');
  await button('Make 5,000 reminders').click();
  await panel.getByText('Are you sure you want 5,000 reminders?', { exact: true }).waitFor();
  await inSight(app, 'the question');
  await button('Cancel').click();
  assert.equal(await howMany(), before, `${name}: nothing was made`);
  await button('Make 5,000 reminders').click();
  await button('Yes, make 5,000').click();
  await page.locator('.said').getByText('5,000 reminders added', { exact: true }).waitFor({ timeout: 30_000 });
  assert.equal(await howMany(), before + 5000);
  await page.locator('.said').getByRole('button', { name: 'Undo', exact: true }).click();
  await until(async () => await howMany() === before, `${name}: one press takes all of them back`);

  await paste(5000);
  await line.press('Enter');
  await page.locator('body[data-view="notes"]').waitFor();
  const [note] = await app.stored(NOTES);
  assert.deepEqual([note.title, note.html.split('</p>').length], ['Read page 1', 5000], `${name}: every line is a line of the note`);
  await app.done();
}

/** The name of the app stands beside the buttons of the menu and never runs under them, however large the letters are. */
async function nameOfTheMenu(browser, origin) {
  const { page, button, done } = await start(browser, origin, COMPUTER);
  const beside = async where => {
    await settled(page);
    for (const width of [960, 1440, 1920, 2560]) for (const letters of ['', '125%']) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(size => { document.documentElement.style.fontSize = size; }, letters);
      if (where !== 'pinned') await page.locator('.ws-sidebar').hover();
      await page.locator('.ws-side-btn').first().click({ trial: true });
      await settled(page);
      const { words, isWhole, first, last, side } = await page.evaluate(() => {
        const [name, ...buttons] = [document.querySelector('.ws-brand > .ws-nav-text'), ...document.querySelectorAll('.ws-side-btn')];
        const range = document.createRange();
        range.selectNodeContents(name);
        const lie = buttons.map(one => one.getBoundingClientRect()).filter(({ width }) => width);
        return { words: range.getBoundingClientRect().right, isWhole: name.scrollWidth <= name.clientWidth, first: Math.min(...lie.map(({ left }) => left)),
          last: Math.max(...lie.map(({ right }) => right)), side: document.querySelector('.ws-sidebar').getBoundingClientRect().right };
      });
      assert(isWhole && words <= first && last <= side, `The name of the app is whole and beside the buttons, ${where}, at ${width} ${letters}: ${JSON.stringify({ words, isWhole, first, last, side })}`);
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    await page.setViewportSize(COMPUTER.viewport);
  };
  await page.locator('.ws-sidebar').hover();
  await beside('opened by the mouse');
  await button('Keep sidebar open').click();
  await beside('pinned');
  await done();
}
