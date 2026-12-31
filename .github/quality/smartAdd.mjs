import assert from 'node:assert/strict';
import { openNotes } from './openNote.mjs';

// Smart add: a line of a note that reads like something to do waits below the words, with its day and time. It never
// comes in the way of writing, and nothing is made before somebody presses.

const lastWeek = Date.UTC(2026, 0, 5);
const week = () => [{ id: 'Week', title: 'Week', html: '<p>Call the plumber tomorrow 3pm</p>', createdAt: lastWeek, updatedAt: lastWeek }];

/** The 20th of the next month, so that it never is over, whatever day this runs on. */
const NEXT = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 20);
const MONTH = NEXT.toLocaleDateString('en-US', { month: 'long' });
const WRONG = `${MONTH.slice(0, 3)} 38`;

const COMPUTER = { viewport: { width: 1440, height: 900 } };
const TABLET = { viewport: { width: 834, height: 1112 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SMALL_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true };

export async function checkSmartAdd(browser, origin) {
  await Promise.all([COMPUTER, TABLET, PHONE, SMALL_PHONE].map(screen => offering(browser, origin, screen)));
  console.log('Smart add below a note: it waits, asks for what is missing and never moves a word, passed');
}

async function offering(browser, origin, screen) {
  const { width } = screen.viewport;
  const where = `at ${width}`;
  const guest = await openNotes(browser, origin, screen, week());
  const { page, sheet, read, write, press, putCursor, reminders, said, done } = guest;
  const offers = page.locator('.smart-line');
  const line = title => offers.filter({ hasText: title });
  await read('Week');
  assert.equal(await offers.count(), 0, 'A line that was there already is not offered');

  await write();
  await putCursor('plumber');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Send Pia the draft tomorrow 4pm');
  await page.keyboard.press('Enter');
  await page.keyboard.type(`Pay the gardener on ${WRONG}`);
  const place = () => sheet.locator('p').evaluateAll(all => all.map(one => Math.round(one.getBoundingClientRect().top)));
  const before = await place();
  assert.equal(await offers.count(), 0, 'Nobody is disturbed while they write');
  await line('Send Pia').waitFor();
  assert.deepEqual(await place(), before, `No word moves when it comes ${where}`);
  assert.equal((await reminders()).length, 0);

  // The purple words with the stars, in every look by day and by night, and nothing leaves the screen.
  const colours = await page.evaluate(looks => looks.flatMap(look => ['light', 'dark'].map(mode => {
    Object.assign(document.body.dataset, { themePalette: look, activeMode: mode });
    const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color: var(--ai)' }));
    const [own, wanted] = [document.querySelector('.smart-add .ai'), probe].map(one => getComputedStyle(one).color);
    probe.remove();
    return own === wanted ? null : `${look} ${mode}: ${own} and not ${wanted}`;
  })).filter(Boolean), ['velvet', 'monochrome', 'classic', 'matcha', 'sandstone', 'lavender']);
  assert.deepEqual(colours, []);
  const fits = async () => assert(await page.evaluate(() => {
    const body = document.querySelector('.ws-stage-body');
    return body.scrollWidth <= body.clientWidth && document.documentElement.scrollWidth <= innerWidth;
  }), `Nothing stands outside of the screen ${where}`);
  await fits();
  const [words, own] = await page.evaluate(() => ['.note-sheet', '.smart-add'].map(part => document.querySelector(part).getBoundingClientRect().toJSON()));
  if (width >= 1440) assert(own.left >= words.right, `It stands beside the words ${where}: ${JSON.stringify([words, own])}`);
  else assert(own.top >= words.bottom && own.right <= width, `It stands below the words ${where}: ${JSON.stringify([words, own])}`);
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    const small = await offers.locator('button').evaluateAll(all => all.map(one => one.getBoundingClientRect()).filter(one => one.height < 44 || one.width < 44).length);
    assert.equal(small, 0, `A thumb hits every button ${where}`);
  }

  // Adding leaves the cursor where it was, and writing goes on.
  await line('Send Pia').getByRole('button', { name: 'Add a reminder: Send Pia the draft', exact: true }).click();
  await said.getByText(/^Added for .*4 PM/).waitFor();
  await line('Send Pia').waitFor({ state: 'detached' });
  assert.deepEqual((await reminders()).map(({ title, sourceNoteId, schedule }) => [title, sourceNoteId, schedule.time]), [['Send Pia the draft', 'Week', '16:00']]);
  if (!screen.hasTouch) {
    await page.keyboard.type('!');
    assert((await sheet.innerText()).includes(`${WRONG}!`), 'The cursor is still in the text');
    await page.keyboard.press('Backspace');
  }

  // A day that does not exist is asked for, after a press and not before.
  await press('Done');
  await line('Pay the gardener').waitFor();
  const asks = page.locator('.smart-question.is-on .found-question');
  assert.equal(await asks.count(), 0);
  await line('Pay the gardener').getByRole('button', { name: 'Which day? Pay the gardener', exact: true }).click();
  await asks.getByText(`${MONTH} has no 38. Which day?`).waitFor();
  await page.waitForTimeout(500);
  await fits();
  const cut = await asks.evaluate(question => {
    const box = question.getBoundingClientRect();
    return [...question.querySelectorAll('button')].filter(one => {
      const { left, right } = one.getBoundingClientRect();
      return left < box.left - 16 || right > box.right + 16;
    }).map(one => one.textContent);
  });
  assert.deepEqual(cut, [], `The whole calendar fits ${where}`);
  await asks.locator('.when-cal button').first().focus();
  await page.keyboard.press('Escape');
  await asks.waitFor({ state: 'detached' });
  await line('Pay the gardener').getByRole('button', { name: 'Which day? Pay the gardener', exact: true }).click();
  // Nobody presses a day before the calendar has opened. Until then it can still move under the finger.
  await page.waitForTimeout(500);
  await asks.getByRole('gridcell', { name: new RegExp(`${MONTH} 20\\b`) }).click();
  await offers.first().waitFor({ state: 'detached' }).catch(async () => {
    const seen = await page.evaluate(() => ['.smart-add', '.said-words'].map(part => document.querySelector(part)?.innerText.replace(/\s+/g, ' ').slice(0, 300)));
    assert.fail(`The day answers the question ${where}: ${JSON.stringify([seen, await reminders()])}`);
  });
  assert.match((await reminders()).find(({ title }) => title === 'Pay the gardener').schedule.date, /-20$/);
  await done();
}
