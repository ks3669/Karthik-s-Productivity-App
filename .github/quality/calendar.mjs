import assert from 'node:assert/strict';

// The calendar: all reminders in a week or a month. What has no day waits on top, what is late is honey,
// and a day that is pressed opens below with full rows, where everything can be done as in the list. The
// workspace is a guest with made-up reminders and its own clock.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
export const REMINDERS = 'karthik_playground_reminders_v1';

/** Written just before the page opens, so it rings no catch-up alert. */
const open = (id, title, schedule = null, more = {}) => ({
  id: `cal-${id}`, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [], schedule, ...more
});
const once = (date, time = null) => ({ date, time, repeat: 'none' });
export const SAVED = [
  open('invoice', 'Send the invoice', once('2026-12-22', '17:00'), { postponeCount: 2 }),
  open('dentist', 'Call the dentist', once('2026-12-23', '15:00'), { category: 'health' }),
  open('milk', 'Buy milk', once('2026-12-23')),
  open('plants', 'Water the plants', { date: '2026-12-24', time: '08:00', repeat: 'daily' }),
  open('train', 'Book the train', once('2026-12-24', '10:00')),
  open('rent', 'Pay rent', { date: '2027-01-01', time: '09:00', repeat: 'monthly' }),
  ...Array.from({ length: 5 }, (_, i) => open(`more-${i}`, `Read chapter ${i + 1}`, once('2026-12-29'))),
  open('passport', 'Renew my passport', null, { tag: 'Urgent' }),
  open('mom', 'Call mom')
];

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('calendar-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('calendar-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

export const DESKTOP = { name: 'desktop', viewport: { width: 1280, height: 900 } };
export const PHONE = { name: 'phone', viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };
const WIDE = { name: 'wide', viewport: { width: 1920, height: 1000 } };

export async function checkCalendar(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([
    aWeek(browser, origin, DESKTOP),
    aWeek(browser, origin, PHONE),
    aDay(browser, origin, DESKTOP),
    aDay(browser, origin, PHONE),
    aMonth(browser, origin, DESKTOP),
    aMonth(browser, origin, PHONE),
    onTwoPages(browser, origin, WIDE),
    besideTheList(browser, origin, DESKTOP),
    besideTheList(browser, origin, PHONE),
    somethingNew(browser, origin, DESKTOP),
    somethingNew(browser, origin, PHONE),
    inOneGo(browser, origin, PHONE),
    withKeys(browser, origin, DESKTOP),
    withoutMovement(browser, origin, { ...DESKTOP, name: 'without movement', reducedMotion: 'reduce' })
  ]);
  console.log('Calendar: the week, the month and a day that is opened, on a desktop, a phone and two pages, with a mouse, a finger and the keyboard passed');
}

/** Opens the calendar for a guest, and gives the tools every walk uses. */
export async function openCalendar(browser, origin, { name, ...screen }) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, SAVED]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      left.push(url.href);
      return route.abort();
    }
    return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
  });
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(origin + '/#reminder');
  await page.getByLabel('New primary reminder').waitFor();
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByLabel('Current Week Calendar').waitFor();

  const day = iso => page.locator(`.cal-day[data-day="${iso}"]`);
  const picked = page.locator('.cal-opened.is-on .cal-picked');
  return {
    page, name, day, picked,
    button: words => page.getByRole('button', { name: words, exact: typeof words === 'string' }),
    heading: () => page.locator('.cal-head h2').innerText(),
    entry: (iso, title) => day(iso).locator('.cal-ev').filter({ hasText: title }),
    /** Presses a day right above its lower edge, where nothing stands. */
    async pressBelow(iso) {
      await day(iso).scrollIntoViewIfNeeded();
      const { x, y, width, height } = await day(iso).boundingBox();
      await page.mouse.click(x + width / 2, y + height - 4);
    },
    /** What can be read on a day, line by line. */
    on: async iso => (await day(iso).locator('.cal-items > li').allInnerTexts()).map(words => words.replace(/\s+/g, ' ').trim()),
    /** The titles of the day that is open below. */
    rows: () => picked.locator('.row:not(.ghost) .row-title').allInnerTexts(),
    /** Waits until nothing opens, closes or turns any more, and the page has stopped to scroll there. */
    async rested() {
      await page.waitForFunction(() => !document.querySelector('.cal-shell').getAnimations({ subtree: true }).some(one => one.playState === 'running'));
      await page.evaluate(() => new Promise(done => {
        const stage = document.querySelector('.ws-stage-body');
        let was = -1, still = 0;
        const look = () => {
          still = stage.scrollTop === was ? still + 1 : 0;
          was = stage.scrollTop;
          if (still > 5) done();
          else requestAnimationFrame(look);
        };
        look();
      }));
    },
    saved: async id => (await page.evaluate(key => JSON.parse(localStorage.getItem(key)), REMINDERS)).find(one => one.id === `cal-${id}`),
    async done() {
      const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wider <= 0, `${name}: the page can be pushed sideways by ${wider} px`);
      assert.deepEqual(errors, [], `${name}: the calendar raised no errors`);
      assert.deepEqual(left, [], `${name}: the calendar sent nothing off the device`);
      await context.close();
    }
  };
}

async function aWeek(browser, origin, screen) {
  const { page, name, day, button, heading, on, entry, done } = await openCalendar(browser, origin, screen);
  const isPhone = name === 'phone';
  assert.equal(await heading(), isPhone ? 'Dec 20 to 26' : 'Dec 20 to 26, 2026');
  assert.deepEqual(await on('2026-12-22'), ['5 PM Send the invoice']);
  assert.deepEqual(await on('2026-12-23'), ['3 PM Call the dentist', 'Buy milk']);
  assert.deepEqual(await on('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train']);
  assert.equal(await button('Today Wed · Dec 23, 2 reminders').count(), 1);
  // What repeats has its sign on each of its days.
  assert.equal(await page.locator('.cal-week .again').count(), 3);

  // What has no day is above the days, where it is seen.
  const waiting = page.getByRole('region', { name: 'Unscheduled reminders' });
  assert.deepEqual((await waiting.locator('li').allInnerTexts()).map(words => words.replace(/\s+/g, ' ').trim()), ['Renew my passport Urgent', 'Call mom']);
  const [above, week] = [await waiting.boundingBox(), await page.locator('.cal-week').boundingBox()];
  assert.ok(above.y + above.height <= week.y + 1, `${name}: what has no day stands above the days`);

  // Late is honey and nothing else is.
  const [honey, late, normal] = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--late)';
    const colour = part => getComputedStyle(part).color;
    const times = [...document.querySelectorAll('.cal-week .cal-when')];
    const found = [colour(probe), colour(times.find(one => one.closest('[data-day="2026-12-22"]'))), colour(times.find(one => one.closest('[data-day="2026-12-23"]')))];
    probe.remove();
    return found;
  });
  assert.equal(late, honey, `${name}: the time of what is late is honey`);
  assert.notEqual(normal, honey, `${name}: the time of what is not late is quiet`);

  // An empty day says that it is free. With a mouse the word comes when somebody looks at the day.
  await button('Next week').click();
  await button('Previous week').click();
  await page.evaluate(key => {
    const without = JSON.parse(localStorage.getItem(key)).filter(one => one.id !== 'cal-plants');
    localStorage.setItem(key, JSON.stringify(without));
  }, REMINDERS);
  await page.reload();
  await page.getByLabel('New primary reminder').waitFor();
  await button('Calendar').click();
  const free = day('2026-12-26').locator('.cal-free');
  const strength = () => free.evaluate(word => getComputedStyle(word).opacity);
  if (!isPhone) {
    assert.equal(await strength(), '0');
    await day('2026-12-26').hover();
    await page.waitForTimeout(250);
    // On a busy machine the word can still be on its way then.
    await free.evaluate(word => Promise.all(word.getAnimations().map(fade => fade.finished)));
  }
  assert.equal(await strength(), '1', `${name}: a day without anything says that it is free`);

  // The arrows stay where they are, so somebody can press on and on.
  const places = [];
  for (let i = 0; i < 6; i += 1) {
    places.push(await button('Next week').boundingBox());
    await button('Next week').click();
  }
  assert.ok(places.every(({ x, y }) => Math.abs(x - places[0].x) < 1 && Math.abs(y - places[0].y) < 1), `${name}: the arrows stay in their place`);
  const today = page.locator('.cal-head').getByRole('button', { name: 'Today', exact: true });
  await today.click();
  assert.equal(await today.isDisabled(), true);
  assert.equal(await entry('2026-12-23', 'Buy milk').count(), 1);
  await done();
}

async function aDay(browser, origin, screen) {
  const { page, name, picked, button, entry, on, rows, rested, saved, pressBelow, done } = await openCalendar(browser, origin, screen);
  const isSeen = async () => {
    await rested();
    await page.waitForTimeout(350);
    const [part, room] = [await picked.boundingBox(), await page.locator('.ws-stage-body').boundingBox()];
    assert.ok(part.y >= room.y - 1, `${name}: the heading of the day is in sight`);
    assert.ok(part.y + Math.min(part.height, 90) <= room.y + room.height, `${name}: the first row of the day is in sight`);
  };

  // A press anywhere on a day opens it, and another one closes it.
  await pressBelow('2026-12-24');
  await picked.waitFor();
  assert.deepEqual(await rows(), ['Water the plants', 'Book the train']);
  await isSeen();
  assert.equal(await page.getByRole('region', { name: 'Reminders for Thursday, December 24' }).count(), 1);
  await button(/^Tomorrow Thu/).click();
  await page.locator('.cal-picked').waitFor({ state: 'detached' });

  // Everything that can be done in the list can be done here. A new day counts at once, also for the days above.
  await entry('2026-12-23', 'Buy milk').click();
  await isSeen();
  await picked.locator('[data-reminder-id="cal-milk"] button.row-when').click();
  await picked.locator('.when-words').getByRole('button', { name: 'Tomorrow', exact: true }).click();
  // Closing the whole day closes the words in it too.
  await (name === 'phone' ? page.keyboard.press('Escape') : button('Close day reminders').click());
  await entry('2026-12-24', 'Buy milk').waitFor();
  assert.deepEqual(await on('2026-12-23'), ['3 PM Call the dentist'], `${name}: it does not stand on its old day any more`);
  assert.deepEqual(await on('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train', 'Buy milk']);
  assert.equal((await saved('milk')).schedule.date, '2026-12-24');
  await button('Undo').click();
  await entry('2026-12-23', 'Buy milk').waitFor();

  // What is ticked is done and leaves its day, as soon as its circle does not take it back any more. The quiet
  // line waits as long as the keyboard is on it.
  await button(/^Tomorrow Thu/).click();
  // The row moves while the day opens. A press that comes in the middle of it lands next to the circle.
  await picked.waitFor();
  await rested();
  await picked.getByLabel('Toggle reminder: Book the train').click();
  await button('Undo').focus();
  assert.equal(await entry('2026-12-24', 'Book the train').count(), 1, `${name}: nothing moves while it can be taken back`);
  await entry('2026-12-24', 'Book the train').waitFor({ state: 'detached' });
  await button('Undo').click();
  await entry('2026-12-24', 'Book the train').waitFor();

  // What has no day opens in the same way. The day closes with its week.
  await button(/^Any day/).click();
  await page.getByRole('region', { name: 'Reminders for any day' }).waitFor();
  assert.deepEqual(await rows(), ['Renew my passport', 'Call mom']);
  await button(/^Today Wed/).click();
  await button('Next week').click();
  await page.locator('.cal-picked').waitFor({ state: 'detached' });
  await done();
}

/**
 * What opens below comes up in one movement. When the page rested in between and then moved again, a press on what
 * already stood there missed. A finger that comes down on the way has the page: nothing moves under it any more.
 */
async function inOneGo(browser, origin, screen) {
  const { page, name, button, entry, picked, rested, done } = await openCalendar(browser, origin, screen);
  await button('Next week').click();
  await rested();
  const stage = page.locator('.ws-stage-body');
  const press = entry('2026-12-29', 'Read chapter 3');
  await press.scrollIntoViewIfNeeded();
  /** Presses it and notes on every frame how far the page is. With `touched` a finger comes down on the way. */
  const way = touched => press.evaluate((part, touched) => new Promise(done => {
    const page = document.querySelector('.ws-stage-body');
    const places = [page.scrollTop];
    // How often it stood still although there was room to go on. At its end it can only wait until it has grown.
    let still = 0, finger, waits = 0;
    const rests = [];
    const look = () => {
      places.push(page.scrollTop);
      const hasRoom = page.scrollHeight - page.clientHeight - page.scrollTop > 1;
      waits = hasRoom && places.at(-1) === places.at(-2) ? waits + 1 : 0;
      rests.push(waits);
      const hasMoved = page.scrollTop !== places[0];
      still = hasMoved && places.at(-1) === places.at(-2) ? still + 1 : 0;
      if (touched && hasMoved && finger === undefined) {
        page.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
        finger = page.scrollTop;
      }
      if (still > 40 || places.length > 600) done({ places, finger, rests });
      else requestAnimationFrame(look);
    };
    part.click();
    requestAnimationFrame(look);
  }), touched);
  const { places, rests } = await way(false);
  assert.ok(places.at(-1) - places[0] > 60, `${name}: the page moves to what has opened`);
  const moves = places.map((place, i) => place !== places[i - 1]);
  const [first, last] = [moves.indexOf(true, 1), moves.lastIndexOf(true)];
  assert.ok(Math.max(...rests.slice(first - 1, last)) < 6, `${name}: it does not rest and go on again: ${places}`);
  assert.deepEqual(places, places.toSorted((a, b) => a - b), `${name}: and never turns back`);
  await picked.locator('.row-title').getByText('Read chapter 1', { exact: true }).waitFor();

  await button('Close day reminders').click();
  await picked.waitFor({ state: 'detached' });
  await rested();
  const touched = await way(true);
  assert.equal(touched.places.at(-1), touched.finger, `${name}: a finger on the way holds the page`);
  await done();
}

async function aMonth(browser, origin, screen) {
  const { page, name, day, picked, button, heading, on, rows, rested, pressBelow, done } = await openCalendar(browser, origin, screen);
  const isPhone = name === 'phone';
  await button('Month').click();
  await page.getByLabel('Month Calendar').waitFor();
  assert.equal(await heading(), 'December 2026');
  assert.equal(await page.locator('.cal-day').count(), 35);
  await rested();
  if (isPhone) {
    // There is only room for dots, and for how many more there are.
    assert.equal(await day('2026-12-29').locator('.dot:visible').count(), 2);
    assert.equal(await day('2026-12-29').locator('.cal-words:visible').count(), 0);
    assert.equal((await day('2026-12-29').locator('.cal-more').innerText()).trim(), '4');
  } else {
    assert.deepEqual(await on('2026-12-29'), ['Read chapter 1', 'Read chapter 2', '4 more']);
    // Every line is one line high, however long its words are.
    const heights = await page.locator('.cal-month .cal-ev').evaluateAll(all => [...new Set(all.map(one => Math.round(one.offsetHeight)))]);
    assert.equal(heights.length, 1, `${name}: all lines of a month have the same height, not ${heights}`);
  }
  await pressBelow('2027-01-01');
  await picked.waitFor();
  assert.deepEqual(await rows(), ['Water the plants', 'Pay rent']);
  await rested();
  // This day is in January too, so it stays open. In the month after that it does not.
  await button('Next month').click();
  assert.equal(await heading(), 'January 2027');
  await rested();
  assert.equal(await picked.count(), 1);
  await button('Next month').click();
  await page.locator('.cal-picked').waitFor({ state: 'detached' });
  await button('Week').click();
  await page.getByLabel('Current Week Calendar').waitFor();
  await done();
}

/** The list and the calendar are two looks at the same reminders. What is searched for counts in both. */
async function besideTheList(browser, origin, screen) {
  const { page, name, button, heading, on, done } = await openCalendar(browser, origin, screen);
  const titles = () => page.locator('.cal-title').allInnerTexts();
  // The week stays where it is while somebody looks at the list. The calendar begins with a week again.
  await button('Next week').click();
  const next = await heading();
  await button('Month').click();
  await button('List').click();
  await button('Calendar').click();
  assert.equal(await heading(), next, `${name}: the week is still there after a look at the list`);

  await page.getByRole('tab', { name: 'Urgent', exact: true }).click();
  assert.deepEqual(await titles(), ['Renew my passport'], `${name}: a filter counts in the calendar too`);
  await page.getByRole('tab', { name: 'All', exact: true }).click();
  await page.getByLabel('Search reminders').fill('chapter 3');
  await page.waitForFunction(() => document.querySelectorAll('.cal-title').length === 1);
  assert.deepEqual(await on('2026-12-29'), ['Read chapter 3']);
  await page.getByLabel('Search reminders').fill('nothing like this');
  await page.waitForFunction(() => document.querySelectorAll('.cal-title').length === 0);
  assert.equal(await page.locator('.cal-day').count(), 7);
  await done();
}

/** The days take both pages. The day that is open stands on the left one, where the white line is. */
async function onTwoPages(browser, origin, screen) {
  const { page, picked, button, rested, done } = await openCalendar(browser, origin, screen);
  await button(/^Today Wed/).click();
  await rested();
  const [week, opened, line] = await Promise.all([page.locator('.cal-week'), picked, page.locator('.reminder-composer')].map(part => part.boundingBox()));
  assert.ok(week.width > line.width * 1.8, `the days take both pages, not only ${week.width} px`);
  assert.ok(opened.width <= line.width + 1, `the open day stays on the left page, and is not ${opened.width} px wide`);
  await done();
}

/** A day that is open can begin something new, and what is typed then gets that day. */
async function somethingNew(browser, origin, screen) {
  const { page, name, picked, button, entry, pressBelow, rested, done } = await openCalendar(browser, origin, screen);
  /** Its words are shorter on a phone. */
  const addButton = picked.locator('.grp').getByRole('button', { name: /^Add/ });
  const add = async title => {
    await addButton.click();
    await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'New primary reminder');
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
  };
  const scheduleOf = title => page.evaluate(([key, title]) =>
    JSON.parse(localStorage.getItem(key)).find(one => one.title === title).schedule ?? null, [REMINDERS, title]);

  await pressBelow('2026-12-25');
  await picked.waitFor();
  await add('Bake a cake');
  await entry('2026-12-25', 'Bake a cake').waitFor();
  assert.equal((await scheduleOf('Bake a cake')).date, '2026-12-25', `${name}: what is new gets the day that was open`);
  // Under "Any day" it gets none.
  await button(/^Any day/).click();
  await rested();
  await add('Learn to juggle');
  await page.locator('.cal-any .cal-title').getByText('Learn to juggle', { exact: true }).waitFor();
  assert.equal(await scheduleOf('Learn to juggle'), null, `${name}: what is new under “Any day” has no day`);
  // Nothing can be planned for a day that is over.
  await button(/^Tue Dec 22/).click();
  await page.getByRole('region', { name: 'Reminders for Tuesday, December 22' }).waitFor();
  assert.equal(await addButton.count(), 0);
  await done();
}

async function withKeys(browser, origin, screen) {
  const { page, picked, button, entry, saved, done } = await openCalendar(browser, origin, screen);
  const focused = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent);
  await button(/^Any day/).focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Sun Dec 20, 0 reminders');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Today Wed · Dec 23, 2 reminders');
  await page.keyboard.press('Enter');
  await picked.waitFor();
  assert.equal(await button(/^Today Wed/).getAttribute('aria-pressed'), 'true');
  for (let i = 0; i < 6 && await focused() !== 'Close day reminders'; i += 1) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.locator('.cal-picked').waitFor({ state: 'detached' });
  assert.equal(await focused(), 'Today Wed · Dec 23, 2 reminders', 'once closed, the keyboard is back at the day it came from');

  // Whoever cannot carry a reminder to another day chooses that day in its row.
  await page.keyboard.press('Enter');
  await picked.waitFor();
  const change = 'Schedule reminder: Buy milk';
  for (let i = 0; i < 30 && await focused() !== change; i += 1) await page.keyboard.press('Tab');
  assert.equal(await focused(), change);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.textContent.trim() === 'Tomorrow');
  await page.keyboard.press('Enter');
  await entry('2026-12-24', 'Buy milk').waitFor();
  assert.equal((await saved('milk')).schedule.date, '2026-12-24');
  await done();
}

async function withoutMovement(browser, origin, screen) {
  const { page, picked, done } = await openCalendar(browser, origin, screen);
  /** Presses a button and says how much moves in the very next picture. */
  const movesAfter = selector => page.evaluate(async selector => {
    document.querySelector(selector).click();
    await new Promise(done => requestAnimationFrame(done));
    const all = document.querySelector('.cal-shell').getAnimations({ subtree: true });
    return all.filter(one => one.effect.getTiming().duration > 20).length;
  }, selector);
  for (const selector of ['[aria-label="Next week"]', '[data-day="2026-12-29"] .cal-num', '[data-day="2026-12-28"] .cal-num', '.cal-range > :last-child']) {
    assert.equal(await movesAfter(selector), 0, `nothing moves after ${selector} for somebody who asked for less movement`);
  }
  await page.getByLabel('Month Calendar').waitFor();
  assert.equal(await picked.count(), 0);
  await done();
}
