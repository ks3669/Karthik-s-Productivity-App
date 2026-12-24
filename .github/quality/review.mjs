import assert from 'node:assert/strict';
import { DESKTOP, REMINDERS, open, readable, until } from './account.mjs';

// What the Reminders page shows only now and then. "Your week": its numbers, its three offers with
// their way back, that two quick presses let go of one and not of two, and that the page is exactly
// as before once it is closed. What an old version found in email: that it can be changed, added and
// dismissed. All of it is made up, and the page has its own clock.

/** Wednesday December 23, 2026, 9:40 in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const HOUR = 3_600_000;
const one = (title, more = {}) => ({
  id: `review-${title}`, title, tag: 'General', completed: false, createdAt: NOW - HOUR, updatedAt: NOW - HOUR,
  subReminders: [], schedule: null, ...more
});
const done = (title, daysAgo, moves = 0) =>
  one(title, { completed: true, completedAt: NOW - daysAgo * 24 * HOUR - HOUR, ...(moves && { postponeCount: moves }) });
const moved = (title, times, category) =>
  one(title, { category, postponeCount: times, lastPostponedAt: new Date(2026, 11, 21, 18, 30).getTime() });
const WEEK = [
  moved('Call the insurance', 5, 'finance'), moved('Tidy the cellar', 3, 'home'),
  ...Array.from({ length: 30 }, (_, i) => one(`Read chapter ${i + 1}`)),
  done('Water the plants', 0), done('Answer Lena', 2), done('Wash the car', 3, 2), done('Sort the photos', 9)
];
const LONG = 'Call the insurance about the water damage in the bathroom and ask whether they pay for the hotel in the meantime';

const FINDS = 'karthik_playground_email_review_v1';
const found = (title, more = {}) => ({ id: `found-${title}`, title, date: null, time: null, tag: 'General', sourceSubject: '', reason: '', ...more });
const FOUND = [
  found('Pay the plumber', { date: '2026-12-29', time: '09:00', tag: 'Urgent', sourceSubject: 'Invoice 118 for the repair', reason: 'Due on December 29' }),
  found('Meet the teacher', { date: '2026-12-24', time: '17:30', reason: 'Names a day and a time' }),
  found('Return the books', { tag: 'Today' }), found('Order new filters')
];
const waiting = items => ({ status: 'ready', updatedAt: NOW - HOUR, windowDays: 7, scannedTotal: 9, recentCount: 6, filteredCount: 5, items });

export async function checkReview(browser, origin) {
  await yourWeek(browser, origin);
  await weekOnPhones(browser, origin);
  console.log('Your week: its numbers, its offers with their way back, and the page as before once it is closed passed');
  await finds(browser, origin);
  await findsOnPhones(browser, origin);
  console.log('Finds from email: changed in place, added once, dismissed, and gone when none is left passed');
}

const openWeek = async ({ page, press }) => {
  await press('More');
  await page.locator('.menu').getByRole('button', { name: 'Your week', exact: true }).click();
  return page.getByRole('region', { name: 'Your week', exact: true });
};

async function yourWeek(browser, origin) {
  const opened = await open(browser, origin, { viewport: { width: 1920, height: 1000 } }, false, '/#reminder', { now: NOW, saved: { [REMINDERS]: WEEK } });
  const { page, button, press, toast, hasKeyboard, done: close } = opened;
  const row = title => page.locator('.reminder-card:not(.ghost)').filter({ has: page.locator('.row-title').getByText(title, { exact: true }) });
  await row('Read chapter 30').waitFor();
  const stage = page.locator('.ws-stage-body');
  /** Where the white line, the filters and the headings stand, and how high the page is. */
  const places = () => stage.evaluate(all => [all.scrollHeight, ...[...all.querySelectorAll('.pill, .rem-picks-line, .grp')].map(part => Math.round(part.getBoundingClientRect().top + all.scrollTop))].join());
  const atRest = await places();
  const [line, top] = await Promise.all(['.pill', '.rem-top'].map(part => page.locator(part).boundingBox()));
  assert.equal(top.height, line.height, 'closed it takes no room below the white line');

  // The menu is in reach from the end of a long list. What it opens stands at the top, so the page goes there.
  await stage.evaluate(all => all.scrollTo(0, all.scrollHeight));
  const week = await openWeek(opened);
  await until(() => week.evaluate(part => part.getBoundingClientRect().top > 0), 'your week can be seen');
  const lines = await week.getByRole('listitem').allInnerTexts();
  assert.deepEqual(lines.map(line => line.replace(/\s+/g, ' ').trim()), [
    '2 done on the first try', '1 moved first, then done', 'Evenings (5–9 PM) are when you move things most',
    '2 still waiting moved 3 times or more Call the insurance moved most often, 5 times so far A small start: Open the bill or account page Start 2 minutes Add it as a step Let go'
  ]);
  assert.equal(await week.locator('.ai, .ai-stars').count(), 0, 'counting is no model');
  const offer = name => week.getByRole('button', { name, exact: true });

  await offer('Add it as a step').click();
  await toast('Added as a step to “Call the insurance”');
  const step = row('Call the insurance').locator('.sub').getByText('Open the bill or account page', { exact: true });
  await step.waitFor();
  await press('Undo');
  await step.waitFor({ state: 'detached' });

  await offer('Start 2 minutes').click();
  await page.getByRole('dialog').getByText('Call the insurance', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  // The second press of a double click lands on the next one, which nobody wanted to let go.
  await offer('Let go').dblclick();
  await toast('Moved to the Recycle Bin: Call the insurance');
  await week.getByText('moved 3 times so far', { exact: true }).waitFor();
  assert.equal(await row('Tidy the cellar').count(), 1, 'the next one is still there');
  await press('Undo');
  await row('Call the insurance').waitFor();
  await week.getByText('moved most often, 5 times so far', { exact: true }).waitFor();

  await press('Close Your week');
  await week.waitFor({ state: 'detached' });
  assert.equal(await places(), atRest, 'closed it leaves no trace on the page');
  // Opened and closed with the keys, the keyboard is where it was before.
  await button('More').focus();
  await page.keyboard.press('Enter');
  await page.locator('.menu').getByRole('button', { name: 'Your week', exact: true }).focus();
  await page.keyboard.press('Enter');
  await hasKeyboard(button('More'));
  await offer('Close Your week').press('Enter');
  await week.waitFor({ state: 'detached' });
  await hasKeyboard(button('More'));
  await close();
}

async function weekOnPhones(browser, origin) {
  for (const width of [320, 390]) {
    const opened = await open(browser, origin, { viewport: { width, height: 700 }, hasTouch: true, isMobile: true }, false, '/#reminder',
      { now: NOW, saved: { [REMINDERS]: [moved(LONG, 12, 'health'), ...WEEK] } });
    const { page, press, done: close } = opened;
    const week = await openWeek(opened);
    await week.getByText(LONG).waitFor();
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(readable, '.week'), [], `your week can be read and pressed at ${width}`);
    // The cross stays next to the title.
    const [title, cross] = await Promise.all(['h2', '.icon-btn'].map(part => week.locator(part).boundingBox()));
    assert(Math.abs(title.y + title.height / 2 - cross.y - cross.height / 2) < 3, 'the cross stands beside the title');
    await press('Close Your week');
    await week.waitFor({ state: 'detached' });
    await close();
  }
}

const findsOf = page => page.getByRole('region', { name: 'From your email, to review', exact: true });

async function finds(browser, origin) {
  const saved = { [REMINDERS]: [one('Read chapter 1')], [FINDS]: waiting(FOUND) };
  const { page, server, button, press, toast, hasKeyboard, done: close } = await open(browser, origin, DESKTOP, true, '/#reminder', { now: NOW, saved });
  const rows = findsOf(page).getByRole('listitem');
  const says = async () => (await rows.allInnerTexts()).map(line => line.replace(/\s+/g, ' ').trim());
  const inList = title => page.locator('.reminder-card:not(.ghost)').filter({ has: page.locator('.row-title').getByText(title, { exact: true }) });
  /** Another press is only taken a moment after the last one. */
  const settled = () => page.waitForTimeout(500);
  await rows.first().waitFor();
  assert.deepEqual(await says(), [
    'Pay the plumber Tuesday, 9:00 AM Urgent Add “Invoice 118 for the repair” · Due on December 29',
    'Meet the teacher tomorrow, 5:30 PM Add Names a day and a time', 'Return the books any day Today Add', 'Order new filters any day Add'
  ]);
  assert.equal(await findsOf(page).locator('.ai, .ai-stars').count(), 0, 'none of our models has found them');
  await press('Calendar');
  await page.getByLabel('Current Week Calendar').waitFor();
  assert.equal(await rows.count(), 4, 'they stand above the calendar too');
  await press('List');

  // It opens in place. Every letter counts at once and is still there after the page was loaded again.
  await button('Change it before adding: Meet the teacher').press('Enter');
  const field = name => findsOf(page).getByLabel(name, { exact: true });
  await hasKeyboard(field('Title'));
  await field('Title').fill('Talk to the teacher');
  await field('Tag').selectOption('Urgent');
  await field('Date').fill('2026-12-25');
  await field('Date').press('Enter');
  await field('Title').waitFor({ state: 'detached' });
  await hasKeyboard(button('Change it before adding: Talk to the teacher'));
  await until(() => server.rows.get(FINDS).items[1].date === '2026-12-25', 'the change is kept');
  await page.reload();
  await until(async () => (await says())[1] === 'Talk to the teacher Friday, 5:30 PM Urgent Add Names a day and a time', 'the change is still there');

  // The second press of a double click lands on the next one, which moved up.
  await button('Add reminder: Pay the plumber').dblclick();
  await toast('Added for Tuesday, 9:00 AM');
  await inList('Pay the plumber').getByText('Tuesday, 9:00 AM', { exact: true }).waitFor();
  await inList('Pay the plumber').getByText('Urgent', { exact: true }).waitFor();
  await until(async () => (await rows.count()) === 3, 'the one that was added has left');
  await settled();
  assert.deepEqual([await inList('Pay the plumber').count(), await inList('Talk to the teacher').count()], [1, 0], 'one press adds one');

  // The keyboard goes on with the next one.
  await button('Dismiss: Return the books').press('Enter');
  await toast('Dismissed: Return the books');
  await hasKeyboard(rows.filter({ hasText: 'Order new filters' }));
  await settled();
  await press('Add all');
  await toast('Added all 2');
  await findsOf(page).waitFor({ state: 'detached' });
  await inList('Order new filters').waitFor();
  await inList('Talk to the teacher').waitFor();
  assert.equal(await inList('Return the books').count(), 0, 'what was dismissed is no reminder');
  await until(() => server.rows.get(FINDS).items.length === 0, 'none of them waits any more');
  await close();

  // They belong to an account. Somebody who is not signed in never sees them.
  const guest = await open(browser, origin, DESKTOP, false, '/#reminder', { now: NOW, saved });
  await guest.page.locator('.reminder-card').first().waitFor();
  assert.equal(await findsOf(guest.page).count(), 0, 'a guest sees no finds');
  await guest.done();
}

async function findsOnPhones(browser, origin) {
  for (const width of [320, 390]) {
    const items = [found(LONG, { date: '2026-12-29', time: '09:00', tag: 'Urgent', sourceSubject: LONG, reason: LONG }), ...FOUND];
    const { page, press, done: close } = await open(browser, origin, { viewport: { width, height: 700 }, hasTouch: true, isMobile: true }, true, '/#reminder',
      { now: NOW, saved: { [REMINDERS]: [], [FINDS]: waiting(items) } });
    await press(`More for: ${LONG}`);
    await findsOf(page).getByRole('button', { name: 'Change it', exact: true }).tap();
    await findsOf(page).getByLabel('Title', { exact: true }).waitFor();
    await press('More for: Return the books');
    await findsOf(page).getByRole('button', { name: 'Dismiss', exact: true }).waitFor();
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(readable, '.finds'), [], `the finds can be read and pressed at ${width}`);
    await close();
  }
}
