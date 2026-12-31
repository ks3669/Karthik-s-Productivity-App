import assert from 'node:assert/strict';
import { until } from './account.mjs';
import { onTop, openToday, settled } from './leaves.mjs';
import { openFilters } from './reminders.mjs';
import { readableOnThePicture } from './sky.mjs';

// Home is calm: the date, a greeting, how much there is today and one button. It names no task. The picture behind it
// reaches every edge, and no word ever lies on its hills. Behind the number lies today, and that must tell the truth:
// from morning to night with the times shown, late reminders marked, one sentence that says how much there is, what has
// no day always there, and the next days. Each workspace here is a guest with made-up reminders and its own clock.
//
// Jumping that clock leaves it ahead of the browser's own animation clock, so animations that
// start after a jump never end here: a page opened after one stays faded out. The words of the
// lines are there at once, so they are read straight after a jump. Moving between pages does
// animate, so that is done before the first jump, and the next morning gets a workspace of its
// own, started from what the day before left saved.

/** A moment on Wednesday December 23, 2026, or on another day of that month. The device is set to UTC. */
const at = (hour, minute, day = 23) => new Date(Date.UTC(2026, 11, day, hour, minute));
const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
const REMINDERS = 'karthik_playground_reminders_v1';
const NOTES = 'karthik_playground_notes_v1';
const SIZES = [[390, 844], [768, 1024], [1440, 900]];

let made = 0;
/** A made-up reminder, written a few minutes before the page opens so it rings no catch-up alert. */
function reminder(title, schedule = null, extra = {}) {
  made += 1;
  return { id: 'home-' + made, title, tag: 'General', completed: false, createdAt: at(9, 20).getTime(),
    subReminders: [], schedule, ...extra };
}
const once = (date, time = null) => ({ date, time, repeat: 'none' });

/** Saved in an order that is neither by time nor by day, as people really add them. */
const plenty = () => [
  reminder('Water plants', null, { tag: 'Today' }),
  reminder('Someday list'),
  reminder('Call the bank', once(TODAY, '15:00')),
  reminder('Send invoice', once('2026-12-22', '17:00')),
  reminder('Buy milk', once(TODAY)),
  reminder('Already done', once(TODAY, '10:00'), { completed: true, completedAt: at(9, 0).getTime() }),
  reminder('Dentist', once(TOMORROW, '14:30')),
  reminder('Stand-up', once(TODAY, '09:00')),
  reminder('Vitamins', { date: '2026-12-01', time: '08:00', repeat: 'daily' }),
  reminder('Pack bag', once(TOMORROW)),
  reminder('Renew passport', once('2026-12-19')),
  reminder('Team lunch', once(TODAY, '12:30')),
  reminder('Read that book'),
  reminder('Time but no day', { date: null, time: '16:00', repeat: 'none' }),
  // Every Monday since November 2 and never ticked: last due on Monday December 21.
  reminder('Weekly review', { date: '2026-11-02', time: '10:00', repeat: 'weekly' }),
  // Saved today, a Wednesday, but set to repeat on Mondays: it has not come due yet, so Home leaves it out.
  reminder('Monday only', { date: TODAY, time: '08:30', repeat: 'weekly', weeklyDays: [1] })
];

/**
 * More today than the list has room for. They are written just before the page opens at half
 * past six in the evening, so the eight that have passed ring no catch-up alert.
 */
const crowded = () => [11, 12, 13, 14, 15, 16, 17, 18, 19].map(hour =>
  reminder(`At ${hour}`, once(TODAY, `${hour}:00`), { createdAt: at(18, 25).getTime() }));

/** Things that are not reminders at all, and reminders whose schedule cannot be read. */
const damaged = () => [
  null,
  7,
  'Buy milk',
  { id: 'home-no-title', completed: false },
  reminder('Broken schedule', 'tomorrow'),
  reminder('Number for a date', { date: 20261223, time: null, repeat: 'none' }, { tag: 'Today' }),
  reminder('Time that is not a time', { date: TODAY, time: '25:99', repeat: 'none' }),
  reminder('Team lunch', once(TODAY, '12:30'))
];

/** One that is urgent and late, one still ahead, and one that is done: a third of the day. */
const few = () => [
  reminder('Send invoice', once('2026-12-22', '17:00'), { tag: 'Urgent' }),
  reminder('Team lunch', once(TODAY, '12:30')),
  reminder('Already done', once(TODAY, '10:00'), { completed: true, completedAt: at(9, 0).getTime() })
];
const TRIP = 'Weekend trip to the lake with everybody from the old team';
const toTick = (words, isDone) => `<li data-type="taskItem" data-checked="${isDone}"><label><input type="checkbox"` +
  `${isDone ? ' checked="checked"' : ''}><span></span></label><div><p>${words}</p></div></li>`;
/** The garden was changed last, but in the trip something is still to be ticked. */
const twoNotes = () => [
  { id: 'note-garden', title: 'Garden', html: '<p>Plant the bulbs.</p>', createdAt: at(8, 0).getTime(), updatedAt: at(9, 10).getTime() },
  { id: 'note-trip', title: TRIP, createdAt: at(8, 0).getTime(), updatedAt: at(9, 0).getTime(),
    html: `<ul data-type="taskList">${toTick('Warm jacket', true)}${toTick('Charger', false)}</ul>` }
];
/** Runs in the page before the app starts. Saves the made-up things once, as a guest's own. */
function saveAsGuest([key, reminders, others]) {
  try {
    if (localStorage.getItem('home-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    for (const [name, value] of Object.entries(others)) localStorage.setItem(name, JSON.stringify(value));
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('home-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

async function openWorkspace(browser, origin, reminders, time, others = {}) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, reminders, others]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      left.push(url.href);
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (/briefing|smart-schedule|diagram|gmail-extract|prettify/.test(url.pathname)) left.push(url.href);
    return route.fulfill({ status: 401, json: {} });
  });
  const page = await context.newPage();
  await page.clock.install({ time });
  await openHome(page, origin);
  return { context, page, errors, left };
}

/** Home, with nothing open on it. */
async function openHome(page, origin) {
  await page.goto(origin + '/#home');
  await page.locator('.home-count').waitFor();
  await page.locator('.leaf-place').first().waitFor({ state: 'detached' });
}
/** Home, and the list of today that lies behind the number. */
async function openDays(page, origin) {
  await openHome(page, origin);
  await openToday(page);
  await settled(page);
}
const count = page => page.locator('.home-count').innerText();
/** The line behind the number. Home below it has one as well, and both hold the same words. */
const lineOfToday = page => page.locator('.today').getByRole('searchbox', { name: 'Search notes and reminders, or add one', exact: true });

/** What a day shows: each row's title, the text beside it, and whether that text is marked late. */
const read = (page, day) => page.getByRole('group', { name: day, exact: true }).locator('.row-words').evaluateAll(rows =>
  rows.map(row => {
    const due = row.querySelector('.row-when');
    const line = [row.querySelector('.row-title').textContent];
    if (due) line.push(due.textContent, due.classList.contains('is-late') ? 'late' : 'on time');
    return line.join(' | ');
  }));
const today = page => read(page, 'Today');
/** The parts it stands in, from morning to night. */
const parts = page => page.locator('.day:not(.is-away) .day-part').allInnerTexts();
const nextDays = page => page.getByRole('group', { name: 'The next days', exact: true }).getByRole('button');
/** What is planned for tomorrow: one press on it, a look, and back to today. */
async function tomorrow(page) {
  await nextDays(page).first().click();
  const lines = await read(page, 'Tomorrow');
  assert.equal(await page.getByRole('group', { name: 'Today', exact: true }).count(), 0, 'One day at a time');
  await page.getByRole('button', { name: 'Back to today', exact: true }).click();
  return lines;
}
const said = page => page.locator('.today-said');
const row = (page, title) => page.locator('.days .row-words').filter({ hasText: title }).first();
const todayRow = (page, title) =>
  page.getByRole('group', { name: 'Today', exact: true }).locator('.row-words').filter({ hasText: title }).first();

/** Waits until the days and everything they sit inside are fully drawn, so a page nobody could see cannot pass. */
const canBeSeen = page => page.waitForFunction(() => {
  let part = document.querySelector('.days');
  if (!part) return false;
  for (; part; part = part.parentElement) {
    const style = getComputedStyle(part);
    if (style.opacity !== '1' || style.visibility !== 'visible' || style.display === 'none') return false;
  }
  return true;
});

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.locator('.days').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** Waits until this note is open on its page, with the keyboard in its text. */
const writingIn = (page, title) => page.waitForFunction(wanted =>
  document.querySelector('[aria-label="Note title"]')?.value === wanted &&
  document.activeElement?.getAttribute('aria-label') === 'Note body', title);

/** Both days fit the screen and every row keeps both its title and the text behind it in view. */
async function fitsAt(page, width) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'No sideways scroll at ' + width);
  const problems = await page.locator('.days .row-words').evaluateAll(rows => rows.flatMap(row => {
    const day = row.closest('.day').getBoundingClientRect();
    // The words flow like a sentence, so a long title has a box for each of its lines.
    const label = [...row.querySelector('.row-title').getClientRects()];
    const due = [...row.querySelector('.row-when')?.getClientRects() ?? []];
    const room = row.getBoundingClientRect().width;
    const title = row.textContent;
    const isCut = box => box.left < day.left - 0.5 || box.right > day.right + 0.5;
    const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 6 && b.top < a.bottom - 6;
    const found = [];
    if (room < 60) found.push('title squeezed to ' + Math.round(room) + 'px: ' + title);
    if (label.some(isCut)) found.push('title cut off: ' + title);
    if (due.some(isCut)) found.push('time cut off: ' + title);
    if (due.some(box => label.some(line => over(box, line)))) found.push('time over the title: ' + title);
    return found;
  }));
  assert.deepEqual(problems, [], 'Rows fit at ' + width);
}

/** A full day: order, times, late marks, what has no day, what is next, a tick, and the clock moving on. */
async function aFullDay(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, plenty(), at(9, 25));
  assert.equal(await count(page), '9 tasks left');
  assert.equal(await page.locator('.home-start').innerText(), 'Start now');
  assert.deepEqual(await page.locator('.home :is(.row, .days, [role="list"])').count(), 0, 'Home itself names no task');
  assert.deepEqual(await page.locator('.home :is(input, textarea)').evaluateAll(all => all.map(one => [one.placeholder, one.value])),
    [['Find anything, or add it, like “call mom Friday 3 PM”', '']], 'There is one line to type in, and it asks for nothing');
  await openToday(page);

  // 9:25 in the morning. What is left from before first, oldest first. Then today by time, then no time, then no day.
  assert.deepEqual(await today(page), [
    'Renew passport | since Dec 19 | late',
    'Weekly review | since Dec 21 | late',
    'Send invoice | since yesterday | late',
    'Vitamins | since 8:00 AM | late',
    'Stand-up | since 9:00 AM | late',
    'Team lunch | 12:30 PM | on time',
    'Call the bank | 3:00 PM | on time',
    'Water plants',
    'Buy milk',
    'Someday list | any day | on time',
    '2 more for any day'
  ]);
  assert.deepEqual(await parts(page), ['From before', 'Morning', 'Afternoon', 'Any time today', 'Any day']);
  assert.deepEqual(await tomorrow(page), [
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Pack bag'
  ]);
  assert.equal(await said(page).innerText(), 'Nine things today, the next at 12:30 PM.');
  assert.equal(await page.locator('.days').getByText('Already done').count(), 0, 'A finished reminder is not listed');
  assert.equal(await page.locator('.days').getByText('Monday only').count(), 0, 'A repeat that has not come due is not listed');
  await canBeSeen(page);
  console.log('Home: today in time order with times, late marks, what has no day and what is next passed');

  // The late mark is a different colour as well as a word.
  const colours = await page.evaluate(() => ['.days .row-when.is-late', '.days .row-when:not(.is-late)']
    .map(selector => getComputedStyle(document.querySelector(selector)).color));
  assert.notEqual(colours[0], colours[1], 'Late text has its own colour');

  // Phone, tablet and desktop: nothing runs off the side and every row can be reached.
  for (const [width, height] of SIZES) {
    await resize(page, { width, height });
    await fitsAt(page, width);
    for (const [title, part] of [['Weekly review'], ['2 more for any day'], ['Tomorrow', nextDays(page).first()]]) {
      const one = part ?? row(page, title);
      await one.scrollIntoViewIfNeeded();
      const box = await one.boundingBox();
      // Compared in whole pixels. Rows sit on fractions of a pixel and the browser scrolls in
      // whole pixels, so a row brought into view can stay a fraction of a pixel over an edge
      // (its bottom at 900.08 in a window of 900, with the wider font of GitHub's machines).
      // Less than one pixel over an edge counts as reached. One pixel or more does not.
      assert(box && Math.ceil(box.x) >= 0 && Math.floor(box.x + box.width) <= width &&
        Math.ceil(box.y) >= 0 && Math.floor(box.y + box.height) <= height,
        `"${title}" can be reached at ${width}`);
    }
    await shot(page, 'home-' + width);
  }
  console.log('Home: today and the next days on phone, tablet and desktop passed');

  // "Today" in Reminders is the same day as on Home.
  await page.goto(origin + '/#reminder');
  await openFilters(page);
  await page.getByRole('tab', { name: 'Today' }).click();
  await page.getByLabel('Toggle reminder: Someday list', { exact: true }).waitFor({ state: 'detached' });
  const filtered = await page.getByLabel(/^Toggle reminder: /).evaluateAll(all => all
    .filter(one => !one.closest('.completed-drawer')).map(one => one.getAttribute('aria-label').slice(17)));
  await openDays(page, origin);
  assert.deepEqual(filtered.sort(), (await today(page))
    .filter(line => !line.includes('any day')).map(line => line.split(' | ')[0]).sort(), 'The Today filter lists the same');

  // A tick right on Home: it can be seen, it is saved, the line goes, and "Undo" brings it back to its place.
  const isDone = title => page.evaluate(([key, wanted]) => JSON.parse(localStorage.getItem(key))
    .find(saved => saved && saved.title === wanted).completed, [REMINDERS, title]);
  const before = await today(page);
  await page.locator('.days').getByLabel('Toggle reminder: Water plants', { exact: true }).click();
  const word = page.getByRole('status').filter({ hasText: 'Done: Water plants' });
  await word.waitFor();
  await todayRow(page, 'Water plants').waitFor({ state: 'detached' });
  assert.equal(await isDone('Water plants'), true, 'A tick on Home is saved');
  assert.deepEqual(await today(page), before.filter(line => line !== 'Water plants'), 'Nothing else in the list moves');
  await word.getByRole('button', { name: 'Undo', exact: true }).click();
  await todayRow(page, 'Water plants').waitFor();
  assert.equal(await isDone('Water plants'), false, '"Undo" takes the tick back');
  assert.deepEqual(await today(page), before, 'and brings the line back to its place');
  console.log('Home: a tick right in the list, and "Undo", passed');

  // A row opens its reminder on top of the list. Ticking it there takes it off the list, and the number says so.
  await row(page, 'Call the bank').click();
  const tick = onTop(page).getByLabel('Toggle reminder: Call the bank', { exact: true });
  await tick.waitFor();
  await tick.click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))
    .some(saved => saved && saved.title === 'Call the bank' && saved.completed), REMINDERS);
  await openHome(page, origin);
  assert.equal(await count(page), '8 tasks left');
  await openToday(page);
  assert.equal(await page.locator('.days').getByText('Call the bank').count(), 0, 'A ticked reminder leaves the list');
  assert.equal(await said(page).innerText(), 'Eight things today, the next at 12:30 PM.');
  console.log('Home: a row opens its reminder and a ticked reminder leaves the list passed');

  // Home stays open and lunch time passes. Nobody presses refresh.
  await page.clock.fastForward('03:06:00');
  await todayRow(page, 'Team lunch').getByText('since 12:30 PM').waitFor();
  assert.deepEqual((await today(page)).slice(3, 7), [
    'Vitamins | since 8:00 AM | late',
    'Stand-up | since 9:00 AM | late',
    'Team lunch | since 12:30 PM | late',
    'Water plants'
  ]);
  await said(page).getByText('Eight things today.', { exact: true }).waitFor();

  // Still open at midnight: today's leftovers become late and tomorrow becomes today.
  assert.equal(await todayRow(page, 'Dentist').count(), 0, 'Before midnight the dentist is not under Today');
  await page.clock.fastForward('11:35:00');
  await todayRow(page, 'Dentist').getByText('2:30 PM').waitFor();
  await todayRow(page, 'Team lunch').getByText('since yesterday').waitFor();
  await said(page).getByText('Ten things today, the next at 8:00 AM.').waitFor();
  console.log('Home updating by itself when a time passes and at midnight passed');

  // What this day leaves saved on the device is what the next morning starts from.
  const saved = JSON.parse(await page.evaluate(key => localStorage.getItem(key), REMINDERS));
  return { context, errors, left, saved };
}

/** The next morning, opened afresh. Only the three newest late ones are named and the rest are counted. */
async function theNextMorning(browser, origin, saved) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, saved, at(7, 30, 24));
  assert.equal(await count(page), '10 tasks today');
  await openToday(page);
  assert.deepEqual(await today(page), [
    'Stand-up | since yesterday | late',
    'Team lunch | since yesterday | late',
    'Buy milk | since yesterday | late',
    '3 more from before',
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Water plants',
    'Pack bag',
    'Someday list | any day | on time',
    '2 more for any day'
  ]);
  assert.deepEqual(await tomorrow(page), ['Vitamins | 8:00 AM | on time']);
  assert.equal(await said(page).innerText(), 'Ten things today, the next at 8:00 AM.');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await resize(page, { width, height });
    await fitsAt(page, width);
  }
  await shot(page, 'home-next-morning');
  console.log('Home the next morning: late from earlier days, counted and in order passed');

  return { context, errors, left };
}

/** A day with more reminders than the list has room for: the one still ahead is not the one left out. */
async function aCrowdedDay(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, crowded(), at(18, 30));
  await openToday(page);
  const rows = await today(page);
  assert.equal(rows.length, 9, 'Eight reminders, and the count of the rest');
  assert.deepEqual([rows[0], ...rows.slice(-3)], [
    'At 11 | since 11:00 AM | late',
    'At 17 | since 5:00 PM | late',
    'At 19 | 7:00 PM | on time',
    '1 more today'
  ]);
  assert.equal(await said(page).innerText(), 'Nine things today, the next at 7:00 PM.');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await resize(page, { width, height });
    await fitsAt(page, width);
    await todayRow(page, 'At 19').scrollIntoViewIfNeeded();
    const box = await todayRow(page, 'At 19').boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height,
      `"At 19" can be reached at ${width}`);
  }
  await shot(page, 'home-crowded');
  console.log('Home on a crowded day: the reminder still ahead stays in the list passed');
  return { context, errors, left };
}

/** Saved reminders that are damaged do not take the days away, and the good ones still show. */
async function withDamagedReminders(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, damaged(), at(9, 25));
  assert.equal(await count(page), '3 tasks today');
  await openToday(page);
  assert.deepEqual(await today(page), [
    'Team lunch | 12:30 PM | on time',
    'Number for a date',
    'Time that is not a time',
    'Broken schedule | any day | on time'
  ]);
  assert.equal(await said(page).innerText(), 'Three things today, the next at 12:30 PM.');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await resize(page, { width, height });
    await fitsAt(page, width);
  }
  console.log('Home with damaged reminders passed');
  return { context, errors, left };
}

/** Waits until a part has stopped moving. */
async function staysInPlace(page, part) {
  let last;
  for (let tries = 0; tries < 60; tries += 1) {
    const now = JSON.stringify(await part.boundingBox());
    if (now === last) return;
    last = now;
    await page.waitForTimeout(80);
  }
  assert.fail(`It still moves: ${last}`);
}

/** Makes the window this big, and waits until the page is. On a slow machine it is drawn in the old size for a moment. */
async function resize(page, { width, height }) {
  await page.setViewportSize({ width, height });
  await page.waitForFunction(([wide, high]) => {
    const dock = document.querySelector('.ws-mobile-dock');
    return innerWidth === wide && innerHeight === high && document.querySelector('.ws-shell').getBoundingClientRect().width === wide
      && Boolean(dock?.checkVisibility()) === wide < 960;
  }, [width, height]);
}

/** Every part of Home, as it lies on the screen. */
const lay = () => {
  const box = part => {
    if (!part) return null;
    const { left, right, top, bottom, width, height } = part.getBoundingClientRect();
    return { left, right, top, bottom, width, height };
  };
  const all = selector => [...document.querySelectorAll(selector)].map(box);
  const [body, stage] = ['.ws-stage-body', '.ws-stage'].map(selector => document.querySelector(selector));
  return {
    sideways: document.documentElement.scrollWidth - innerWidth, below: body.scrollHeight - body.clientHeight,
    stage: { ...box(stage), right: box(stage).left + body.clientWidth + body.offsetLeft }, end: box(body).bottom, bar: box(document.querySelector('.ws-bar')),
    sky: box(document.querySelector('.sky')), words: all('.home-date, .home-greeting, .home-count, .home-start'), line: box(document.querySelector('.home .pill')), foot: box(document.querySelector('.home-footer-row')),
    boat: box(document.querySelector('.sea-boat > svg')), isles: all('.sea-isle')
  };
};

/**
 * The line stands in the middle of the window, between its upper edge and the buttons below, so there is as much room
 * below it as above. Only where the words above need more than half of a low window does it stand lower, and then those
 * words begin as high as they can: `first` is the first one that is not in the line of the bar. From `enough` on there is
 * always enough room, for a greeting of one line, or of two with a name.
 */
function inTheMiddle({ line, end, first }, width, height, enough = 740) {
  const off = (line.top + line.bottom) / 2 - end / 2;
  // A phone that lies on its side has not even room for the words, so the page can be scrolled there.
  const isLow = height < enough && first.top <= 60 && off > 0 && (off <= 110 || height < 500);
  assert(Math.abs(off) <= 2 || isLow, `The line stands in the middle at ${width} and ${height}, not ${off}px beside it: ${JSON.stringify({ line, end, first })}`);
}

/** On a phone the date is in the line of the bar, and touches none of the signs there. */
async function theDateIsFree(page, width) {
  const signs = await page.locator('.ws-bar :is(button, a)').evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON()).filter(one => one.width));
  const date = await page.locator('.home-date').evaluate(one => {
    const words = document.createRange();
    words.selectNodeContents(one);
    return words.getBoundingClientRect().toJSON();
  });
  assert(date.top >= 0 && signs.every(one => one.right <= date.left || one.left >= date.right || one.bottom <= date.top + 4), `The date is free at ${width}: ${JSON.stringify([date, signs])}`);
}

/** The picture reaches every edge, and the few words stand in its middle and above the land. */
async function thePicture(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, few(), at(9, 25));
  await page.locator('.sea-hills').waitFor();
  assert.equal(await count(page), '2 tasks left');
  assert.equal(await page.locator('.sea-boat').evaluate(boat => Math.round(100 * boat.style.getPropertyValue('--sailed'))), 33,
    'The boat is as far as the day is done');
  for (const [width, height] of [[320, 568], [375, 667], [844, 390], ...SIZES, [1920, 1080]]) {
    await resize(page, { width, height });
    await page.locator(width < 960 ? '.ws-mobile-dock' : '.ws-sidebar').waitFor();
    await settled(page);
    const seen = await page.evaluate(lay);
    const { stage, sky, words, line, foot, boat, isles } = seen;
    const where = `at ${width}: ${JSON.stringify(seen)}`;
    assert(seen.sideways <= 0, 'No sideways scroll ' + where);
    assert(Math.abs(sky.left - stage.left) <= 1 && Math.abs(sky.right - stage.right) <= 1, 'The picture reaches from edge to edge ' + where);
    assert(sky.top <= seen.bar.bottom + 1 && sky.bottom >= seen.end - 1, 'It begins right below the bar, which has the colour of the sky, and ends with the page ' + where);
    const middle = (sky.left + sky.right) / 2;
    assert(words.length === 4 && words.every(word => Math.abs((word.left + word.right) / 2 - middle) <= 2), `Every line stands in the middle, ${middle} ${where}`);
    assert(words.every((word, i) => word.left >= sky.left && word.right <= sky.right && (i === 0 || word.top >= words[i - 1].bottom - 6)), 'One below the other, and none is cut ' + where);
    await theDateIsFree(page, width);
    inTheMiddle({ line, end: seen.end, first: words[width <= 700 && width > 340 ? 1 : 0] }, width, height);
    // The line stands below the button, with a little air, and is no wider than one can read.
    const air = line.top - words[3].bottom;
    assert(Math.abs((line.left + line.right) / 2 - middle) <= 2 && line.left >= sky.left + 8 && line.width <= 760 && line.height >= 48 && air >= 12 && air <= 60, 'The line stands below the button ' + where);
    // Everything is seen at once. Only a phone that lies on its side has too little room for the picture as well.
    if (height >= 500) {
      assert(seen.below <= 0, 'Nothing has to be scrolled ' + where);
      assert(line.bottom <= boat.top, 'All words are in the sky, and the line too, above the boat ' + where);
      assert(line.bottom <= foot.top + 1, 'The line stands above the foot ' + where);
      assert(isles[0].top > words.at(-1).top && foot.bottom <= seen.end && boat.left >= sky.left && boat.right <= sky.right, 'The boat and the land are in sight ' + where);
    }
    // The button is easy to hit, and it is the only one that is filled.
    assert(words[3].height >= 48 && words[3].width >= 160 && words[2].height >= 44, 'A thumb hits both of them ' + where);
    await shot(page, 'home-picture-' + width);
  }

  // Behind the number: a press on a day shows it, and the row stays where it is. So the next press meets what one aims at.
  await resize(page, { width: 1440, height: 900 });
  await openToday(page);
  await settled(page);
  const place = async () => (await nextDays(page).first().boundingBox()).y;
  const before = await place();
  await nextDays(page).nth(2).click();
  await page.getByRole('heading', { name: 'Saturday, December 26', exact: true }).waitFor();
  assert.deepEqual(await read(page, 'Saturday, December 26'), ['Nothing planned yet.']);
  assert.equal(await place(), before, 'The days stay where they are');
  await nextDays(page).nth(2).click();
  await page.getByRole('group', { name: 'Today', exact: true }).waitFor();
  for (const [width, height] of [[320, 568], ...SIZES]) {
    await resize(page, { width, height });
    const days = await page.locator('.next-day').evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON()).filter(box => box.width));
    assert(days.length === (width < 360 ? 4 : width <= 700 ? 5 : 6) && days.every(day => day.top === days[0].top && day.height >= 44 && day.left >= 0 && day.right <= width),
      `The next days stand in one row at ${width}: ${JSON.stringify(days)}`);
  }
  await onTop(page).locator('.leaf-back').click();
  await page.locator('.leaf-place').first().waitFor({ state: 'detached' });

  // In the evening the moon comes up, without anybody loading the page again.
  const sky = () => page.evaluate(() => [document.body.dataset.sky, getComputedStyle(document.querySelector('.sky')).backgroundImage]);
  const morning = await sky();
  await page.clock.fastForward('08:00:00');
  await page.waitForFunction(() => document.body.dataset.sky === 'moon');
  const evening = await sky();
  assert.deepEqual([morning[0], evening[0]], ['sun', 'moon']);
  assert.notEqual(morning[1], evening[1], 'The evening has colours of its own');
  assert.equal(await page.locator('.home-greeting').innerText(), 'Good evening');
  console.log('Home: the picture from edge to edge, the words in its middle, the next days and the evening passed');
  return { context, errors, left };
}

/** The words stand on a sky that is dark, bright or in between, right down to where the sun comes up. */
async function theWordsOnIt(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, few(), at(9, 25));
  await page.locator('.sea-hills').waitFor();
  await readableOnThePicture(page, [[360, 640], [1440, 900]]);
  // The same with nothing planned, and while two minutes run.
  for (const [reminders, isRunning] of [[[]], [[reminder('Finish the essay', once(TODAY))], true]]) {
    const other = await openWorkspace(browser, origin, reminders, at(9, 25));
    await other.page.locator('.sea-hills').waitFor();
    if (isRunning) {
      await other.page.locator('.home-start').click();
      await other.page.getByRole('dialog', { name: 'A good place to start' }).waitFor();
      await other.page.keyboard.press('Escape');
      await other.page.locator('.start-page').waitFor({ state: 'detached' });
      await other.page.locator('.home-start').getByText('Go on').waitFor();
    }
    await settled(other.page);
    await readableOnThePicture(other.page, [[360, 640]]);
    errors.push(...other.errors);
    left.push(...other.left);
    await other.context.close();
  }
  console.log('Home: every word on the picture can be read, in all looks, light and dark, by sun and by moon, passed');
  return { context, errors, left };
}

/** In the page: greets somebody with this name, and says which words lie on the sun or the moon then. */
const onTheMoon = ([name, mode, sky]) => {
  Object.assign(document.body.dataset, { activeMode: mode, sky });
  document.querySelector('.home-greeting').textContent = `Good ${sky === 'moon' ? 'evening' : 'afternoon'}${name}`;
  const orb = document.querySelector('.sea-orb').getBoundingClientRect();
  const texts = document.createTreeWalker(document.querySelector('.home'), NodeFilter.SHOW_TEXT);
  const hit = [];
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    if (!text.data.trim() || text.parentElement.closest('.sky, .sr-only, .btn, .pill')) continue; // The last two have a ground of their own.
    const range = document.createRange();
    range.selectNodeContents(text);
    // A line is higher than its letters.
    for (const { left, right, top, bottom, height } of range.getClientRects())
      if (right > orb.left && left < orb.right && bottom - height * 0.18 > orb.top && top + height * 0.18 < orb.bottom) hit.push(text.data.trim());
  }
  return hit;
};

/** The sun and the moon keep clear of all words, also of a long name, and a very wide window is filled to its edge. */
async function theMoonAside(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, few(), at(9, 25));
  await page.locator('.sea-hills').waitFor();
  const hits = [];
  for (const [width, height] of [[320, 568], [360, 740], [375, 667], [390, 844], [430, 932], [600, 960], [768, 1024], [820, 1180], [844, 390], [1024, 768], [1440, 900]]) {
    await resize(page, { width, height });
    await page.locator(width < 960 ? '.ws-mobile-dock' : '.ws-sidebar').waitFor();
    for (const name of ['', ', Mia', ', Jonathan', ', Maximiliana-Sophie', ', Bartholomew Montgomery']) for (const mode of ['light', 'dark']) for (const sky of ['sun', 'moon'])
      for (const words of await page.evaluate(onTheMoon, [name, mode, sky])) hits.push(`${width}, ${mode}, ${sky}: ${words}`);
  }
  assert.deepEqual(hits, [], 'No words lie on the sun or the moon');
  // A name takes a second line on a phone. The line to type in still stands above the boat, also between the bars of a browser.
  for (const [width, height] of [[360, 640], [375, 667], [390, 664], [390, 844], [430, 740]]) {
    await resize(page, { width, height });
    const [line, boat] = await page.evaluate(() => {
      document.querySelector('.home-greeting').textContent = 'Good afternoon, Karthik';
      return ['.home .pill', '.sea-boat > svg'].map(part => document.querySelector(part).getBoundingClientRect().toJSON());
    });
    assert(line.bottom <= boat.top, `The line stands above the boat at ${width} and ${height}: ${line.bottom}, ${boat.top}`);
  }
  await resize(page, { width: 5120, height: 1440 });
  await page.waitForFunction(() => Math.abs(document.querySelector('.sky').getBoundingClientRect().right - innerWidth) <= 1);
  console.log('Home: the moon keeps clear of long names, and a very wide window is full, passed');
  return { context, errors, left };
}

/**
 * A cheap phone shows the picture together with the words, because it is asked for before the page is drawn.
 * And nothing big in it is see-through or filtered as a whole: a browser paints that twice.
 */
async function theLightPicture(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, few(), at(9, 25));
  await page.waitForLoadState('networkidle');
  // The page says itself when its words are there, and the files come in the order in which they were asked for.
  const order = [];
  page.on('request', request => order.push(new URL(request.url()).pathname));
  await page.exposeFunction('homeIsDrawn', () => { order.push('drawn'); });
  await page.addInitScript(() => {
    new MutationObserver((_, watch) => {
      if (!document.querySelector('.home h1')) return;
      window.homeIsDrawn();
      watch.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await page.locator('.sea-hills').waitFor();
  await until(() => order.includes('drawn'), 'Home is drawn');
  const picture = order.findIndex(file => file.startsWith('/assets/Sea-'));
  assert(picture >= 0 && picture < order.indexOf('drawn'), `The picture is asked for before the page is drawn: ${order.join(' ')}`);
  await page.evaluate(() => Promise.all(document.querySelector('.sea').getAnimations().map(({ finished }) => finished)));
  const heavy = await page.evaluate(looks => looks.flatMap(look => {
    document.body.dataset.themePalette = look;
    return [...document.querySelectorAll('.sky, .sky *')].filter(part => {
      const [{ opacity, filter }, { width, height }] = [getComputedStyle(part), part.getBoundingClientRect()];
      return (filter !== 'none' || opacity < 1) && width * height > 200 * 200;
    }).map(part => `${look}: ${part.getAttribute('class') ?? part.outerHTML.slice(0, 80)}`);
  }), ['velvet', 'monochrome', 'classic', 'matcha', 'sandstone', 'lavender']);
  assert.deepEqual(heavy, [], 'Nothing big is painted twice');
  console.log('Home: the picture is asked for first and is light to paint passed');
  return { context, errors, left };
}

/** The picture, only the colours of the look, or plain white and black: chosen in Settings, and there from the first moment. */
async function theBackground(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, few(), at(9, 25));
  const row = page.getByRole('group', { name: 'Background', exact: true });
  const behind = () => page.evaluate(() => [getComputedStyle(document.body).backgroundColor, document.querySelectorAll('.sky').length]);
  const choose = async name => {
    await page.goto(origin + '/#settings');
    await row.getByRole('button', { name, exact: true }).click();
    await row.getByRole('button', { name, exact: true, pressed: true }).waitFor();
    await openHome(page, origin);
  };
  await resize(page, { width: 1440, height: 800 });
  const [colours] = await behind();
  await choose('Only colors');
  assert.deepEqual(await behind(), [colours, 0], 'The colours stay and the picture goes');
  // The line stands in the middle there too, also below a name that takes a second line.
  for (const [width, height] of [[390, 844], [430, 932], [820, 1180], [1440, 800], [1366, 768], [1920, 1080], [390, 664], [360, 640], [1366, 650], [1024, 600]]) {
    await resize(page, { width, height });
    await theDateIsFree(page, width);
    for (const greeting of ['Good morning', 'Good morning, Karthik']) {
      const seen = await page.evaluate(greeting => {
        document.querySelector('.home-greeting').textContent = greeting;
        const [line, first, page] = ['.home .pill', innerWidth <= 700 ? '.home-greeting' : '.home-date', '.ws-stage-body'].map(part => document.querySelector(part).getBoundingClientRect().toJSON());
        return { line, first, end: page.bottom };
      }, greeting);
      inTheMiddle(seen, width, height, greeting.includes(',') ? 840 : 740);
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await choose('Plain');
  assert.deepEqual(await behind(), ['rgb(255, 255, 255)', 0], 'Plain is white by day');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.body.dataset.activeMode === 'dark');
  assert.deepEqual(await behind(), ['rgb(0, 0, 0)', 0], 'and black by night');
  await page.reload();
  await page.locator('.home-count').waitFor();
  assert.deepEqual(await behind(), ['rgb(0, 0, 0)', 0], 'It is kept');
  await choose('Picture');
  await page.locator('.sky .sea-hills').waitFor();
  assert.equal(await page.evaluate(() => document.body.dataset.themePalette), 'velvet', 'The look from before is back');

  // A picture that does not arrive takes nothing else away.
  await page.route('**/assets/Sea-*', route => route.abort());
  await page.reload();
  await page.locator('.home-count').waitFor();
  assert.deepEqual([await count(page), await page.locator('.sky').count(), await page.locator('.sea').count()], ['2 tasks left', 1, 0]);
  console.log('Home: the picture, only colours, or plain, kept and without a flash passed');
  return { context, errors, left };
}

/** Nothing is planned: Home offers to plan today, and there are three ways to begin. The first one goes on with the last note. */
async function theWaysToBegin(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, [], at(9, 25), { [NOTES]: twoNotes() });
  assert.deepEqual([await count(page), await page.locator('.home-start').innerText()], ['Nothing planned today', 'Plan today']);
  await page.locator('.home-start').click();
  const ways = page.getByRole('group', { name: 'Ways to begin', exact: true }).getByRole('button');
  const way = name => ways.filter({ hasText: name });
  await way('Weekend trip').waitFor();
  assert.deepEqual(await ways.allInnerTexts(), [`Go on with “${TRIP}”`, 'Plan my week', 'Just focus, 25 minutes']);
  assert.equal(await said(page).innerText(), 'Nothing planned for today.');
  for (const [width, height] of [[320, 640], ...SIZES, [1920, 1080]]) {
    await resize(page, { width, height });
    await page.locator(width < 960 ? '.ws-mobile-dock' : '.ws-sidebar').waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No sideways scroll at ' + width);
    const boxes = await ways.evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON()));
    assert(boxes.every(box => box.height >= 36 && box.left >= 0 && box.right <= width && box.bottom <= height - 60), `All three are in sight at ${width}: ${JSON.stringify(boxes)}`);
    await shot(page, 'home-free-' + width);
  }
  await way('Plan my week').click();
  await page.getByRole('textbox', { name: 'New primary reminder', exact: true }).waitFor();
  await page.goBack();
  // With the keyboard: it opens exactly this note, although another one was changed later. What was next in it is
  // ticked right there.
  await way('Weekend trip').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: TRIP, exact: true }).waitFor();
  await page.getByLabel('Note contents', { exact: true }).getByRole('checkbox').last().click();
  await page.waitForFunction(key => !JSON.parse(localStorage.getItem(key)).find(({ id }) => id === 'note-trip').html.includes('data-checked="false"'), NOTES);
  await page.goBack();
  // Now nothing is left to tick, so the same note opens ready to write in.
  await way('Weekend trip').click();
  await writingIn(page, TRIP);
  await page.goBack();
  await way('Weekend trip').waitFor();
  // Another tab deletes it, and the button is pressed before the news of that has come. It leads to the list then, and
  // never to an empty page.
  await page.evaluate(() => {
    const tell = window.dispatchEvent;
    window.dispatchEvent = event => event.type === 'playground:notes-updated' || tell.call(window, event);
  });
  const other = await context.newPage();
  await other.goto(origin + '/#notes');
  await other.getByRole('button', { name: 'Delete note: ' + TRIP, exact: true }).press('Enter');
  await other.waitForFunction(key => JSON.parse(localStorage.getItem(key)).length === 1, NOTES);
  // The copy in localStorage is there at once. The tab stays open until the database has it too.
  await other.waitForFunction(() => !localStorage.getItem('karthik_pg_pending_idb_v1'));
  await other.close();
  await way('Weekend trip').click();
  await page.getByRole('list', { name: 'Saved notes', exact: true }).waitFor();
  assert.deepEqual(await page.locator('.note-library-card .row-title').allInnerTexts(), ['Garden'], 'The list shows what is still there');
  await page.goBack();
  await way('Garden').waitFor();
  await way('Just focus').click();
  await page.getByRole('timer').getByText('25:00').waitFor();
  await page.goBack();

  // The first thing somebody types takes their place, and the field keeps the keyboard.
  const field = lineOfToday(page);
  await field.fill('Call Sam');
  await field.press('Enter');
  await todayRow(page, 'Call Sam').waitFor();
  assert.equal(await ways.count(), 0, 'With something to do the ways to begin are gone');
  assert(await field.evaluate(one => one === document.activeElement), 'The keyboard stays in the field');
  console.log('Home: three ways to begin when nothing is planned passed');
  return { context, errors, left };
}

/** What the white line finds says its day like a person. A note started there opens, and what is written is saved. */
async function aStartedNote(browser, origin) {
  const late = reminder('Send the December invoice', once('2026-12-22', '17:00'),
    { tag: 'Urgent', subReminders: [{ id: 'number', title: 'Look up the invoice number', completed: false }] });
  const { context, page, errors, left } = await openWorkspace(browser, origin, [late, ...few()], at(9, 25));
  await openToday(page);
  const field = lineOfToday(page);
  const found = page.locator('.universal-result-btn', { hasText: 'Send the December invoice' });
  const panel = page.locator('.today .universal-search-results');
  for (const width of [320, 390, 1440]) {
    // Every device types it anew. Only then does the page make room for what is found.
    await field.fill('');
    await resize(page, { width, height: 844 });
    await onTop(page).locator('.leaf-body').evaluate(body => body.scrollTo(0, 0));
    await field.fill('invoice');
    await found.waitFor();
    await staysInPlace(page, panel);
    const parts = await found.locator('.found-title, small').evaluateAll(all => all.map(part => {
      const { left, top, bottom } = part.getBoundingClientRect();
      return { words: part.innerText, isWhole: part.scrollWidth <= part.clientWidth, left, top, bottom };
    }));
    assert.deepEqual(parts.map(({ words }) => words), ['Send the December invoice', 'Yesterday, 5:00 PM, Urgent', 'Step: Look up the invoice number']);
    // On a phone the time goes right below the title, so that this can be read, and the step right below the time.
    const [title, when, step] = parts;
    const isBelow = (one, other) => one.left === other.left && Math.abs(one.top - other.bottom) < 4;
    assert(parts.every(part => part.isWhole) && (width < 700 ? isBelow(when, title) && isBelow(step, when) : when.left > title.left && isBelow(step, title)),
      `At ${width}: ${JSON.stringify(parts)}`);
    // Enter does the first line, and this one is called that. The letters of a phone cover the lower half of the page,
    // so there the line went up to the top. On a big screen everything that was found is in sight.
    const firstLine = async () => (await page.locator('.universal-result-btn').evaluateAll(all => all.map(line =>
      ({ words: line.innerText, isLit: line.classList.contains('is-active'), bottom: line.getBoundingClientRect().bottom }))))[0];
    // The page begins to slide only when the browser has told how big the list is. Before that it stands still as well.
    const lowest = width < 700 ? 844 / 2 : 844;
    const isThere = async () => {
      const { y, height } = await panel.boundingBox();
      return (await firstLine()).bottom < lowest && (width < 700 || y + height <= 844);
    };
    for (let tries = 0; tries < 60 && !await isThere(); tries += 1) await page.waitForTimeout(80);
    await staysInPlace(page, panel);
    const first = await firstLine();
    const [line, all] = [await field.boundingBox(), await panel.boundingBox()];
    assert(first.isLit && first.words.startsWith('Send the December invoice') && line.y > 58 && first.bottom < lowest,
      `At ${width}: ${JSON.stringify({ first, line })}`);
    assert(width < 700 || all.y + all.height <= 844, `At ${width} all that was found is in sight: ${JSON.stringify(all)}`);
    await shot(page, 'home-found-' + width);
  }
  const offer = page.getByRole('button', { name: 'Write it as a note', exact: true });
  await field.fill('lunch  with the plumber');
  await offer.waitFor();
  // The two that were found only have one of these words each, so they come after what these can become.
  assert.deepEqual(await page.locator('.universal-result-btn .found-title').evaluateAll(all => all.map(one => one.textContent)),
    ['Remind me: Lunch with the plumber', 'Write it as a note', 'Send the December invoice', 'Team lunch']);
  for (const [width, height] of [[320, 640], ...SIZES]) {
    await resize(page, { width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No sideways scroll at ' + width);
    await offer.scrollIntoViewIfNeeded();
    const box = await offer.boundingBox();
    assert(box.height >= 32 && box.x >= 0 && box.x + box.width <= width && Math.floor(box.y + box.height) <= height, `The line can be reached at ${width}`);
    await shot(page, 'home-write-' + width);
  }
  // One step down from the first line.
  await field.press('ArrowDown');
  await field.press('Enter');
  await writingIn(page, 'Lunch with the plumber');
  await page.keyboard.type('Ask about the tap.');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))[0].html.includes('Ask about the tap.'), NOTES);
  const saved = await page.evaluate(keys => keys.map(key => JSON.parse(localStorage.getItem(key)).map(({ title }) => title)), [NOTES, REMINDERS]);
  assert.deepEqual(saved, [['Lunch with the plumber'], [late, ...few()].map(({ title }) => title)], 'It is one note, and no reminder');
  await page.goBack();
  await field.waitFor();
  assert.equal(await field.inputValue(), '', 'The field is empty again');
  console.log('Home: a note started in the field below the greeting passed');
  return { context, errors, left };
}

/** One sees why something was found, also on a small phone and with large letters: the found word is in sight below the title. */
async function theFoundWord(browser, origin) {
  const trip = { id: 'trip', title: 'Weekend', createdAt: 1, updatedAt: 1, html:
    '<p>We take the early train on Saturday. If the weather turns bad before noon we visit the museum with Anna, and the lake on Sunday.</p>' };
  const plan = reminder('Plan the trip', null,
    { subReminders: [{ id: 'ask', title: 'Ask Anna on the phone when she last went to the museum', completed: false }] });
  const { context, page, errors, left } = await openWorkspace(browser, origin, [plan], at(9, 25), { [NOTES]: [trip] });
  await openToday(page);
  await lineOfToday(page).fill('museum');
  for (const width of [320, 390, 1440]) {
    await resize(page, { width, height: 844 });
    for (const size of [100, 200]) {
      await page.evaluate(percent => { document.documentElement.style.fontSize = percent + '%'; }, size);
      // When the window has just changed, the page still arranges itself. What counts is how it comes to rest.
      await page.locator('.found-below').first().evaluate(line => new Promise(rests => {
        const look = was => {
          const { left, right, top } = line.getBoundingClientRect();
          const now = [left, right, top].join();
          return now === was ? rests() : setTimeout(look, 60, now);
        };
        look();
      }));
      const lines = await page.locator('.found-below').evaluateAll(all => all.map(line => {
        const [word, box] = [line.querySelector('mark'), line].map(part => part.getBoundingClientRect());
        // The "…" at the end of the last row takes the place of a letter or two.
        const { fontSize, lineHeight } = getComputedStyle(line);
        const dots = box.bottom - word.bottom < word.height / 2 ? parseFloat(fontSize) : 0;
        return { words: line.innerText, isSeen: word.right <= box.right - dots && word.bottom <= box.bottom + 1, rows: Math.round(box.height / parseFloat(lineHeight)) };
      }));
      assert(lines.length === 2 && lines.every(({ isSeen, rows }) => isSeen && rows <= size / 100), `At ${width} and ${size} %: ${JSON.stringify(lines)}`);
      await shot(page, `home-found-word-${width}-${size}`);
    }
  }
  console.log('Home: the found word is in sight below the title passed');
  return { context, errors, left };
}

/** What somebody types is what is saved, "Undo" gives it back, and what is too long for a reminder becomes a note. */
async function theTypedWords(browser, origin) {
  const long = 'Ask the landlord about the heating, the window and the door. '.repeat(5).trim();
  const late = reminder('Write to the family about the summer, the tickets and the house. '.repeat(5).trim(), once('2026-12-22', '17:00'));
  const { context, page, errors, left } = await openWorkspace(browser, origin, [late, ...few()], at(9, 25));
  await page.locator('.home-start').click();
  await page.locator('.start-title').filter({ hasText: 'Write to the family' }).waitFor();
  for (const [width, height] of [[320, 640], ...SIZES]) {
    await page.setViewportSize({ width, height });
    // A very long title leaves "Done" in sight. The page needs a moment to arrange itself.
    await page.waitForFunction(() => {
      const { top, bottom } = document.querySelector('.start-done').getBoundingClientRect();
      return top > 0 && bottom < innerHeight - 8;
    });
  }
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('.start-page').waitFor({ state: 'detached' });
  await openToday(page);
  await shot(page, 'home-long-title');
  const field = lineOfToday(page);
  const titles = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).map(({ title }) => title), REMINDERS);
  const before = await titles();
  for (const [words, title = words] of [
    ['7 eggs'], ['Read https://www.youtube.com/watch?v=abc123'], ['Ask the ER nurse: is it done?'], ['Sun cream for Mia'], [long],
    ['2 tickets for Mia tomorrow at 3pm', '2 tickets for Mia']
  ]) {
    await field.fill(words);
    await page.getByRole('button', { name: `Remind me: ${title}` }).waitFor();
    await field.press('Enter');
    await page.waitForFunction(() => document.querySelector('.today .universal-search-input').value === '');
    assert.deepEqual(await titles(), [title, ...before], `"${words}" is saved as it was typed`);
    await page.locator('.said').getByRole('button', { name: 'Undo', exact: true }).click();
    await page.waitForFunction(typed => document.querySelector('.today .universal-search-input').value === typed, words);
    assert.deepEqual(await titles(), before, '"Undo" takes it away again');
  }
  // Half a sentence waits while somebody looks something up, and what was added is not there again.
  const lookUp = async () => {
    await page.goto(origin + '/#notes');
    await field.waitFor({ state: 'detached' });
    await page.goto(origin + '/#home');
    await openToday(page);
    return field.inputValue();
  };
  await field.fill('Call the den');
  assert.equal(await lookUp(), 'Call the den', 'Half a sentence is still there');
  await field.press('Enter');
  await page.waitForFunction(() => document.querySelector('.today .universal-search-input').value === '');
  assert.equal(await lookUp(), '', 'What was added is used');

  await field.fill(long.repeat(2));
  const first = page.locator('.universal-result-btn').first();
  assert.match(await first.innerText(), /^Write it as a note/);
  assert.equal(await page.getByRole('button', { name: /^Remind me: / }).count(), 0, 'Only a note has room for all of it');
  await field.press('Enter');
  await writingIn(page, 'Ask the landlord about the heating, the window and the door. Ask the landlord…');
  const [note] = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), NOTES);
  assert.equal(note.html, `<p>${long.repeat(2)}</p>`, 'Every letter is in the note');

  // The field on the Reminders page takes nothing of a paste that is too long, and leads to the note as well.
  await page.goto(origin + '/#reminder');
  const line = page.getByRole('textbox', { name: 'New primary reminder', exact: true });
  await line.fill('Read this');
  await line.fill('Read this ' + long.repeat(2));
  assert.equal(await line.inputValue(), 'Read this');
  await shot(page, 'home-too-long');
  await page.getByRole('button', { name: 'Start a note', exact: true }).click();
  await writingIn(page, 'Read this Ask the landlord about the heating, the window and the door. Ask the…');
  console.log('Home: typed words stay as they were typed, and nothing is cut, passed');
  return { context, errors, left };
}

export async function checkHome(browser, origin) {
  const run = async (name, check) => {
    try {
      const { context, errors, left, saved } = await check();
      await context.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(left, [], 'Home sent nothing off this device');
      return saved;
    } catch (error) {
      error.message = `Home, ${name}: ${error.message}`;
      throw error;
    }
  };
  const saved = await run('a full day', () => aFullDay(browser, origin));
  await run('the next morning', () => theNextMorning(browser, origin, saved));
  await run('a crowded day', () => aCrowdedDay(browser, origin));
  await run('damaged reminders', () => withDamagedReminders(browser, origin));
  await run('the picture', () => thePicture(browser, origin));
  await run('the words on the picture', () => theWordsOnIt(browser, origin));
  await run('the moon', () => theMoonAside(browser, origin));
  await run('the light picture', () => theLightPicture(browser, origin));
  await run('the background', () => theBackground(browser, origin));
  await run('ways to begin', () => theWaysToBegin(browser, origin));
  await run('a started note', () => aStartedNote(browser, origin));
  await run('the found word', () => theFoundWord(browser, origin));
  await run('typed words', () => theTypedWords(browser, origin));
}
