import assert from 'node:assert/strict';

// Home's "Today & Tomorrow" card must tell the truth about the day: today in time order with
// the times shown, late reminders marked, "Next up" only for something still ahead, and the
// count of reminders with no date always there. Each workspace here is a guest with made-up
// reminders and its own clock.
//
// Jumping that clock leaves it ahead of the browser's own animation clock, so animations that
// start after a jump never end here. The rows of the card do not animate, so they are read
// straight after a jump. Moving between pages does animate, so that is done before the first
// jump, and a new day is also checked on a page loaded afresh.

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
  reminder('Time but no day', { date: null, time: '16:00', repeat: 'none' })
];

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
  await page.locator('.briefing-card').waitFor();
}

/** What a column of the card shows: each row's title, the text beside it, and whether that text is marked late. */
const read = (page, column) => page.locator(`.briefing-col-${column} .briefing-point-btn`).evaluateAll(rows =>
  rows.map(row => {
    const due = row.querySelector('.briefing-point-due');
    const line = [row.querySelector('.briefing-point-label').textContent];
    if (due) line.push(due.textContent, due.classList.contains('is-late') ? 'late' : 'on time');
    return line.join(' | ');
  }));
const today = page => read(page, 'left');
const tomorrow = page => read(page, 'right');
const nudge = page => page.locator('.briefing-card > p');
const row = (page, title) => page.locator('.briefing-point-btn').filter({ hasText: title }).first();

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.locator('.briefing-card').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** The card fits the screen and every row keeps both its title and the text beside it in view. */
async function fitsAt(page, width) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'No sideways scroll at ' + width);
  const problems = await page.locator('.briefing-point-btn').evaluateAll(rows => rows.flatMap(row => {
    const card = row.closest('.briefing-col').getBoundingClientRect();
    const label = row.querySelector('.briefing-point-label').getBoundingClientRect();
    const due = row.querySelector('.briefing-point-due')?.getBoundingClientRect();
    const title = row.textContent;
    const found = [];
    if (label.width < 60) found.push('title squeezed to ' + Math.round(label.width) + 'px: ' + title);
    if (due && (due.left < card.left || due.right > card.right + 0.5)) found.push('time cut off: ' + title);
    if (due && due.left < label.right - 0.5) found.push('time over the title: ' + title);
    return found;
  }));
  assert.deepEqual(problems, [], 'Rows fit at ' + width);
}

/** A full day: order, times, late marks, the no-date count, what is next, and the clock moving on. */
async function aFullDay(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, plenty(), at(9, 25));

  // 9:25 in the morning. Late ones first, oldest first. Then today by time. Then no time.
  assert.deepEqual(await today(page), [
    'Renew passport | Overdue · Dec 19 | late',
    'Send invoice | Overdue · Dec 22 | late',
    'Vitamins | Overdue · 8:00 AM | late',
    'Stand-up | Overdue · 9:00 AM | late',
    'Team lunch | 12:30 PM | on time',
    'Call the bank | 3:00 PM | on time',
    'Water plants',
    'Buy milk',
    '3 reminders with no date'
  ]);
  assert.deepEqual(await tomorrow(page), [
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Pack bag'
  ]);
  assert.equal(await nudge(page).innerText(), 'Next up: "Team lunch" (12:30 PM)');
  assert.equal(await page.locator('.briefing-card').getByText('Already done').count(), 0, 'A finished reminder is not listed');
  console.log('Home: today in time order with times, late marks, no-date count and what is next passed');

  // The late mark is a different colour as well as a word.
  const colours = await page.evaluate(() => ['.briefing-point-due.is-late', '.briefing-point-due:not(.is-late)']
    .map(selector => getComputedStyle(document.querySelector(selector)).color));
  assert.notEqual(colours[0], colours[1], 'Late text has its own colour');

  // Phone, tablet and desktop: nothing runs off the side and every row can be reached.
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
    for (const title of ['Renew passport', '3 reminders with no date', 'Pack bag']) {
      await row(page, title).scrollIntoViewIfNeeded();
      const box = await row(page, title).boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height,
        `"${title}" can be reached at ${width}`);
    }
    await shot(page, 'home-' + width);
  }
  console.log('Home card on phone, tablet and desktop passed');

  // A row opens its reminder. Ticking it there takes it off Home.
  await row(page, 'Call the bank').click();
  const tick = page.getByLabel('Toggle reminder: Call the bank', { exact: true });
  await tick.waitFor();
  await tick.click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))
    .some(saved => saved && saved.title === 'Call the bank' && saved.completed), REMINDERS);
  await openHome(page, origin);
  assert.equal(await page.locator('.briefing-card').getByText('Call the bank').count(), 0, 'A ticked reminder leaves Home');
  assert.equal(await nudge(page).innerText(), 'Next up: "Team lunch" (12:30 PM)');
  console.log('Home: a row opens its reminder and a ticked reminder leaves the card passed');

  // Home stays open and lunch time passes. Nobody presses refresh.
  await page.clock.fastForward('03:06:00');
  await row(page, 'Team lunch').getByText('Overdue · 12:30 PM').waitFor();
  assert.deepEqual((await today(page)).slice(2, 6), [
    'Vitamins | Overdue · 8:00 AM | late',
    'Stand-up | Overdue · 9:00 AM | late',
    'Team lunch | Overdue · 12:30 PM | late',
    'Water plants'
  ]);
  await nudge(page).getByText('Any time today: "Water plants"').waitFor();

  // Still open at midnight: today's leftovers become overdue and tomorrow becomes today.
  await page.clock.fastForward('11:35:00');
  await row(page, 'Dentist').getByText('2:30 PM').waitFor();
  await row(page, 'Team lunch').getByText('Overdue · Dec 23').waitFor();
  await nudge(page).getByText('Next up: "Vitamins" (8:00 AM)').waitFor();
  console.log('Home updating by itself when a time passes and at midnight passed');

  // The next morning, on a page loaded afresh. Only the three newest late ones are named.
  await page.goto('about:blank');
  await page.clock.setSystemTime(at(7, 30, 24));
  await openHome(page, origin);
  assert.deepEqual(await today(page), [
    '2 older overdue reminders',
    'Stand-up | Overdue · Dec 23 | late',
    'Team lunch | Overdue · Dec 23 | late',
    'Buy milk | Overdue · Dec 23 | late',
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Water plants',
    'Pack bag',
    '3 reminders with no date'
  ]);
  assert.deepEqual(await tomorrow(page), ['Vitamins | 8:00 AM | on time']);
  assert.equal(await nudge(page).innerText(), 'Next up: "Vitamins" (8:00 AM)');
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
  }
  await shot(page, 'home-next-morning');
  console.log('Home the next morning: late from earlier days, counted and in order passed');

  return { context, errors, left };
}

/** Saved reminders that are damaged do not take the card away, and the good ones still show. */
async function withDamagedReminders(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, damaged(), at(9, 25));
  assert.deepEqual(await today(page), [
    'Team lunch | 12:30 PM | on time',
    'Number for a date',
    'Time that is not a time',
    '1 reminder with no date'
  ]);
  assert.equal(await nudge(page).innerText(), 'Next up: "Team lunch" (12:30 PM)');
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
      const { context, errors, left } = await check(browser, origin);
      await context.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(left, [], 'Home sent nothing off this device');
    } catch (error) {
      error.message = `Home, ${name}: ${error.message}`;
      throw error;
    }
  };
  await run('a full day', aFullDay);
  await run('damaged reminders', withDamagedReminders);
}
