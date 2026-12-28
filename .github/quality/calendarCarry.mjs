import assert from 'node:assert/strict';
import { DESKTOP, PHONE, REMINDERS, SAVED, openCalendar } from './calendar.mjs';
import { IN_HAND, liftsItself } from './carry.mjs';

// Carrying a reminder in the calendar: to another day of the week or the month, to "Any day" and back. Its
// time and how often it comes stay the same. Held at a side, the calendar turns. A mouse pulls and a
// finger rests first. One quiet line says what has happened, with an "Undo". The workspace is that of
// calendar.mjs: a guest with made-up reminders, on Wednesday December 23, 2026, 9:40.

export async function checkCalendarCarry(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([toAnotherDay, overTheSide, inAMonth, byFinger, whileWriting, onASmallPhone, withoutMovement].map(walk => walk(browser, origin)));
  console.log('Carrying in the calendar: another day, any day, another week and month, with a mouse and a finger, also while somebody writes, passed');
}

/** The calendar, and a hand for it. */
async function openWithHand(browser, origin, screen) {
  const tools = await openCalendar(browser, origin, screen);
  const { page, name, day } = tools;
  const place = iso => iso ? day(iso) : page.locator('.cal-any');
  const all = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), REMINDERS);
  /** The page looks where the hand is on every frame, and then the others still have to make room. */
  const looked = async () => {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.waitForFunction(() => !document.getAnimations().some(one => ['settle', 'turn'].includes(one.id)));
  };
  const words = (iso, title) => place(iso).locator('.cal-title').getByText(title, { exact: true });
  const at = async (iso, title) => {
    await words(iso, title).scrollIntoViewIfNeeded();
    const { x, y, width, height } = await words(iso, title).boundingBox();
    return { x: x + Math.min(20, width / 2), y: y + height / 2 };
  };
  /** A point on a day or on "Any day", from its upper to its lower edge. */
  const on = async (iso, part = 0.5) => {
    const { x, y, width, height } = await place(iso).boundingBox();
    return { x: x + width / 2, y: y + height * part };
  };
  return {
    ...tools, all, looked, at, on,
    /** Brings a day to the middle of the screen. Near an edge of it the page would scroll along with the hand. */
    bring: iso => place(iso).evaluate(part => part.scrollIntoView({ block: 'center' })),
    /** What stands on a day or under "Any day", with "----" where the others make room. */
    lines: iso => place(iso).locator('.cal-items > li:visible').evaluateAll(lines => lines.map(line =>
      line.matches('.cal-gap') ? '----' : line.innerText.replace(/\s+/g, ' ').trim())),
    /** What the card in the hand says, or nothing when the hand is empty. */
    card: () => page.locator(IN_HAND).evaluateAll(hands => hands.map(one => one.querySelector('.cal-title').textContent).join()),
    async lift(iso, title) {
      const { x, y } = await at(iso, title);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 7, y, { steps: 3 });
      await looked();
    },
    async over(iso, part) {
      const { x, y } = await on(iso, part);
      await page.mouse.move(x, y, { steps: 6 });
      await looked();
    },
    says: said => page.locator('.said-words').getByText(said, { exact: true }).waitFor(),
    /** Waits until this is what is really saved for the reminder. */
    async isSaved(id, expected) {
      const now = async () => {
        const one = (await all()).find(reminder => reminder.id === `cal-${id}`);
        return Object.fromEntries(Object.keys(expected).map(key => [key, one.schedule?.[key] ?? null]));
      };
      for (let i = 0; i < 40 && JSON.stringify(await now()) !== JSON.stringify(expected); i += 1) await page.waitForTimeout(50);
      assert.deepEqual(await now(), expected, `${name}: what is saved for ${id}`);
    },
    /** Takes the last change back, and makes sure that everything is as it was. */
    async undo(what) {
      // A press right after letting go still belongs to the hand. No person is as fast as this walk.
      await page.waitForTimeout(150);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      const plain = saved => saved.map(({ id, schedule }) => [id, schedule]);
      for (let i = 0; i < 40 && JSON.stringify(plain(await all())) !== JSON.stringify(plain(SAVED)); i += 1) await page.waitForTimeout(50);
      assert.deepEqual(plain(await all()), plain(SAVED), `${name}: “Undo” after ${what}`);
      await looked();
    },
    async done() {
      await page.locator('.carry').first().waitFor({ state: 'detached' });
      const wider = await page.locator('.ws-stage-body').evaluate(stage => stage.scrollWidth - stage.clientWidth);
      assert.ok(wider <= 0, `${name}: the arrows beside the days make the page wider by ${wider} px`);
      await tools.done();
    }
  };
}

async function toAnotherDay(browser, origin) {
  const { page, all, day, entry, picked, button, lines, card, at, lift, over, says, isSaved, undo, looked, done } = await openWithHand(browser, origin, DESKTOP);
  let before = await all();

  // Nothing changes before it is let go. The clock decides where it stands on its new day.
  await liftsItself(page, 'a day', entry('2026-12-23', 'Call the dentist'), () => lift('2026-12-23', 'Call the dentist'));
  assert.equal(await card(), 'Call the dentist');
  await over('2026-12-24');
  assert.deepEqual(await lines('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train', '----']);
  assert.deepEqual(await lines('2026-12-23'), ['Buy milk']);
  assert.deepEqual(await all(), before);
  await page.mouse.up();
  await says('Moved to tomorrow');
  await isSaved('dentist', { date: '2026-12-24', time: '15:00', repeat: 'none' });
  assert.deepEqual(await lines('2026-12-24'), ['8 AM Water the plants', '10 AM Book the train', '3 PM Call the dentist']);
  assert.equal(await picked.count(), 0, 'letting go is no press');
  assert.equal(await button('Show it').count(), 0, 'what can be seen needs no way to it');
  await undo('another day');

  // Above the days it has no day any more, and what waits there gets one.
  await lift('2026-12-23', 'Call the dentist');
  await over(null);
  assert.ok((await lines(null)).includes('----'));
  await page.mouse.up();
  await says('Any day is fine now');
  await isSaved('dentist', { date: null, time: null });
  await undo('no day');
  await lift(null, 'Call mom');
  await over('2026-12-26');
  await page.mouse.up();
  await isSaved('mom', { date: '2026-12-26', time: null, repeat: 'none' });
  await undo('a first day');

  // What has no time can stand before or behind another one.
  await button('Next week').click();
  await looked();
  const chapters = await lines('2026-12-29');
  await lift('2026-12-29', 'Read chapter 3');
  const { x, y } = await at('2026-12-29', 'Read chapter 1');
  await page.mouse.move(x, y - 4, { steps: 6 });
  await looked();
  const [plants, one, two, three, ...others] = chapters;
  assert.deepEqual(await lines('2026-12-29'), [plants, '----', one, two, ...others]);
  await page.mouse.up();
  await says('Order changed');
  assert.deepEqual(await lines('2026-12-29'), [plants, three, one, two, ...others]);
  await undo('another order');
  assert.deepEqual(await lines('2026-12-29'), chapters);
  await button('Previous week').click();
  await looked();

  // Not everything can go everywhere, and then the line says why. Escape and letting go beside the page take it back.
  before = await all();
  await lift('2026-12-23', 'Buy milk');
  await over('2026-12-21');
  assert.deepEqual(await lines('2026-12-21'), []);
  await page.mouse.up();
  await says('That day is over, so it stays where it was');
  await lift('2026-12-24', 'Water the plants');
  await over('2026-12-26');
  await page.mouse.up();
  await says('It comes every day anyway');
  await lift('2026-12-23', 'Buy milk');
  await over('2026-12-25');
  await page.keyboard.press('Escape');
  await page.locator(IN_HAND).waitFor({ state: 'detached' });
  await page.mouse.up();
  await lift('2026-12-23', 'Buy milk');
  await page.mouse.move(60, 600, { steps: 4 });
  await looked();
  await page.mouse.up();
  await looked();
  assert.deepEqual(await all(), before);
  assert.deepEqual(await lines('2026-12-23'), ['3 PM Call the dentist', 'Buy milk']);

  // A day that is open stays open, and has the new row at once. A plain press still opens what it is on.
  await entry('2026-12-24', 'Book the train').click();
  await picked.waitFor();
  await lift('2026-12-23', 'Buy milk');
  await over('2026-12-24', 0.9);
  await page.mouse.up();
  await picked.locator('.row-title').getByText('Buy milk', { exact: true }).waitFor();
  assert.equal(await day('2026-12-24').getAttribute('class').then(names => names.includes('is-open')), true);
  await undo('a day that is open');
  await done();
}

/** Held at a side the week turns. So a reminder gets everywhere, and a rhythm goes along as a whole. */
async function overTheSide(browser, origin) {
  const { page, heading, lines, lift, over, says, isSaved, undo, button, done } = await openWithHand(browser, origin, DESKTOP);
  const isNow = async words => {
    for (let i = 0; i < 60 && await heading() !== words; i += 1) await page.waitForTimeout(50);
    assert.equal(await heading(), words);
  };
  const { x, y, width } = await page.locator('.cal-in').boundingBox();
  await lift('2026-12-23', 'Buy milk');
  await page.mouse.move(x + width - 6, y + 120, { steps: 6 });
  await page.locator('.cal-edge.is-right.is-on').waitFor();
  await isNow('Dec 27 to Jan 2, 2027');
  await over('2027-01-01');
  assert.equal(await page.locator('.cal-edge.is-on').count(), 0);
  assert.deepEqual(await lines('2027-01-01'), ['8 AM Water the plants', '9 AM Pay rent', '----']);
  await page.mouse.up();
  await isSaved('milk', { date: '2027-01-01', time: null, repeat: 'none' });
  await undo('another week');

  await lift('2027-01-01', 'Pay rent');
  await over('2026-12-31');
  assert.deepEqual(await lines('2027-01-01'), ['8 AM Water the plants'], 'the turn that is taken is gone from its day');
  await page.mouse.up();
  await isSaved('rent', { date: '2026-12-31', time: '09:00', repeat: 'monthly' });
  await says('Every month on the 31st from now on');
  await undo('another day of the month');

  // And back again on the other side.
  await lift('2027-01-01', 'Pay rent');
  await page.mouse.move(x + 6, y + 120, { steps: 10 });
  await isNow('Dec 20 to 26, 2026');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await button('Undo').count(), 0);
  await done();
}

async function inAMonth(browser, origin) {
  const { page, heading, entry, lines, lift, over, says, isSaved, undo, button, looked, done } = await openWithHand(browser, origin, DESKTOP);
  await button('Month').click();
  await page.getByLabel('Month Calendar').waitFor();
  await looked();
  // On a full day there is only room for some. The one that was put there is among them.
  await liftsItself(page, 'a month', entry('2026-12-23', 'Buy milk'), () => lift('2026-12-23', 'Buy milk'));
  await over('2026-12-29', 0.95);
  assert.deepEqual(await lines('2026-12-29'), ['Read chapter 1', '----', '5 more']);
  await page.mouse.up();
  await says('Moved to Tuesday');
  assert.deepEqual(await lines('2026-12-29'), ['Read chapter 1', 'Buy milk', '5 more']);
  await undo('a full day');

  await lift('2026-12-24', 'Book the train');
  const { x, y, width } = await page.locator('.cal-in').boundingBox();
  await page.mouse.move(x + width - 6, y + 200, { steps: 6 });
  for (let i = 0; i < 60 && await heading() !== 'January 2027'; i += 1) await page.waitForTimeout(50);
  assert.equal(await heading(), 'January 2027');
  await over('2027-01-20');
  await page.mouse.up();
  await isSaved('train', { date: '2027-01-20', time: '10:00', repeat: 'none' });
  await undo('another month');
  await done();
}

/** A real finger, because only with one the browser scrolls by itself. */
async function fingerOn(page, looked) {
  const device = await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => device.send('Input.dispatchTouchEvent', { type, touchPoints });
  const stage = page.locator('.ws-stage-body');
  return {
    touch, stage,
    scrolled: () => stage.evaluate(part => part.scrollTop),
    async slide(from, to) {
      for (let i = 1; i <= 10; i += 1) {
        await touch('touchMove', { x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 });
        await page.waitForTimeout(16);
      }
    },
    /** Puts the finger down and waits until it has something in the hand. */
    async rest(point) {
      await touch('touchStart', point);
      await page.locator(IN_HAND).waitFor();
      await looked();
    }
  };
}

/** The phone is a little lower than others, so that the page is long enough to scroll. */
async function byFinger(browser, origin) {
  const { page, name, all, entry, lines, card, at, on, bring, looked, isSaved, says, undo, button, done } = await openWithHand(browser, origin, { ...PHONE, viewport: { ...PHONE.viewport, height: 740 } });
  const { touch, slide, rest, stage, scrolled } = await fingerOn(page, looked);

  // A finger that moves at once scrolls.
  let from = await at('2026-12-24', 'Book the train');
  // Both are sent together. To wait for the answer in between would be a rest, and on a slow machine a long one.
  await Promise.all([touch('touchStart', from), slide(from, { x: from.x, y: from.y - 160 })]);
  assert.equal(await card(), '');
  assert.ok(await scrolled() > 80, `${name}: the page scrolls under a finger that does not rest`);
  await touch('touchEnd');
  const stop = () => stage.evaluate(part => { const was = part.scrollTop; part.scrollTop = 0; return was; });
  for (let i = 0; i < 20 && await stop() > 0; i += 1) await page.waitForTimeout(150);

  // One that rests picks up, and then the page holds still.
  await bring('2026-12-24');
  from = await at('2026-12-23', 'Buy milk');
  const top = await scrolled();
  await liftsItself(page, name, entry('2026-12-23', 'Buy milk'), () => rest(from));
  assert.equal(await card(), 'Buy milk');
  const { y, height } = await page.locator(IN_HAND).locator('.cal-ev').boundingBox();
  assert.ok(y + height < from.y, `${name}: it floats above the finger, where it can be seen`);
  await slide(from, { ...await on('2026-12-24'), x: from.x });
  await looked();
  assert.ok((await lines('2026-12-24')).includes('----'));
  assert.equal(await scrolled(), top, `${name}: the page does not scroll while something is in the hand`);
  await touch('touchEnd');
  await isSaved('milk', { date: '2026-12-24', time: null, repeat: 'none' });
  await says('Moved to tomorrow');
  await undo('another day');

  await bring('2026-12-21');
  from = await at('2026-12-23', 'Buy milk');
  await rest(from);
  await slide(from, { ...await on(null), x: from.x });
  await looked();
  await touch('touchEnd');
  await isSaved('milk', { date: null });
  await undo('no day');

  // To let go right there changes nothing. A month has only dots here, and those are for looking.
  const before = await all();
  await rest(await at('2026-12-23', 'Buy milk'));
  await touch('touchEnd');
  await looked();
  await button('Month').click();
  await page.getByLabel('Month Calendar').waitFor();
  await looked();
  await touch('touchStart', await on('2026-12-29', 0.8));
  await page.waitForTimeout(600);
  assert.equal(await card(), '');
  await touch('touchEnd');
  assert.deepEqual(await all(), before);
  await done();
}

/** A finger does not take the keyboard out of a field. What is written there is kept all the same. */
async function whileWriting(browser, origin) {
  const { page, name, entry, picked, at, on, bring, looked, rested, saved, isSaved, done } = await openWithHand(browser, origin, PHONE);
  const { touch, slide, rest } = await fingerOn(page, looked);
  const carry = async (from, to, title) => {
    await bring(to);
    await rested();
    const start = await at(from, title);
    await rest(start);
    await slide(start, { ...await on(to), x: start.x });
    await looked();
    await touch('touchEnd');
    await isSaved('milk', { date: to });
  };
  await entry('2026-12-23', 'Buy milk').tap();
  // The page slides to what has opened. A finger that comes down on the way finds something else there.
  await rested();
  await picked.locator('.row-title').getByText('Buy milk', { exact: true }).tap();
  await picked.locator('.row-title.is-edited').fill('Buy oat milk');
  await carry('2026-12-23', '2026-12-24', 'Buy milk');
  assert.equal((await saved('milk')).title, 'Buy oat milk', `${name}: a half-written title is kept`);

  // A press right after letting go still belongs to the hand. No person is as fast as this walk.
  await page.waitForTimeout(150);
  await entry('2026-12-24', 'Buy oat milk').tap();
  await rested();
  await page.getByRole('button', { name: 'More for: Buy oat milk', exact: true }).tap();
  await page.getByRole('button', { name: 'Add a step', exact: true }).tap();
  await page.getByLabel('New step').pressSequentially('Take a bag');
  await carry('2026-12-24', '2026-12-25', 'Buy oat milk');
  assert.deepEqual((await saved('milk')).subReminders.map(step => step.title), ['Take a bag'], `${name}: a half-written step is kept`);
  await done();
}

async function withoutMovement(browser, origin) {
  const { page, lines, lift, over, isSaved, undo, done } = await openWithHand(browser, origin, { ...DESKTOP, name: 'without movement', reducedMotion: 'reduce' });
  await lift('2026-12-23', 'Buy milk');
  await over('2026-12-25');
  assert.deepEqual(await lines('2026-12-25'), ['8 AM Water the plants', '----']);
  assert.equal(await page.evaluate(() => document.getAnimations().filter(one => one.effect.getTiming().duration > 20).length), 0, 'nothing slides');
  assert.equal(await page.locator('.carry-card').evaluate(card => getComputedStyle(card).transform), 'matrix(1, 0, 0, 1, 0, 0)', 'nothing leans');
  await page.mouse.up();
  await isSaved('milk', { date: '2026-12-25' });
  // Nobody could see it land, so a light says for a moment where it is now.
  assert.equal((await page.locator('.cal-lit').innerText()).trim(), 'Buy milk');
  await page.locator('.cal-lit').waitFor({ state: 'detached' });
  await undo('a step without movement');
  await done();
}

/**
 * On the smallest phone, from far below up to "Any day": the finger stays at the upper edge, and the page goes
 * by. What makes room on top must not push the page back again. And the arrows fit into the small margin there.
 */
async function onASmallPhone(browser, origin) {
  const { page, name, lines, at, bring, looked, isSaved, says, undo, button, done } = await openWithHand(browser, origin, { ...PHONE, viewport: { width: 320, height: 640 }, name: 'a small phone' });
  const { touch, slide, rest, stage, scrolled } = await fingerOn(page, looked);
  await button('Next week').click();
  await looked();
  await bring('2026-12-30');
  const from = await at('2026-12-29', 'Read chapter 5');
  assert.ok(await scrolled() > 200, `${name}: “Any day” is far above`);
  await rest(from);
  await page.evaluate(() => {
    window.rooms = [];
    const look = () => {
      const gap = document.querySelector('.cal-gap');
      const room = gap && (gap.closest('.cal-day')?.dataset.day ?? 'any day');
      if (gap && room !== window.rooms.at(-1)) window.rooms.push(room);
      requestAnimationFrame(look);
    };
    look();
  });
  assert.equal(await stage.evaluate(part => getComputedStyle(part).overflowAnchor), 'none', `${name}: the browser does not scroll by itself now`);
  const { y } = await stage.boundingBox();
  // “Any day” needs one line more for it.
  await slide(from, { x: 60, y: y + 8 });
  for (let i = 0; i < 100 && await scrolled() > 0; i += 1) await page.waitForTimeout(50);
  assert.equal(await scrolled(), 0, `${name}: the page gets up to its beginning`);
  await looked();
  assert.ok((await lines(null)).includes('----'), `${name}: “Any day” has made room`);
  const rooms = await page.evaluate(() => window.rooms);
  assert.deepEqual(rooms, [...new Set(rooms)], `${name}: on the way every place makes room once, and none of them again and again`);
  await touch('touchEnd');
  await says('Any day is fine now');
  await isSaved('more-4', { date: null });
  await undo('the way up to “Any day”');
  await done();
}
