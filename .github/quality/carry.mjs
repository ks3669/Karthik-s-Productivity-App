import assert from 'node:assert/strict';

// Carrying a reminder to another place in the list. The card itself lifts off the page, leans a little and
// goes with the hand. Where it would land the others make room, and at its edge it says what it would become. Nothing changes before it is let go. Then one
// quiet line says so with an "Undo". A mouse pulls, a finger rests first, and Alt with the arrow keys
// does the same. The workspace is a guest with made-up reminders and its own clock.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
const REMINDERS = 'karthik_playground_reminders_v1';
/** The card in the hand. The one that was just put down still settles into its place for a moment, and is no longer it. */
export const IN_HAND = '.carry:not(.is-down)';

/** How a card lies on the page: how big it is, and where in it each of its parts is. A lean changes none of that. */
const shapeOf = card => [card, ...card.querySelectorAll('*')].filter(part => part instanceof HTMLElement && part.offsetWidth)
  .map(({ className, offsetWidth, offsetHeight, offsetLeft, offsetTop }, index) =>
    ({ className, sizes: [offsetWidth, offsetHeight, ...(index ? [offsetLeft, offsetTop] : [])] }));
/** Sizes come as whole pixels, and which way they are rounded depends on where a card lies. */
const isSameShape = (one, other) => one.length === other.length && one.every(({ className, sizes }, index) =>
  className === other[index].className && sizes.every((size, at) => Math.abs(size - other[index].sizes[at]) <= 1));
/** The lift is over once nothing moves in the card any more. */
export const lifted = page => page.waitForFunction(hand => {
  const card = document.querySelector(hand);
  return card && card.getAnimations({ subtree: true }).length === 0;
}, IN_HAND);

/**
 * Checks what is in the hand against the card it was taken from: the same card part for part, a little bigger,
 * leaning, and with its paper and its shadow below it. `card` is the way to it on the page, `lift` picks it up.
 */
export async function liftsItself(page, name, card, lift) {
  const shape = await card.evaluate(shapeOf);
  const place = await card.boundingBox();
  // What moves while it rises. Anything else would make the browser lay out or paint the page again.
  await page.evaluate(() => {
    window.moved = new Set();
    document.addEventListener('transitionrun', ({ target, propertyName }) => {
      if (target.closest('.carry')) window.moved.add(propertyName);
    });
  });
  await lift();
  await lifted(page);
  const hand = page.locator(IN_HAND);
  const shapeInHand = await hand.locator('.row, .cal-ev').evaluate(shapeOf);
  assert.ok(isSameShape(shapeInHand, shape), `${name}: the card in the hand is the same card, ${JSON.stringify([shape, shapeInHand])}`);
  const { lean, grows, paper, moved } = await hand.evaluate(box => {
    const card = box.querySelector('.carry-card');
    const { a, b } = new DOMMatrixReadOnly(getComputedStyle(card).transform);
    const { opacity, boxShadow, backgroundColor } = getComputedStyle(card, '::before');
    return {
      lean: Math.atan2(b, a) * 180 / Math.PI, grows: Math.hypot(a, b), moved: [...window.moved].sort(),
      paper: { opacity, hasShadow: boxShadow !== 'none', isSolid: !/transparent|, 0\)$/.test(backgroundColor) }
    };
  });
  assert.ok(lean > 0.5 && lean < 2.05, `${name}: it leans a little, by ${lean} degrees`);
  assert.ok(Math.abs(grows - 1.02) < 0.001, `${name}: it is a little bigger, ${grows} times`);
  assert.deepEqual(paper, { opacity: '1', hasShadow: true, isSolid: true }, `${name}: it has its paper and its shadow`);
  assert.deepEqual(moved, ['opacity', 'transform'], `${name}: nothing else moves`);
  return place;
}
/** Where the card in the hand is, before it leans. */
export const cardAt = page => page.locator(IN_HAND).evaluate(box => {
  const { e: x, f: y } = new DOMMatrixReadOnly(getComputedStyle(box).transform);
  return { x, y };
});
const isNear = (one, other, what) => {
  for (const way of ['x', 'y']) assert.ok(Math.abs(one[way] - other[way]) < 1.5, `${what}: ${JSON.stringify(one)} is not ${JSON.stringify(other)}`);
};

/** Written just before the page opens, so it rings no catch-up alert. */
const open = (id, title, schedule = null, more = {}) => ({
  id: `carry-${id}`, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [], schedule, ...more
});
const once = (date, time = null) => ({ date, time, repeat: 'none' });
const SAVED = [
  open('milk', 'Buy milk', once('2026-12-23')),
  open('slides', 'Finish the slides', once('2026-12-23')),
  open('dentist', 'Call the dentist', once('2026-12-23', '15:00')),
  open('mom', 'Call mom'),
  open('passport', 'Renew my passport', null, { tag: 'Urgent' }),
  open('gifts', 'Wrap the gifts', once('2026-12-24'), { category: 'home' }),
  open('yoga', 'Yoga class', { date: '2026-12-28', time: '18:00', repeat: 'weekly', weeklyDays: [1] }),
  ...Array.from({ length: 6 }, (_, i) => open(`more-${i}`, `Read chapter ${i + 1}`, once('2026-12-26')))
];

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('carry-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('carry-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

export async function checkCarry(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([withMouse, inParts, withFinger, withKeys].map(walk => walk(browser, origin)));
  console.log('Carrying: another place, day, category and part of the day, with a mouse, a finger and the keyboard passed');
}

/** Opens Reminders for a guest, and gives the tools every walk uses. */
async function openGuest(browser, origin, name, screen) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', ...screen });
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

  const lists = page.locator('.reminders > .rows');
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), REMINDERS);
  const line = title => lists.locator(':scope > :is(.row, .grp):not(.ghost)').filter({ has: page.locator('h2, .row-title').getByText(title, { exact: true }) });
  /** Waits for the list to come to rest, so that a place on the screen is still the right one later. */
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(one => one.id === 'settle'));
  /** The page looks where the hand is on every frame, and then the others still have to make room. */
  const looked = async () => {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await settled();
  };
  return {
    page, saved, line, settled, looked,
    words: title => line(title).locator('.row-title').first(),
    /** Everything from top to bottom, with "----" where the others make room. */
    list: () => lists.locator(':scope > :not(.ghost)').evaluateAll(all => all.filter(part => part.offsetHeight)
      .map(part => part.matches('.rem-gap') ? '----' : part.querySelector('h2, .row-title').textContent)),
    /** What the card in the hand says and what it would become, or nothing when the hand is empty. */
    card: () => page.locator(IN_HAND).evaluateAll(all => all.map(one =>
      [one.querySelector('.row-title'), one.querySelector('.carry-card > small')].map(part => part.textContent).filter(Boolean).join(': ')).join()),
    /** A point in the words of a line, near its upper or its lower edge. */
    async at(title, part = 0.5) {
      const { x, y, height } = await line(title).locator('h2, .row-title').first().boundingBox();
      return { x: x + 40, y: y + height * part };
    },
    says: words => page.locator('.said-words').getByText(words, { exact: true }).waitFor(),
    /** Takes the last change back, and makes sure that everything is as it was. */
    async undo(what) {
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await settled();
      const plain = all => all.map(({ id, category = null, schedule }) => [id, category, schedule]);
      for (let i = 0; i < 40 && JSON.stringify(plain(await saved())) !== JSON.stringify(plain(SAVED)); i += 1) await page.waitForTimeout(50);
      assert.deepEqual(plain(await saved()), plain(SAVED), `${name}: “Undo” after ${what}`);
    },
    /** Waits until this is what is really saved for the reminder. */
    async isSaved(id, expected) {
      const now = async () => {
        const one = (await saved()).find(reminder => reminder.id === `carry-${id}`);
        return Object.fromEntries(Object.keys(expected).map(key => [key, one[key] ?? one.schedule?.[key] ?? null]));
      };
      for (let i = 0; i < 40 && JSON.stringify(await now()) !== JSON.stringify(expected); i += 1) await page.waitForTimeout(50);
      assert.deepEqual(await now(), expected, `${name}: what is saved for ${id}`);
    },
    async done() {
      await page.locator('.carry').first().waitFor({ state: 'detached' });
      const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wider <= 0, `${name}: the page can be pushed sideways by ${wider} px`);
      assert.deepEqual(errors, [], `${name}: carrying raised no errors`);
      assert.deepEqual(left, [], `${name}: carrying sent nothing off the device`);
      await context.close();
    }
  };
}

/** The plain list: the parts of today, what has no day, and one line for all that comes later. */
const BY_PART = [
  'This morning', 'Buy milk', 'Finish the slides', 'Renew my passport',
  'This afternoon', 'Call the dentist', 'Any day', 'Call mom', 'You can forget these for now'
];
/** On two pages side by side the days stay whole. */
const BY_DAY = [
  'Today', 'Call the dentist', 'Buy milk', 'Finish the slides', 'Renew my passport',
  'Any day', 'Call mom',
  'You can forget these for now', 'Wrap the gifts', ...Array.from({ length: 6 }, (_, i) => `Read chapter ${i + 1}`), 'Yoga class'
];

async function withMouse(browser, origin) {
  const { page, saved, line, words, list, card, at, settled, looked, says, undo, isSaved, done } = await openGuest(browser, origin, 'mouse', { viewport: { width: 1920, height: 1080 } });
  await page.getByRole('button', { name: 'Split screen', exact: true }).click();
  await settled();
  const lift = async title => {
    const { x, y } = await at(title);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 7, y, { steps: 3 });
    await settled();
  };
  const over = async (title, part) => {
    const { x, y } = await at(title, part);
    await page.mouse.move(x, y, { steps: 6 });
    await looked();
  };
  let before = await saved();
  assert.deepEqual(await list(), BY_DAY);

  const place = await liftsItself(page, 'mouse', line('Finish the slides'), () => lift('Finish the slides'));
  assert.equal(await card(), 'Finish the slides');
  // It was pulled a little before it came off the page, and from then on it goes with the hand.
  const start = await at('Buy milk');
  await page.mouse.move(start.x, start.y);
  await looked();
  const first = await cardAt(page);
  await page.mouse.move(start.x + 30, start.y + 12);
  await looked();
  const second = await cardAt(page);
  isNear({ x: second.x - first.x, y: second.y - first.y }, { x: 30, y: 12 }, 'mouse: the card goes as far as the hand');
  assert.ok(Math.abs(first.x - place.x) < 12, 'mouse: the hand holds on to where it has pressed');
  await over('Call the dentist', 0.1);
  assert.deepEqual((await list()).slice(0, 5), ['Today', '----', 'Call the dentist', 'Buy milk', 'Renew my passport']);
  assert.equal(await card(), 'Finish the slides', 'only its place is new, so there is nothing to say');
  assert.deepEqual(await saved(), before, 'nothing changes before it is let go');
  await page.mouse.up();
  await says('Order changed');
  assert.deepEqual((await list()).slice(0, 4), ['Today', 'Finish the slides', 'Call the dentist', 'Buy milk']);
  assert.equal(await page.getByRole('textbox', { name: 'Edit reminder title' }).count(), 0, 'letting go is no press');
  await undo('another place');
  assert.deepEqual(await list(), BY_DAY);

  await lift('Call mom');
  await over('Wrap the gifts', 0.9);
  assert.equal(await card(), 'Call mom: tomorrow');
  await page.mouse.up();
  await isSaved('mom', { date: '2026-12-24', time: null, repeat: 'none' });
  await says('Set for tomorrow');
  await undo('another day');

  // A weekly one goes there with its rhythm, and that is said.
  await lift('Yoga class');
  await over('Wrap the gifts', 0.9);
  await page.mouse.up();
  await isSaved('yoga', { date: '2026-12-24', time: '18:00', weeklyDays: [4] });
  await says('Every Thursday from now on');
  await undo('another weekday');

  // Not everywhere is a place for everything. Escape and letting go beside the page take it back too.
  before = await saved();
  await lift('Renew my passport');
  await over('Call mom', 0.2);
  assert.ok(!(await list()).includes('----'), 'there is no room where it cannot stay');
  await page.mouse.up();
  await says('Urgent ones without a day stay in Today');
  await lift('Buy milk');
  await over('Call mom', 0.9);
  await page.keyboard.press('Escape');
  await page.locator(IN_HAND).waitFor({ state: 'detached' });
  await page.mouse.up();
  await lift('Buy milk');
  await page.mouse.move(60, 500, { steps: 4 });
  await looked();
  await page.mouse.up();
  await settled();
  assert.deepEqual(await list(), BY_DAY);
  assert.deepEqual(await saved(), before);

  // By category there is also room for the empty ones, and today has its parts.
  await page.getByRole('button', { name: 'Sort', exact: true }).click();
  await page.getByRole('button', { name: 'All, by category' }).click();
  await settled();
  await lift('Buy milk');
  await over('Wrap the gifts', 0.9);
  assert.equal(await card(), 'Buy milk: Home');
  assert.ok((await list()).includes('Travel'));
  await page.mouse.up();
  await isSaved('milk', { category: 'home', date: '2026-12-23' });
  await undo('another category');
  await page.getByRole('button', { name: 'Sort: By category' }).click();
  await page.getByRole('button', { name: 'All, by day' }).click();
  await page.getByRole('tab', { name: 'Today', exact: true }).click();
  await line('This afternoon').waitFor();
  await settled();
  await lift('Buy milk');
  await over('This evening', 0.9);
  assert.equal(await card(), 'Buy milk: 6 PM');
  await page.mouse.up();
  await isSaved('milk', { category: null, date: '2026-12-23', time: '18:00' });
  await undo('another part of the day');

  // A plain press still means the words.
  await words('Buy milk').click();
  await page.getByRole('textbox', { name: 'Edit reminder title' }).waitFor();
  await done();
}

/** In the plain list a part of the day brings its hour, and what is folded takes a reminder too. */
async function inParts(browser, origin) {
  const { page, saved, list, card, at, settled, looked, undo, isSaved, done } = await openGuest(browser, origin, 'mouse in the parts', { viewport: { width: 1280, height: 900 } });
  const carry = async (title, to, part) => {
    const from = await at(title);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 7, from.y, { steps: 3 });
    await settled();
    const { x, y } = await at(to, part);
    await page.mouse.move(x, y, { steps: 6 });
    await looked();
  };
  assert.deepEqual(await list(), BY_PART);
  const before = await saved();

  await carry('Finish the slides', 'Buy milk', 0.1);
  assert.deepEqual((await list()).slice(0, 4), ['This morning', '----', 'Buy milk', 'Renew my passport']);
  await page.mouse.up();
  await settled();
  assert.deepEqual((await list()).slice(0, 3), ['This morning', 'Finish the slides', 'Buy milk']);
  await undo('another place in the morning');

  await carry('Buy milk', 'Call the dentist', 0.9);
  const words = await card();
  assert.match(words, /^Buy milk: \d+(:30)? PM$/, 'the hour is said before it is let go');
  assert.deepEqual(await saved(), before, 'nothing changes before that');
  await page.mouse.up();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).find(one => one.id === 'carry-milk').schedule.time, REMINDERS);
  const { schedule } = (await saved()).find(one => one.id === 'carry-milk');
  assert.equal(schedule.date, '2026-12-23');
  assert.ok(schedule.time >= '12:00' && schedule.time < '18:00', `${schedule.time} is in the afternoon`);
  await undo('another part of the day');

  await carry('Buy milk', 'Call mom', 0.9);
  await page.mouse.up();
  await isSaved('milk', { date: null, time: null });
  await undo('any day');
  assert.deepEqual(await list(), BY_PART);
  await done();
}

async function withFinger(browser, origin) {
  const { page, saved, line, list, card, at, settled, looked, undo, isSaved, done } = await openGuest(browser, origin, 'finger', { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  const device = await page.context().newCDPSession(page);
  const touch = (type, ...points) => device.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const slide = async (from, to) => {
    for (let i = 1; i <= 10; i += 1) {
      await touch('touchMove', { x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 });
      await page.waitForTimeout(16);
    }
  };
  const scrolled = () => page.locator('.ws-stage-body').evaluate(stage => stage.scrollTop);
  /** Puts the finger down and waits until it has something in the hand. */
  const rest = async point => {
    await touch('touchStart', point);
    await page.locator(IN_HAND).waitFor();
    await settled();
  };
  const before = await saved();

  // The part that waits is one line. All that comes later opens with a tap.
  await page.getByRole('button', { name: 'You can forget these for now', exact: true }).tap();
  await line('Yoga class').waitFor();
  await settled();
  const all = await list();
  assert.deepEqual(all, [...BY_PART.filter(name => name !== 'Call the dentist'), ...BY_DAY.slice(BY_DAY.indexOf('Wrap the gifts'))]);

  // A finger that moves at once scrolls.
  let from = await at('Finish the slides');
  // Both are sent together. To wait for the answer in between would be a rest, and on a slow machine a long one.
  await Promise.all([touch('touchStart', from), slide(from, { x: from.x, y: from.y - 200 })]);
  assert.equal(await card(), '');
  assert.ok(await scrolled() > 100, 'the page scrolls under a finger that does not rest');
  await touch('touchEnd');
  // Back to the top, again and again until the page has stopped rolling on.
  const toTop = () => page.locator('.ws-stage-body').evaluate(stage => {
    const was = stage.scrollTop;
    stage.scrollTop = 0;
    return was;
  });
  for (let i = 0; i < 20 && await toTop() > 0; i += 1) await page.waitForTimeout(150);

  // One that rests picks up. To let go right there changes nothing.
  from = await at('Finish the slides');
  const place = await liftsItself(page, 'finger', line('Finish the slides'), () => rest(from));
  isNear(await cardAt(page), place, 'finger: it rises right where it was');
  assert.equal(await card(), 'Finish the slides');
  await touch('touchEnd');
  await page.locator('.carry').waitFor({ state: 'detached' });
  await settled();
  assert.deepEqual(await list(), all);
  assert.deepEqual(await saved(), before);

  // Now the page holds still, and the finger takes the reminder along.
  await rest(from);
  const to = await at('Buy milk', 0.1);
  await slide(from, to);
  await looked();
  assert.equal(await scrolled(), 0, 'the page does not scroll while something is in the hand');
  assert.deepEqual((await list()).slice(0, 3), ['This morning', '----', 'Buy milk']);
  await touch('touchEnd');
  await settled();
  assert.deepEqual((await list()).slice(0, 3), ['This morning', 'Finish the slides', 'Buy milk']);
  await undo('another place');

  // At the lower edge the page scrolls by itself, so it gets everywhere.
  from = await at('Buy milk');
  await rest(from);
  const edge = await page.locator('.ws-stage-body').evaluate(stage => stage.getBoundingClientRect().bottom);
  await slide(from, { x: from.x, y: edge - 10 });
  await page.waitForFunction(() => {
    const stage = document.querySelector('.ws-stage-body');
    return stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 1;
  });
  await looked();
  assert.equal(await card(), 'Buy milk: Monday');
  await touch('touchEnd');
  await isSaved('milk', { date: '2026-12-28', time: null });
  await undo('a way down the whole page');
  await done();
}

/** With Alt and the arrow keys, for somebody who wants the page to hold still. */
async function withKeys(browser, origin) {
  const { page, words, list, says, undo, isSaved, done } = await openGuest(browser, origin, 'keyboard', { viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const focus = () => page.evaluate(() => document.activeElement.textContent);
  await words('Finish the slides').focus();
  assert.equal(await words('Finish the slides').getAttribute('aria-keyshortcuts'), 'Alt+ArrowUp Alt+ArrowDown');

  await page.keyboard.press('Alt+ArrowUp');
  await says('Order changed');
  assert.deepEqual((await list()).slice(1, 4), ['Finish the slides', 'Buy milk', 'Renew my passport']);
  assert.equal(await focus(), 'Finish the slides', 'the keyboard goes along');
  await undo('one step up');

  await words('Call mom').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await isSaved('mom', { date: '2026-12-23', time: '21:00' });
  await says('Set for today, 9:00 PM');
  assert.deepEqual((await list()).slice(4), ['This afternoon', 'Call the dentist', 'Tonight', 'Call mom', 'You can forget these for now']);
  assert.equal(await focus(), 'Call mom');
  assert.equal(await page.evaluate(() => document.getAnimations().filter(one => one.id === 'settle').length), 0, 'nothing slides');
  await undo('a step into another group');
  await done();
}
