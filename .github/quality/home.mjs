import assert from 'node:assert/strict';

// "Today" and "Tomorrow" on Home must tell the truth about the day: today in time order with
// the times shown, late reminders marked, "Next at" only for something still ahead, and what has
// no day always there. The one on the start card is not listed again, so the two are read together.
// Each workspace here is a guest with made-up reminders and its own clock.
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

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('home-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('home-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

async function openWorkspace(browser, origin, reminders, time) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, reminders]);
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

async function openHome(page, origin) {
  await page.goto(origin + '/#home');
  await page.locator('.days').waitFor();
}

/** What a day shows: each row's title, the text beside it, and whether that text is marked late. */
const read = (page, day) => page.getByRole('list', { name: day, exact: true }).locator('.row-words').evaluateAll(rows =>
  rows.map(row => {
    const due = row.querySelector('.row-when');
    const line = [row.querySelector('.row-title').textContent];
    if (due) line.push(due.textContent, due.classList.contains('is-late') ? 'late' : 'on time');
    return line.join(' | ');
  }));
const today = page => read(page, 'Today');
const tomorrow = page => read(page, 'Tomorrow');
/** The one reminder on the start card, which stands above the list and not in it. */
const onCard = page => page.locator('.do-now-title');
const said = page => page.locator('.day-said');
const row = (page, title) => page.locator('.days .row-words').filter({ hasText: title }).first();
/** A row under Today only. The same title can also stand under Tomorrow, and that must not count. */
const todayRow = (page, title) =>
  page.getByRole('list', { name: 'Today', exact: true }).locator('.row-words').filter({ hasText: title }).first();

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

  // 9:25 in the morning. Late ones first, oldest first. Then today by time. Then no time, then no day.
  // The oldest late one is on the start card.
  assert.equal(await onCard(page).innerText(), 'Renew passport');
  assert.equal(await page.locator('.do-now-detail').innerText(), 'Since Dec 19');
  assert.deepEqual(await today(page), [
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
  assert.deepEqual(await tomorrow(page), [
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Pack bag'
  ]);
  assert.equal(await said(page).innerText(), 'Next at 12:30 PM: Team lunch');
  assert.equal(await page.locator('.days').getByText('Already done').count(), 0, 'A finished reminder is not listed');
  assert.equal(await page.locator('.home').getByText('Monday only').count(), 0, 'A repeat that has not come due is not listed');
  await canBeSeen(page);
  console.log('Home: today in time order with times, late marks, what has no day and what is next passed');

  // The late mark is a different colour as well as a word.
  const colours = await page.evaluate(() => ['.days .row-when.is-late', '.days .row-when:not(.is-late)']
    .map(selector => getComputedStyle(document.querySelector(selector)).color));
  assert.notEqual(colours[0], colours[1], 'Late text has its own colour');

  // Phone, tablet and desktop: nothing runs off the side and every row can be reached.
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
    for (const title of ['Weekly review', '2 more for any day', 'Pack bag']) {
      await row(page, title).scrollIntoViewIfNeeded();
      const box = await row(page, title).boundingBox();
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
  console.log('Home: both days on phone, tablet and desktop passed');

  // "Today" in Reminders is the same day as on Home.
  await page.goto(origin + '/#reminder');
  await page.getByRole('tab', { name: 'Today' }).click();
  await page.getByLabel('Toggle reminder: Someday list', { exact: true }).waitFor({ state: 'detached' });
  const filtered = await page.getByLabel(/^Toggle reminder: /).evaluateAll(all => all
    .filter(one => !one.closest('.completed-drawer')).map(one => one.getAttribute('aria-label').slice(17)));
  await openHome(page, origin);
  assert.deepEqual(filtered.sort(), [await onCard(page).innerText(), ...(await today(page))
    .filter(line => !line.includes('any day')).map(line => line.split(' | ')[0])].sort(), 'The Today filter lists what Home lists');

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

  // A row opens its reminder. Ticking it there takes it off Home.
  await row(page, 'Call the bank').click();
  const tick = page.getByLabel('Toggle reminder: Call the bank', { exact: true });
  await tick.waitFor();
  await tick.click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))
    .some(saved => saved && saved.title === 'Call the bank' && saved.completed), REMINDERS);
  await openHome(page, origin);
  assert.equal(await page.locator('.home').getByText('Call the bank').count(), 0, 'A ticked reminder leaves Home');
  assert.equal(await said(page).innerText(), 'Next at 12:30 PM: Team lunch');
  console.log('Home: a row opens its reminder and a ticked reminder leaves the list passed');

  // Home stays open and lunch time passes. Nobody presses refresh.
  await page.clock.fastForward('03:06:00');
  await todayRow(page, 'Team lunch').getByText('since 12:30 PM').waitFor();
  assert.deepEqual((await today(page)).slice(2, 6), [
    'Vitamins | since 8:00 AM | late',
    'Stand-up | since 9:00 AM | late',
    'Team lunch | since 12:30 PM | late',
    'Water plants'
  ]);
  await said(page).getByText('Any time today: Water plants').waitFor();

  // Still open at midnight: today's leftovers become late and tomorrow becomes today.
  // The dentist is under Tomorrow until then, so the check below can only pass once the day has turned.
  assert.equal(await todayRow(page, 'Dentist').count(), 0, 'Before midnight the dentist is not under Today');
  await page.clock.fastForward('11:35:00');
  await todayRow(page, 'Dentist').getByText('2:30 PM').waitFor();
  await todayRow(page, 'Team lunch').getByText('since yesterday').waitFor();
  await said(page).getByText('Next at 8:00 AM: Vitamins').waitFor();
  console.log('Home updating by itself when a time passes and at midnight passed');

  // What this day leaves saved on the device is what the next morning starts from.
  const saved = JSON.parse(await page.evaluate(key => localStorage.getItem(key), REMINDERS));
  return { context, errors, left, saved };
}

/** The next morning, opened afresh. Only the three newest late ones are named and the rest are counted. */
async function theNextMorning(browser, origin, saved) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, saved, at(7, 30, 24));
  assert.equal(await onCard(page).innerText(), 'Renew passport');
  assert.deepEqual(await today(page), [
    'Stand-up | since yesterday | late',
    'Team lunch | since yesterday | late',
    'Buy milk | since yesterday | late',
    '2 more from before',
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Water plants',
    'Pack bag',
    'Someday list | any day | on time',
    '2 more for any day'
  ]);
  assert.deepEqual(await tomorrow(page), ['Vitamins | 8:00 AM | on time']);
  assert.equal(await said(page).innerText(), 'Next at 8:00 AM: Vitamins');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
  }
  await shot(page, 'home-next-morning');
  console.log('Home the next morning: late from earlier days, counted and in order passed');

  return { context, errors, left };
}

/** A day with more reminders than the list has room for: the one still ahead is not the one left out. */
async function aCrowdedDay(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, crowded(), at(18, 30));
  const rows = [await onCard(page).innerText(), ...await today(page)];
  assert.equal(rows.length, 9, 'Eight reminders, one of them on the card, and the count of the rest');
  assert.deepEqual([rows[0], ...rows.slice(-3)], [
    'At 11',
    'At 17 | since 5:00 PM | late',
    'At 19 | 7:00 PM | on time',
    '1 more today'
  ]);
  assert.equal(await said(page).innerText(), 'Next at 7:00 PM: At 19');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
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
  // The start card has what comes first, as on every other day.
  assert.equal(await onCard(page).innerText(), 'Team lunch');
  assert.deepEqual(await today(page), [
    'Number for a date',
    'Time that is not a time',
    'Broken schedule | any day | on time'
  ]);
  // The card says when it is, so no sentence says it a second time.
  assert.equal(await said(page).count(), 0);
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
  }
  console.log('Home with damaged reminders passed');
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
}
