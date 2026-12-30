import assert from 'node:assert/strict';
import { onTop, settled } from './leaves.mjs';

// The calendar has a page of its own: all reminders in a month or a week. What has no day waits on top, and what is
// late is honey. One day stands in full beside the days, where everything can be done as in the list. On a phone it
// opens as a page. The workspace is a guest with made-up reminders and its own clock.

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
/** Wide enough for the days, and not for a day beside them. That one stands below. */
export const TABLET = { name: 'tablet', viewport: { width: 820, height: 760 }, hasTouch: true, isMobile: true };
const WIDE = { name: 'wide', viewport: { width: 1920, height: 1000 } };

export async function checkCalendar(browser, origin) {
  const isChromium = browser.browserType().name() === 'chromium';
  const walks = [
    [aMonth, DESKTOP], [aMonth, PHONE], [aWeek, DESKTOP], [aWeek, PHONE], [aDay, DESKTOP], [aDay, TABLET], [aDay, PHONE],
    [belowTheMonth, PHONE], [besideTheDays], [besideTheList, DESKTOP], [besideTheList, PHONE], [somethingNew, DESKTOP], [somethingNew, PHONE],
    [inOneGo, TABLET], [withKeys, DESKTOP], [withoutMovement, { ...DESKTOP, name: 'without movement', reducedMotion: 'reduce' }],
    // Only there a walk can pull a finger over the page.
    ...(isChromium ? [[withAFinger, PHONE]] : [])
  ];
  // Each walk has a workspace of its own, so all of them can go at the same time. The other engines are slower.
  await Promise.all(Array.from({ length: isChromium ? walks.length : 4 }, async () => {
    for (let one; (one = walks.shift());) await one[0](browser, origin, one[1]);
  }));
  console.log('Calendar: the month, the week, a day in full, finding and adding, on a desktop, a tablet and a phone, with a mouse, a finger and the keyboard passed');
}

/** In the list of reminders one sign leads to the calendar, and in the calendar to the week. */
export async function toWeek(page) {
  await page.getByLabel('Reminders layout').getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByLabel('Month Calendar').waitFor();
  await page.getByRole('button', { name: 'Week', exact: true }).click();
  await page.getByLabel('Current Week Calendar').waitFor();
}

/** Opens the calendar for a guest, and gives the tools every walk uses. It begins with the month, unless `view` says something else. */
export async function openCalendar(browser, origin, { name, ...screen }, view = 'week') {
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
  await page.goto(origin + '/#calendar');
  await page.getByLabel('Month Calendar').waitFor();
  if (view === 'week') {
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await page.getByLabel('Current Week Calendar').waitFor();
  }

  const isPhone = name.includes('phone');
  const day = iso => page.locator(`.cal-day[data-day="${iso}"]`);
  /** The day in full: beside the days or below them, and on a phone on a page of its own. */
  const picked = isPhone ? onTop(page).locator('.cal-page') : page.locator('.cal-card');
  const button = words => page.getByRole('button', { name: words, exact: typeof words === 'string' });
  return {
    page, name, day, picked, isPhone, button,
    heading: () => page.locator('.page-title').innerText(),
    entry: (iso, title) => day(iso).locator('.cal-ev').filter({ hasText: title }),
    /** Presses a day right above its lower edge, where nothing stands. */
    async pressBelow(iso) {
      await day(iso).scrollIntoViewIfNeeded();
      const { x, y, width, height } = await day(iso).boundingBox();
      await page.mouse.click(x + width / 2, y + height - 4);
    },
    /** Presses the number of a day, and waits until that day is there in full. */
    async openDay(iso, region) {
      await day(iso).locator('.cal-num').click();
      await page.getByRole('region', { name: region }).waitFor();
      await settled(page);
    },
    /** On a phone the arrow at the top, else the cross of the day. */
    async closeDay() {
      await (isPhone ? onTop(page).locator('.leaf-back') : button('Close day reminders')).click();
      await settled(page);
    },
    /** What can be read on a day, line by line. Safari's engine leaves out the space behind the sign for "this comes again". */
    on: async iso => (await day(iso).locator('.cal-items > li').allInnerTexts())
      .map(words => words.replace(/\s+/g, ' ').replace(/([AP]M)(?=[^ ])/, '$1 ').trim()),
    /** The titles of the day in full. */
    rows: () => picked.locator('.row:not(.ghost) .row-title').allInnerTexts(),
    /** Waits until nothing opens, closes or turns any more, and the page has stopped to scroll there. */
    async rested() {
      await settled(page);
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
  const { page, name, isPhone, day, button, heading, on, entry, done } = await openCalendar(browser, origin, screen);
  assert.equal(await heading(), 'Dec 20 to 26 2026');
  assert.deepEqual(await on('2026-12-22'), ['5 PM Send the invoice']);
  assert.deepEqual(await on('2026-12-23'), ['3 PM Call the dentist', 'Buy milk']);
  assert.deepEqual(await on('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train']);
  assert.equal(await button('Today Wed · Dec 23, 2 tasks').count(), 1);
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
  // The page and the look that was chosen are still there after a reload.
  await page.reload();
  await page.getByLabel('Current Week Calendar').waitFor();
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
  // The way back to today is there as long as another week is on show.
  const today = page.getByRole('button', { name: 'Today', exact: true });
  await today.click();
  assert.equal(await today.count(), 0);
  assert.equal(await entry('2026-12-23', 'Buy milk').count(), 1);
  await done();
}

async function aDay(browser, origin, screen) {
  const { page, name, isPhone, picked, button, entry, on, rows, rested, saved, pressBelow, openDay, closeDay, done } = await openCalendar(browser, origin, screen);
  const isSeen = async () => {
    await rested();
    await page.waitForTimeout(350);
    const [part, room] = [await picked.boundingBox(), await page.locator('.ws-stage').boundingBox()];
    assert.ok(part.y >= room.y - 1, `${name}: the heading of the day is in sight`);
    assert.ok(part.y + Math.min(part.height, 90) <= room.y + room.height, `${name}: the first row of the day is in sight`);
  };
  const thursday = page.getByRole('region', { name: 'Reminders for Thursday, December 24' });

  // A press anywhere on a day opens it. It closes with the same press, and on a phone with the way back.
  await pressBelow('2026-12-24');
  await thursday.waitFor();
  assert.deepEqual(await rows(), ['Water the plants', 'Book the train']);
  await isSeen();
  if (isPhone) await closeDay();
  else await button(/^Tomorrow Thu/).click();
  await thursday.waitFor({ state: 'detached' });

  // Everything that can be done in the list can be done here. A new day counts at once, also for the days above.
  await openDay('2026-12-23', 'Reminders for Wednesday, December 23');
  await isSeen();
  await picked.locator('[data-reminder-id="cal-milk"] button.row-when').click();
  await picked.locator('.when-words').getByRole('button', { name: 'Tomorrow', exact: true }).click();
  // Closing the whole day closes the words in it too. The quiet line waits as long as the keyboard is on it, however
  // slowly the days are read here.
  await closeDay();
  await button('Undo').focus();
  await entry('2026-12-24', 'Buy milk').waitFor();
  assert.deepEqual(await on('2026-12-23'), ['3 PM Call the dentist'], `${name}: it does not stand on its old day any more`);
  assert.deepEqual(await on('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train', 'Buy milk']);
  assert.equal((await saved('milk')).schedule.date, '2026-12-24');
  await button('Undo').click();
  await entry('2026-12-23', 'Buy milk').waitFor();

  // What is ticked stays on its day to look back, and is quiet there. That comes as soon as its circle does not take it
  // back any more.
  const quiet = entry('2026-12-24', 'Book the train').and(page.locator('.is-done'));
  await openDay('2026-12-24', 'Reminders for Thursday, December 24');
  await picked.getByLabel('Toggle reminder: Book the train').click();
  await button('Undo').focus();
  assert.equal(await quiet.count(), 0, `${name}: nothing changes while it can be taken back`);
  await quiet.waitFor({ state: 'attached' });
  await picked.getByRole('heading', { name: 'Done', exact: true }).waitFor();
  await button('Undo').click();
  await quiet.waitFor({ state: 'detached' });
  assert.deepEqual(await on('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train']);
  if (isPhone) await closeDay();

  // What has no day opens in the same way. The day closes with its week.
  await button(/^Any day/).click();
  await page.getByRole('region', { name: 'Reminders for any day' }).waitFor();
  assert.deepEqual(await rows(), ['Renew my passport', 'Call mom']);
  if (isPhone) return done();
  await openDay('2026-12-23', 'Reminders for Wednesday, December 23');
  await button('Next week').click();
  await button('Close day reminders').waitFor({ state: 'detached' });
  // Then today is there again, as it is as long as nobody has pressed a day.
  assert.equal(await picked.locator('h2').innerText(), 'Today');
  await done();
}

/**
 * What opens below comes up in one movement. When the page rested in between and then moved again, a press on what
 * already stood there missed. A finger that comes down on the way has the page: nothing moves under it any more.
 */
async function inOneGo(browser, origin, screen) {
  const { page, name, day, button, picked, rested, done } = await openCalendar(browser, origin, screen);
  await button('Next week').click();
  await rested();
  const stage = page.locator('.ws-stage-body');
  const press = day('2026-12-29').locator('.cal-num');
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
  assert.ok(places.at(-1) - places[0] > 60, `${name}: the page moves to what has opened: ${places}`);
  const moves = places.map((place, i) => place !== places[i - 1]);
  const [first, last] = [moves.indexOf(true, 1), moves.lastIndexOf(true)];
  assert.ok(Math.max(...rests.slice(first - 1, last)) < 6, `${name}: it does not rest and go on again: ${places}`);
  assert.deepEqual(places, places.toSorted((a, b) => a - b), `${name}: and never turns back`);
  await picked.locator('.row-title').getByText('Read chapter 1', { exact: true }).waitFor();

  await button('Close day reminders').click();
  await rested();
  await stage.evaluate(part => { part.scrollTop = 0; });
  await rested();
  const touched = await way(true);
  assert.equal(touched.places.at(-1), touched.finger, `${name}: a finger on the way holds the page`);
  await done();
}

async function aMonth(browser, origin, screen) {
  const { page, name, isPhone, day, picked, button, heading, on, rows, rested, pressBelow, closeDay, done } = await openCalendar(browser, origin, screen, 'month');
  assert.equal(await heading(), 'December 2026');
  assert.equal(await page.title(), 'Calendar · Productivity Hub');
  assert.equal(await page.locator('.cal-day').count(), 35);
  await rested();
  if (isPhone) {
    // There is only room for dots. More than three of them say no more than three.
    assert.equal(await day('2026-12-29').locator('.dot:visible').count(), 3);
    assert.equal(await day('2026-12-23').locator('.dot:visible').count(), 2);
    assert.equal(await page.locator('.cal-month :is(.cal-words, .cal-more):visible').count(), 0);
    // A finger needs a place that is wide and high enough, also for the days that are empty.
    const { width, height } = await day('2026-12-21').boundingBox();
    assert.ok(width >= 44 && height >= 48, `${name}: a day is ${width} by ${height} px`);
  } else {
    assert.deepEqual(await on('2026-12-29'), ['Read chapter 1', 'Read chapter 2', 'Read chapter 3', '3 more']);
    // Every line is one line high, however long its words are.
    const heights = await page.locator('.cal-month .cal-ev').evaluateAll(all => [...new Set(all.map(one => Math.round(one.offsetHeight)))]);
    assert.equal(heights.length, 1, `${name}: all lines of a month have the same height, not ${heights}`);
    // "3 more" leads to all of them.
    await day('2026-12-29').locator('.cal-more').click();
    await page.getByRole('region', { name: 'Reminders for Tuesday, December 29' }).waitFor();
    assert.equal((await rows()).length, 6);
  }
  await pressBelow('2027-01-01');
  await page.getByRole('region', { name: 'Reminders for Friday, January 1, 2027' }).waitFor();
  assert.deepEqual(await rows(), ['Water the plants', 'Pay rent']);
  await rested();
  if (isPhone) await closeDay();
  // This day is in January too, so it stays open. In the month after that it does not.
  await button('Next month').click();
  assert.equal(await heading(), 'January 2027');
  await rested();
  if (!isPhone) assert.equal(await picked.locator('h2').innerText(), 'January 1, 2027');
  await button('Next month').click();
  if (!isPhone) await button('Close day reminders').waitFor({ state: 'detached' });
  await button('Week').click();
  await page.getByLabel('Current Week Calendar').waitFor();
  await done();
}

/** On a phone the days are dots. So the words of today stand below them, and what has no day is one line. */
async function belowTheMonth(browser, origin, screen) {
  const { page, name, button, rows, closeDay, done } = await openCalendar(browser, origin, screen, 'month');
  const words = parts => parts.map(part => part.replace(/\s+/g, ' ').trim());
  assert.deepEqual(words(await page.locator('.cal-below .cal-lines > li').allInnerTexts()),
    ['Send the invoice since yesterday', 'Call the dentist 3:00 PM', 'Buy milk any time']);
  await button('Today 3 tasks').click();
  await page.getByRole('region', { name: 'Reminders for Wednesday, December 23' }).waitFor();
  assert.deepEqual(await rows(), ['Send the invoice', 'Call the dentist', 'Buy milk'], `${name}: the page has what the line says`);
  await closeDay();
  await button('2 for any day').click();
  await page.getByRole('region', { name: 'Reminders for any day' }).waitFor();
  assert.deepEqual(await rows(), ['Renew my passport', 'Call mom']);
  await closeDay();
  await done();
}

/** Where there is room the day stands beside the days and stays in sight, and else below them. */
async function besideTheDays(browser, origin) {
  for (const screen of [WIDE, DESKTOP, TABLET]) {
    const { page, name, picked, rested, done } = await openCalendar(browser, origin, screen, 'month');
    await rested();
    const [days, card, stage] = await Promise.all([page.locator('.cal-in'), picked, page.locator('.ws-stage-body')].map(part => part.boundingBox()));
    if (screen === TABLET) assert.ok(card.y >= days.y + days.height, `${name}: the day stands below the days`);
    else assert.ok(card.x >= days.x + days.width && card.y < days.y + 60, `${name}: the day stands beside the days`);
    assert.ok(card.x >= stage.x && card.x + card.width <= stage.x + stage.width, `${name}: all of it is on the page`);
    assert.ok(days.width >= (screen === WIDE ? 1000 : 640), `${name}: the days have the room there is, and not only ${days.width} px`);
    await done();
  }
}

/** The list and the calendar are two looks at the same reminders. What is searched for counts in both. */
async function besideTheList(browser, origin, screen) {
  const { page, name, button, heading, done } = await openCalendar(browser, origin, screen);
  const titles = () => page.locator('.cal-week .cal-title, .cal-any .cal-title').allInnerTexts();
  const place = word => page.locator('.ws-nav, .ws-mobile-dock').getByRole('button', { name: word, exact: true });
  // The week stays where it is while somebody looks at the list.
  await button('Next week').click();
  const next = await heading();
  await place('Reminders').click();
  await page.getByLabel('New primary reminder').waitFor();
  await page.getByLabel('Reminders layout').getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByLabel('Current Week Calendar').waitFor();
  assert.equal(await heading(), next, `${name}: the week is still there after a look at the list`);
  assert.equal(await place('Calendar').getAttribute('aria-current'), 'page');

  await button('More').click();
  await page.locator('.menu').getByRole('button', { name: 'Filter and sort' }).click();
  await page.getByRole('tab', { name: 'Urgent', exact: true }).click();
  assert.deepEqual(await titles(), ['Renew my passport'], `${name}: a filter counts in the calendar too`);
  await page.getByRole('tab', { name: 'All', exact: true }).click();

  // What is found stands in the days, and also in one list, so nobody has to look through weeks.
  const found = page.getByRole('region', { name: 'Found reminders' });
  const search = page.getByRole('searchbox', { name: 'Search reminders' });
  await search.fill('chapter 3');
  await found.getByRole('heading', { name: '1 task found' }).waitFor();
  assert.deepEqual(await titles(), ['Read chapter 3']);
  assert.equal((await found.locator('.cal-line').innerText()).replace(/\s+/g, ' ').trim(), 'Read chapter 3 Tuesday');
  await search.fill('nothing like this');
  await found.getByRole('heading', { name: 'Nothing found' }).waitFor();
  assert.deepEqual(await titles(), []);
  assert.equal(await page.locator('.cal-day').count(), 7);
  await found.getByRole('button', { name: 'Add it' }).click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).some(one => one.title === 'nothing like this'), REMINDERS);
  await found.waitFor({ state: 'detached' });
  await done();
}

/** A day that is open can begin something new, and what is typed then gets that day. */
async function somethingNew(browser, origin, screen) {
  const { page, name, isPhone, picked, button, entry, openDay, closeDay, rested, done } = await openCalendar(browser, origin, screen);
  const line = page.getByLabel('New primary reminder');
  const add = async (opener, title) => {
    await opener.click();
    await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'New primary reminder');
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    // It has done its work, and the days have their room again.
    await line.waitFor({ state: 'detached' });
  };
  const onDay = (isPhone ? onTop(page) : picked).getByRole('button', { name: 'Add something', exact: true });
  const scheduleOf = title => page.evaluate(([key, title]) =>
    JSON.parse(localStorage.getItem(key)).find(one => one.title === title).schedule ?? null, [REMINDERS, title]);

  await openDay('2026-12-25', 'Reminders for Friday, December 25');
  await add(onDay, 'Bake a cake');
  await entry('2026-12-25', 'Bake a cake').waitFor({ state: 'attached' });
  assert.equal((await scheduleOf('Bake a cake')).date, '2026-12-25', `${name}: what is new gets the day that was open`);
  await picked.locator('.row-title').getByText('Bake a cake', { exact: true }).waitFor();
  // The words win over the day.
  await add(onDay, 'Call Sam tomorrow at 3pm');
  assert.deepEqual(await scheduleOf('Call Sam').then(({ date, time }) => [date, time]), ['2026-12-24', '15:00']);
  if (isPhone) await closeDay();
  // Under "Any day" it gets none.
  await button(/^Any day/).click();
  await rested();
  await add(onDay, 'Learn to juggle');
  assert.equal(await scheduleOf('Learn to juggle'), null, `${name}: what is new under “Any day” has no day`);
  await page.locator('.cal-any .cal-title').getByText('Learn to juggle', { exact: true }).waitFor({ state: 'attached' });
  await closeDay();
  // Nothing can be planned for a day that is over.
  await openDay('2026-12-22', 'Reminders for Tuesday, December 22');
  assert.equal(await onDay.count(), 0);
  await closeDay();

  // The round button at the top is for today. Pressed again it closes the line, and typed words wait in it.
  const top = page.locator('.ws-bar').getByRole('button', { name: 'Add a reminder', exact: true });
  await add(top, 'Post the letter');
  assert.equal((await scheduleOf('Post the letter')).date, '2026-12-23');
  await top.click();
  await line.fill('Half a thought');
  await top.click();
  await line.waitFor({ state: 'detached' });
  await top.click();
  assert.equal(await line.inputValue(), 'Half a thought');
  await line.press('Escape');
  await line.waitFor({ state: 'detached' });
  await done();
}

/** A finger that is pulled to the side turns the month, as every calendar on a phone does. Down it scrolls, and a press is still a press. */
async function withAFinger(browser, origin, screen) {
  const { page, name, day, heading, rested, picked, done } = await openCalendar(browser, origin, screen, 'month');
  const device = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => device.send('Input.dispatchTouchEvent', { type, touchPoints });
  const pull = async (x, y) => {
    const box = await day('2026-12-16').boundingBox();
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Sent together: a pause at the start would be a finger that rests.
    await Promise.all([touch('touchStart', from),
      ...Array.from({ length: 8 }, (_, i) => touch('touchMove', { x: from.x + x * (i + 1) / 8, y: from.y + y * (i + 1) / 8 }))]);
    await touch('touchEnd');
    await rested();
  };
  await pull(-140, 6);
  assert.equal(await heading(), 'January 2027', `${name}: to the left comes the next month`);
  assert.equal(await picked.count(), 0, `${name}: and no day opens by it`);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await rested();
  await pull(140, -4);
  assert.equal(await heading(), 'November 2026', `${name}: to the right the one before`);
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await rested();
  await pull(10, -160);
  assert.equal(await heading(), 'December 2026', `${name}: down and up is for scrolling`);
  await done();
}

async function withKeys(browser, origin, screen) {
  const { page, picked, button, entry, saved, done } = await openCalendar(browser, origin, screen);
  const focused = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent);
  const wednesday = 'Today Wed · Dec 23, 2 tasks';
  await button(/^Any day/).focus();
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'Sun Dec 20, 0 tasks');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
  assert.equal(await focused(), wednesday);
  await page.keyboard.press('Enter');
  await button('Close day reminders').waitFor();
  assert.equal(await button(/^Today Wed/).getAttribute('aria-pressed'), 'true');
  for (let i = 0; i < 6 && await focused() !== 'Close day reminders'; i += 1) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await button('Close day reminders').waitFor({ state: 'detached' });
  assert.equal(await focused(), wednesday, 'once closed, the keyboard is back at the day it came from');

  // Whoever cannot carry a reminder to another day chooses that day in its row.
  await page.keyboard.press('Enter');
  await picked.waitFor();
  for (const words of ['More for: Buy milk', 'Choose a date']) {
    for (let i = 0; i < 40 && await focused() !== words; i += 1) await page.keyboard.press('Tab');
    assert.equal(await focused(), words);
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => document.activeElement.textContent.trim() === 'Tomorrow');
  await page.keyboard.press('Enter');
  await entry('2026-12-24', 'Buy milk').waitFor();
  assert.equal((await saved('milk')).schedule.date, '2026-12-24');
  await done();
}

async function withoutMovement(browser, origin, screen) {
  const { page, button, done } = await openCalendar(browser, origin, screen);
  /** Presses a button and says how much moves in the very next picture. */
  const movesAfter = selector => page.evaluate(async selector => {
    document.querySelector(selector).click();
    await new Promise(done => requestAnimationFrame(done));
    const all = document.querySelector('.ws-shell').getAnimations({ subtree: true });
    return all.filter(one => one.effect.getTiming().duration > 20).length;
  }, selector);
  for (const selector of ['[aria-label="Next week"]', '[data-day="2026-12-29"] .cal-num', '[data-day="2026-12-28"] .cal-num', '[aria-label="Add a reminder"]',
    '[data-day="2026-12-29"] .cal-ev', '.leaf-place.is-top .leaf-back', '.cal-range > :last-child']) {
    assert.equal(await movesAfter(selector), 0, `nothing moves after ${selector} for somebody who asked for less movement`);
  }
  await page.getByLabel('Month Calendar').waitFor();
  assert.equal(await button('Close day reminders').count(), 0);
  await done();
}
