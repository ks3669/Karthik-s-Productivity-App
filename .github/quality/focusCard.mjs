import assert from 'node:assert/strict';
import { until } from './account.mjs';

// From a reminder to its clock and back. "Focus" opens a small card over the page, a press starts two minutes,
// and holding makes them more. The card never fills the screen by itself and never starts a second clock. The
// button to add says what it understood, and the circle that was just ticked takes its tick back.
// Every workspace is a guest with made-up reminders. The clock of the page is moved by the walk.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = Date.UTC(2026, 11, 23, 9, 40);
const REMINDERS = 'karthik_playground_reminders_v1';
const TIMER = 'karthik_playground_pomodoro_v1';
const HISTORY = 'karthik_playground_pomo_history_v1';
const DESKTOP = { name: 'desktop', viewport: { width: 1280, height: 800 } };
const PHONE = { name: 'phone', viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true };
const SMALL = { name: 'small phone', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true };

const reminder = (title, date = null, time = null, more = {}) => ({
  id: `focus-${title}`, title, tag: 'General', completed: false, createdAt: NOW - 300_000, subReminders: [],
  schedule: date && { date, time, repeat: 'none' }, ...more
});
const BANK = 'Review bank statement';
const BILL = 'Pay electric utility bill';
const SAVED = [
  reminder(BANK, '2026-12-23', '15:00'),
  reminder(BILL, '2026-12-23', '17:00'),
  reminder('Move flat', null, null, { subReminders: [{ id: 'call', title: 'Call the landlord', completed: false }] }),
  reminder('Sort the photos')
];

export async function checkFocusCard(browser, origin) {
  // Two at once, because other walks run next to these. All together they made GitHub's small machine so slow
  // that a page of the calendar was turned twice in the walk beside them.
  const waiting = [wholeRound, keysAndSlips, oneClock, wayBack, buttonToAdd, smallScreens, withoutCard, afterReload, twins, skippedBreak];
  await Promise.all([1, 2].map(async () => {
    while (waiting.length) await waiting.shift()(browser, origin);
  }));
  console.log('Focus card: hold to start, one clock, pause, break, done, the pill, the way back of a tick and the button to add passed');
}

/** What is saved as worked, for the only day there is. The card says that a round is over a moment before that is saved. */
async function countedDay(stored) {
  await until(() => stored(HISTORY), 'the minutes that were worked are saved');
  return Object.values(await stored(HISTORY))[0];
}

async function openGuest(browser, origin, { name, ...screen }, look = {}, prepare) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saved => {
    try {
      if (!localStorage.getItem('focus-walk')) for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
    } catch {
      // A blank page has no storage to save to.
    }
  }, { 'focus-walk': '1', [REMINDERS]: JSON.stringify(SAVED), ...look });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    errors.push(`Left the page: ${url.href}`);
    return route.abort();
  });
  await prepare?.(context);
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(origin + '/#reminder');
  await page.getByLabel('New primary reminder').waitFor();
  const card = page.locator('.focus-card');
  const stored = key => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key);
  return {
    page, card, stored,
    pill: page.locator('.focus-pill'),
    hold: card.getByRole('button', { name: /^(Hold to start|Start \d+ minutes)$/ }),
    press: async words => {
      // A press right after the card has changed does not count, as with a double tap.
      await page.clock.fastForward(500);
      await card.getByRole('button', { name: words, exact: true }).click();
    },
    /** A short press on "Hold to start". The clock of the page stands still for it: on a busy machine it would else count as a long one. */
    tapHold: async () => {
      await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
      await card.getByRole('button', { name: /^(Hold to start|Start \d+ minutes)$/ }).click();
      await page.clock.resume();
    },
    async focus(title) {
      if (screen.isMobile) {
        await page.getByRole('button', { name: `More for: ${title}` }).click();
        await page.locator('.row-what').getByRole('button', { name: /^Focus/ }).click();
      } else {
        await page.locator('.reminder-card').filter({ hasText: title }).first().hover();
        await page.getByRole('button', { name: `Focus on reminder: ${title}` }).click();
      }
      await card.waitFor();
    },
    /**
     * The walk moves the clock of the page, but not the one the browser has for its animations. After a big
     * jump the fade would only begin a minute from now, so the walk brings it to its end.
     */
    async closed() {
      for (let i = 0; i < 160 && await card.count(); i += 1) {
        await page.evaluate(() => document.querySelector('.dialog-backdrop')?.getAnimations().forEach(one => one.finish()));
        await page.waitForTimeout(50);
      }
      assert.equal(await card.count(), 0, `${name}: the card is gone`);
    },
    says: words => card.getByText(words, { exact: true }).waitFor(),
    reads: async () => (await card.locator('.focus-dial b').innerText()).trim(),
    saved: async title => (await stored(REMINDERS)).find(one => one.title === title),
    async done(expected = null) {
      assert.deepEqual(errors.filter(error => !expected?.test(error)), [], `${name}: no page error, and no request left the test server`);
      await context.close();
    }
  };
}

/** Holds the button for so long, like a hand does. */
async function holdFor(page, hold, ms, { slip = false } = {}) {
  const box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  if (slip) await page.mouse.move(box.x + box.width / 2, box.y + box.height + 60);
}

async function wholeRound(browser, origin) {
  const { page, card, pill, hold, press, focus, says, reads, saved, stored, closed, done } = await openGuest(browser, origin, DESKTOP);
  await focus(BANK);
  assert.equal(await page.evaluate(() => location.hash), '#reminder', 'The page of the timer does not open by itself');
  assert.equal(await stored(TIMER).then(timer => Boolean(timer?.isRunning)), false, 'Opening the card starts nothing');
  assert.match(await page.locator('.dialog-backdrop').evaluate(one => getComputedStyle(one).backdropFilter), /blur/);

  await holdFor(page, hold, 2300);
  await says('Let go: 25 minutes');
  // The second press of a double tap hits "Done", which comes to where the finger was. It is made inside the
  // page in that very moment, however slow the machine is.
  await page.evaluate(() => new MutationObserver((_, watch) => {
    const answer = [...document.querySelectorAll('.focus-card button')].find(one => one.textContent === 'Done');
    if (!answer) return;
    watch.disconnect();
    answer.click();
    window.isTapped = true;
  }).observe(document.body, { subtree: true, childList: true, characterData: true }));
  await page.mouse.up();
  await page.waitForFunction(() => window.isTapped);
  await says('Until 10:05 AM, then a 5-minute break');
  await says('Focus · round 1 of 4');
  // The clock runs already, so a slow machine may read it some seconds later. What is saved is exact.
  const { durations, roundMinutes = durations.focus } = await stored(TIMER);
  assert.equal(roundMinutes, 25);
  assert.match(await reads(), /^(25:00|24:5\d)$/);

  assert.equal((await saved(BANK)).completed, false, 'A double tap does not finish the task');

  await page.clock.fastForward(60_000);
  await press('Pause');
  await says('Paused');
  const stood = await reads();
  await page.clock.fastForward(120_000);
  assert.equal(await reads(), stood, 'A clock that is paused stands still');
  await press('Resume');

  // Closed, it is a small pill, and the clock goes on. Loading the page again changes nothing about that.
  await page.keyboard.press('Escape');
  await closed();
  await pill.waitFor();
  await page.reload();
  await pill.getByText(BANK).waitFor();
  await pill.click();
  await says('One thing. Everything else can wait.');
  await press('More for this round');
  await card.getByRole('button', { name: '+5 minutes' }).click();
  assert.match(await reads(), /^2[89]:/, 'Five minutes more');

  await page.clock.fastForward(30 * 60_000);
  await says('30 minutes are done.');
  const day = await countedDay(stored);
  assert.deepEqual(day, { minutes: 30, sessions: 1 }, 'The minutes that were really worked are counted');
  await press('Start break');
  await says('Break · 5 minutes');
  await press('Skip break');
  await hold.waitFor();
  assert.equal((await stored(TIMER)).durations.focus, 25, 'The length from the settings stays');
  await press('Not now');
  await closed();
  assert.equal(await pill.count(), 0, 'Nothing runs, so nothing is left on the page');
  await done();
}

async function keysAndSlips(browser, origin) {
  const { page, card, hold, press, focus, says, reads, saved, stored, closed, done, tapHold } = await openGuest(browser, origin, DESKTOP);
  await focus(BILL);
  await holdFor(page, hold, 700, { slip: true });
  await says('Let go here, and nothing starts.');
  await page.mouse.up();
  await page.clock.fastForward(500);
  await hold.waitFor();
  assert.equal(await reads(), '2:00');

  // With the keyboard nobody has to hold anything.
  await hold.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await card.getByRole('button', { name: 'Start 15 minutes', exact: true }).waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await says('Focus · 5 minutes');
  await says('Until 9:45 AM');
  assert.equal((await saved(BILL)).completed, false);

  await page.clock.fastForward(5 * 60_000 + 1000);
  await says('Time is up. Well started.');
  assert.deepEqual(await countedDay(stored), { minutes: 5, sessions: 0 }, 'A short start is not a round');
  await press('Done');
  await closed();
  assert.equal((await saved(BILL)).completed, true);
  await page.locator('.said').getByRole('button', { name: 'Undo' }).click();
  assert.equal((await saved(BILL)).completed, false, 'What was done on the card can be taken back');

  // A step is ticked alone, not the whole reminder.
  await page.locator('.sub').hover();
  await page.getByRole('button', { name: 'Focus on sub-reminder: Call the landlord' }).click();
  await tapHold();
  await says('Focus · 2 minutes');
  await press('Done');
  const flat = await saved('Move flat');
  assert.deepEqual([flat.completed, flat.subReminders[0].completed], [false, true]);
  await done();
}

async function oneClock(browser, origin) {
  const { page, card, pill, hold, press, focus, says, stored, closed, done, tapHold } = await openGuest(browser, origin, DESKTOP);
  await focus(BANK);
  await tapHold();
  await page.keyboard.press('Escape');
  await closed();
  await focus(BILL);
  await says('A clock is already running');
  await card.getByText(/^Review bank statement has [12]:\d\d left\.$/).waitFor();
  await press('Keep the first');
  await closed();
  await pill.getByText(BANK).waitFor();
  assert.equal((await stored(TIMER)).taskLabel, BANK);

  await focus(BILL);
  await press('Switch to this one');
  await hold.waitFor();
  assert.equal((await stored(TIMER)).isRunning, false, 'The new one starts when somebody says so');
  await page.clock.fastForward(500);
  await tapHold();
  await says('Focus · 2 minutes');
  assert.equal((await stored(TIMER)).taskLabel, BILL);

  // The full page of the timer shows the same clock.
  await press('Open the Focus Timer');
  await page.locator('#timerStatus').getByText('Focusing').waitFor();
  assert.equal(await page.getByLabel('Current focus task').inputValue(), BILL);
  assert.match(await page.locator('#timerDisplay').innerText(), /^0[12]:/);
  await page.evaluate(() => { location.hash = 'reminder'; });
  await pill.click();
  await press('More for this round');
  await card.getByRole('button', { name: 'Stop', exact: true }).click();
  await closed();
  assert.equal((await stored(TIMER)).isRunning, false);
  await done();
}

async function wayBack(browser, origin) {
  for (const screen of [DESKTOP, PHONE]) await wayBackOn(browser, origin, screen);
}

async function wayBackOn(browser, origin, screen) {
  const { page, saved, done } = await openGuest(browser, origin, screen);
  const circle = page.getByLabel(`Toggle reminder: ${BANK}`);
  const places = () => page.locator('.reminder-card').evaluateAll(all => all.map(one => {
    const { top, height } = one.getBoundingClientRect();
    return [Math.round(top), Math.round(height)];
  }));
  const before = await places();
  // Both presses are made inside the page: on a slow machine two of ours could come too far apart.
  await circle.evaluate(one => { one.click(); one.click(); });
  await page.locator('.rem-way-back').waitFor();
  assert.equal((await saved(BANK)).completed, true, 'Two presses close together are one');
  await page.clock.fastForward(3000);
  assert.deepEqual(await places(), before, 'Nothing moves while it can be taken back');
  await circle.click();
  assert.equal((await saved(BANK)).completed, false, 'The same circle takes it back');
  assert.equal(await page.locator('.rem-way-back').count(), 0);

  await page.clock.fastForward(1000);
  await circle.focus();
  await page.keyboard.press('Space');
  await page.locator('.rem-way-back').waitFor();
  await page.clock.fastForward(6100);
  await page.locator('.rem-way-back').waitFor({ state: 'detached' });
  assert.equal((await saved(BANK)).completed, true, 'After that it is done and leaves');
  assert.equal(await page.locator('.reminders .is-ticking').count(), 0);

  // Taken back in the quiet line, the circle knows it at once.
  await page.getByLabel(`Toggle reminder: ${BILL}`).click();
  await page.locator('.said').getByRole('button', { name: 'Undo' }).click();
  await page.locator('.rem-way-back').waitFor({ state: 'detached' });
  assert.equal((await saved(BILL)).completed, false);
  await done();
}

async function buttonToAdd(browser, origin) {
  const { page, saved, done } = await openGuest(browser, origin, DESKTOP);
  const field = page.getByLabel('New primary reminder');
  const go = page.locator('.reminder-composer .go');
  for (const [words, button] of [
    ['Call mum', 'Add'],
    ['Call mum on friday 5pm', 'Add for Friday, 5 PM'],
    ['Call mum tomorrow 5:30pm', 'Add for tomorrow, 5:30 PM'],
    ['Call mum', 'Add']
  ]) {
    await field.fill(words);
    await go.getByText(button, { exact: true }).waitFor();
  }
  await field.fill('Call mum on friday 5pm');
  await go.click();
  assert.deepEqual((await saved('Call mum')).schedule.date, '2026-12-25', 'It adds what it says');
  await done();
}

async function smallScreens(browser, origin) {
  for (const screen of [PHONE, SMALL]) {
    const { page, card, pill, hold, focus, says, closed, done } = await openGuest(browser, origin, screen);
    const { width, height } = screen.viewport;
    const field = page.getByLabel('New primary reminder');
    await field.fill('Send the papers for the new flat every monday, wednesday and friday 9am');
    const overflow = await page.locator('.reminder-composer').evaluate(box => {
      const outer = box.getBoundingClientRect();
      const go = box.querySelector('.go').getBoundingClientRect();
      return go.right > outer.right || go.left < outer.left || go.bottom > outer.bottom;
    });
    assert.equal(overflow, false, `${screen.name}: a long day stays inside the line`);
    await field.fill('');
    await focus(BANK);
    const box = await card.boundingBox();
    assert(Math.abs(box.y + box.height / 2 - height / 2) < 6 && box.x >= 12 && box.x + box.width <= width - 12, `${screen.name}: the card stands in the middle`);
    await hold.tap();
    await says('Focus · 2 minutes');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.keyboard.press('Escape');
    await pill.waitFor();
    await closed();
    const at = await pill.boundingBox();
    assert(at.x >= 0 && at.x + at.width <= width && at.height >= 40, `${screen.name}: the pill is in sight and big enough`);
    assert.equal(await pill.evaluate(one => {
      const { left, top, width: wide, height: tall } = one.getBoundingClientRect();
      return one.contains(document.elementFromPoint(left + wide / 2, top + tall / 2));
    }), true, `${screen.name}: nothing lies over the pill`);
    await done();
  }
}

/** The file with the card does not arrive. The list stays, and "Focus" goes to the page of the timer. */
async function withoutCard(browser, origin) {
  let isBlocked = true;
  const { page, card, done } = await openGuest(browser, origin, DESKTOP, {}, context =>
    context.route('**/assets/pomodoro-*.js', route => isBlocked ? route.abort() : route.fallback()));
  await page.locator('.reminder-card').filter({ hasText: BANK }).hover();
  isBlocked = false;
  await page.getByRole('button', { name: `Focus on reminder: ${BANK}` }).click();
  await page.waitForFunction(() => location.hash === '#pomodoro');
  assert.equal(await card.count(), 0);
  await done(/Failed to fetch dynamically imported module/);
}

/** After a reload the card still knows what the time was for. */
async function afterReload(browser, origin) {
  const { page, pill, hold, press, focus, says, saved, stored, closed, done, tapHold } = await openGuest(browser, origin, DESKTOP);
  // Enter that is still down from the page starts nothing. Letting go after Escape does not either.
  await focus(BILL);
  await hold.focus();
  assert.equal(await hold.evaluate(one => one.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }))), false, 'Enter that is held does not press the button');
  await holdFor(page, hold, 700);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await closed();
  assert.equal(Boolean((await stored(TIMER))?.isRunning), false, 'Letting go after Escape starts nothing');

  await focus(BILL);
  await says('One thing. Everything else can wait.');
  await tapHold();
  await says('Focus · 2 minutes');
  await page.keyboard.press('Escape');
  await closed();
  await page.reload();
  await pill.getByText(BILL).waitFor();
  await page.clock.fastForward(121_000);
  await pill.getByText('Time is up').waitFor();
  await pill.click();
  await press('Done');
  await closed();
  assert.equal((await saved(BILL)).completed, true);
  await done();
}

/** With breaks that start by themselves, skipping one leads to the button to start, not to the round before. */
async function skippedBreak(browser, origin) {
  const { page, hold, press, focus, says, done } = await openGuest(browser, origin, DESKTOP, {
    [TIMER]: JSON.stringify({ durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 1500, autoStart: true, soundEnabled: false })
  });
  await focus(BANK);
  await hold.focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await says('Focus · round 1 of 4');
  await page.clock.fastForward(25 * 60_000);
  await says('Break · 5 minutes');
  await press('Skip break');
  await hold.waitFor();
  await done();
}

/** Two with the same words: after a reload nobody knows which one it was, so nothing offers to tick one. */
async function twins(browser, origin) {
  const bank = SAVED.find(one => one.title === BANK);
  const { page, card, pill, press, says, stored, closed, done, tapHold } = await openGuest(browser, origin, DESKTOP, {
    [REMINDERS]: JSON.stringify([...SAVED, { ...bank, id: 'twin' }])
  });
  const second = async () => {
    await page.locator('.reminder-card').filter({ hasText: BANK }).nth(1).hover();
    await page.getByRole('button', { name: `Focus on reminder: ${BANK}` }).nth(1).click();
    await card.waitFor();
  };
  await second();
  await tapHold();
  await says('Focus · 2 minutes');
  await page.keyboard.press('Escape');
  await closed();
  await pill.waitFor();
  await page.reload();
  await page.locator('.reminder-card').filter({ hasText: BANK }).nth(1).waitFor();
  assert.equal((await stored(TIMER)).isRunning, true, 'The clock goes on');
  assert.equal(await pill.count(), 0, 'Nothing guesses which of the two it is');
  // "Focus" says which one it is, and only that one is ticked.
  const pressed = await page.locator('.reminder-card').filter({ hasText: BANK }).nth(1).getAttribute('data-reminder-id');
  await second();
  await press('Done');
  const ticked = (await stored(REMINDERS)).filter(one => one.title === BANK && one.completed);
  assert.equal(ticked.length, 1, 'One of the two is ticked');
  assert.equal(ticked[0].id, pressed);
  await done();
}
