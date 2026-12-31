import assert from 'node:assert/strict';
import { openToday } from './leaves.mjs';
import { openFilters } from './reminders.mjs';

// Reminder alerts must reach people inside the app whatever their browser says about
// notifications. Each workspace here is a guest with made-up reminders and its own clock.
//
// Jumping that clock leaves it ahead of the browser's own animation clock, so animations that
// start after a jump never end here. Everything that needs one to end (moving between pages,
// one card making room for another) is checked before the first jump. After a jump a page is
// always loaded afresh, and a card is only looked for, never counted.
const at = (hour, minute) => new Date(Date.UTC(2026, 4, 11, hour, minute));
const REMINDERS = 'karthik_playground_reminders_v1';

/** An open reminder, made at 7:00 this morning. */
const open = (id, title, time = null) => ({
  id, title, tag: 'General', completed: false, createdAt: at(7, 0).getTime(), subReminders: [],
  schedule: { date: '2026-05-11', time, repeat: 'none' }
});

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('alerts-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('alerts-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

/**
 * This test browser always answers that notifications are blocked. The other answers are acted
 * out by a stand-in that also notes each desktop alert the app asks for.
 */
function actOutNotifications(answer) {
  const made = [];
  window.madeNotifications = made;
  window.Notification = class {
    static permission = answer;
    static async requestPermission() {
      this.permission = 'granted';
      return 'granted';
    }
    constructor(title) {
      made.push(title);
    }
    close() {}
  };
}

async function openWorkspace(browser, origin, errors, { notifications, reminders, ...screen } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  if (notifications) await context.addInitScript(actOutNotifications, notifications);
  if (reminders) await context.addInitScript(saveAsGuest, [REMINDERS, reminders]);
  // Keep all traffic on the local static server.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
  });
  const page = await context.newPage();
  // The page believes it is 9:25 and its clock runs on from there.
  await page.clock.install({ time: at(9, 25) });
  await openReminders(page, origin);
  return { context, page };
}

async function openReminders(page, origin) {
  await page.goto(origin + '/#reminder');
  await page.locator('.ws-shell').waitFor();
  await page.getByLabel('New primary reminder').waitFor();
}

/** The alert switches are behind the dots of the page. Pressing anything else closes them again. */
async function openMenu(page) {
  const dots = page.getByRole('button', { name: 'More', exact: true });
  if (await dots.getAttribute('aria-expanded') === 'false') await dots.click();
}

async function addReminder(page, text, title) {
  const input = page.getByLabel('New primary reminder');
  await input.fill(text);
  await input.press('Enter');
  await page.getByLabel('Toggle reminder: ' + title, { exact: true }).waitFor();
}

/** Gives a check that should show nothing enough time to show something. */
async function staysQuiet(page, locator, what) {
  await page.waitForTimeout(700);
  assert.equal(await locator.count(), 0, what);
}

export async function checkAlerts(browser, origin) {
  const errors = [];

  // A browser that blocks notifications.
  const { context, page } = await openWorkspace(browser, origin, errors);
  assert.equal(await page.evaluate(() => Notification.permission), 'denied');
  const stack = page.locator('.alert-toast-stack');
  const summary = page.locator('.alert-toast-summary');
  const cards = page.locator('.alert-toast-card:not(.alert-toast-summary)');
  const card = title => cards.filter({ hasText: title });
  const testAlert = page.getByRole('button', { name: 'Test alert', exact: true });
  const alertsOn = page.getByRole('button', { name: 'Alerts on', exact: true });
  const alertsMuted = page.getByRole('button', { name: 'Alerts muted', exact: true });
  await openMenu(page);
  assert.equal(await alertsOn.getAttribute('aria-pressed'), 'true');

  // A card follows the person to other pages, and View brings them back to Reminders.
  await testAlert.click();
  await cards.first().waitFor();
  await page.goto(origin + '/#home');
  await page.getByLabel('New primary reminder').waitFor({ state: 'detached' });
  assert.equal(await cards.count(), 1, 'The card is still there on Home');
  await cards.getByRole('button', { name: 'View' }).click();
  await page.getByLabel('New primary reminder').waitFor();
  await stack.waitFor({ state: 'detached' });

  // More alerts than fit are counted instead of dropped. The menu and its button stay free of them.
  await openMenu(page);
  for (let shown = 1; shown <= 6; shown++) {
    await testAlert.click();
    if (shown > 1) await summary.getByText(shown + ' reminders due').waitFor();
  }
  await summary.getByText('6 reminders due · newest 4 shown').waitFor();
  await cards.nth(4).waitFor({ state: 'detached' });
  assert.equal(await cards.count(), 4);
  await page.waitForFunction(() => [...document.querySelectorAll('.alert-toast-card')]
    .every(shown => getComputedStyle(shown).opacity === '1'));

  // Phone, tablet and desktop: the cards stay on screen with Clear all in reach.
  const clearAll = summary.getByRole('button', { name: 'Clear all' });
  for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    const box = await stack.boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= width, 'Alert cards fit at ' + width);
    const button = await clearAll.boundingBox();
    assert(button && button.y >= 0 && button.y + button.height <= height, 'Clear all in reach at ' + width);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      'No sideways scroll at ' + width);
  }
  await clearAll.click();
  await stack.waitFor({ state: 'detached' });
  console.log('Alert cards on every page, counted and cleared on phone, tablet and desktop passed');

  // The page stays open and the time arrives.
  await addReminder(page, 'Stand-up today at 9:30am', 'Stand-up');
  await staysQuiet(page, cards, 'No alert before its time');
  await page.clock.fastForward('05:10');
  await card('Stand-up').waitFor();
  await page.getByRole('status').filter({ hasText: 'Reminder due: Stand-up' }).waitFor({ state: 'attached' });

  // A snoozed alert stays away for its 15 minutes, then comes back. The choices open in place.
  assert.equal(await card('Stand-up').locator('.alert-snooze-chip').count(), 0, 'The choices for later are closed at first');
  await card('Stand-up').getByRole('button', { name: 'Later: Stand-up', exact: true }).click();
  await card('Stand-up').locator('.alert-snooze-chip', { hasText: '15m' }).click();
  await card('Stand-up').waitFor({ state: 'detached' });
  await page.clock.fastForward('10:00');
  await staysQuiet(page, cards, 'A snoozed alert stays away until its time');
  await page.clock.fastForward('05:20');
  await card('Stand-up').waitFor();
  await card('Stand-up').getByRole('button', { name: 'Got it' }).click();
  await card('Stand-up').waitFor({ state: 'detached' });

  // An alert that was seen does not return after a reload.
  await page.reload();
  await page.getByLabel('Toggle reminder: Stand-up', { exact: true }).waitFor();
  await page.clock.fastForward('00:11');
  await staysQuiet(page, cards, 'A seen alert stays away after reload');

  // The app is closed while a reminder comes due, then opened on another page.
  await addReminder(page, 'Lunch call today at 11am', 'Lunch call');
  await staysQuiet(page, cards, 'No alert for a reminder that is still ahead');
  await page.goto('about:blank');
  await page.clock.setSystemTime(at(12, 0));
  await page.goto(origin + '/#home');
  await card('Lunch call').waitFor();
  await card('Lunch call').getByRole('button', { name: 'Got it' }).click();
  await card('Lunch call').waitFor({ state: 'detached' });
  await page.goto('about:blank');
  await openReminders(page, origin);
  console.log('Alerts at the due time, after snooze and after being closed passed');

  // Muted means silent. Turning alerts back on shows what was missed.
  await openMenu(page);
  await alertsOn.click();
  assert.equal(await alertsMuted.getAttribute('aria-pressed'), 'false');
  await addReminder(page, 'Quiet task today at 12:30pm', 'Quiet task');
  await page.clock.fastForward('31:00');
  await staysQuiet(page, cards, 'Muted alerts stay silent');
  await page.reload();
  await openMenu(page);
  await alertsMuted.waitFor();
  await alertsMuted.click();
  await card('Quiet task').waitFor();
  await alertsOn.waitFor();
  await card('Quiet task').getByRole('button', { name: 'Got it' }).click();
  await stack.waitFor({ state: 'detached' });

  // The blocked button explains what to do.
  const blocked = page.getByRole('button', { name: 'Desktop alerts blocked', exact: true });
  await openMenu(page);
  assert.equal(await blocked.getAttribute('aria-expanded'), 'false');
  await blocked.click();
  await page.getByRole('note').getByText(/You still get alerts here in the app/).waitFor();
  await page.getByRole('note').getByText(/set Notifications to Allow/).waitFor();
  assert.equal(await blocked.getAttribute('aria-expanded'), 'true');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      'Help fits at ' + width);
  }
  await page.getByLabel('Close desktop alerts help').click();
  await page.getByRole('note').waitFor({ state: 'detached' });
  await context.close();
  console.log('Mute, missed alerts and blocked-alert help passed');

  // A browser that was never asked: the app asks only on a click, then sends desktop alerts too.
  const asked = await openWorkspace(browser, origin, errors, { notifications: 'default' });
  const desktopButtons = asked.page.getByRole('button', { name: /desktop alerts/i });
  await openMenu(asked.page);
  assert.deepEqual(await desktopButtons.allInnerTexts(), ['Enable desktop alerts']);
  assert.equal(await asked.page.evaluate(() => Notification.permission), 'default');
  await desktopButtons.click();
  await desktopButtons.waitFor({ state: 'detached' });
  await asked.page.getByRole('button', { name: 'Alerts on', exact: true }).waitFor();
  await addReminder(asked.page, 'Stand-up today at 9:30am', 'Stand-up');
  await asked.page.clock.fastForward('05:10');
  await asked.page.locator('.alert-toast-card').filter({ hasText: 'Stand-up' }).waitFor();
  const made = await asked.page.evaluate(() => window.madeNotifications);
  assert.equal(made.length, 1);
  assert.match(made[0], /Stand-up/);
  await asked.context.close();

  assert.deepEqual(errors, []);
  console.log('Asking for desktop alerts on a click, then card and desktop alert together passed');

  for (const screen of SCREENS) await leavesThePageFree(browser, origin, screen);
  console.log('Alert cards leave the page, the quiet line, a window and the keyboard free, on every size of screen passed');

  await onePressWithTheMouse(browser, origin);
  await onePressWithAFinger(browser, origin);
  console.log('A second press at the same place answers no other alert card and nothing below, with a mouse and a finger passed');
}

const TOUCH = { hasTouch: true, isMobile: true };
const SCREENS = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, one: 56, several: 0.28 },
  { name: 'laptop', viewport: { width: 1280, height: 720 }, one: 56, several: 0.32 },
  { name: 'tablet', viewport: { width: 820, height: 1180 }, ...TOUCH, one: 64, several: 0.28 },
  { name: 'phone', viewport: { width: 390, height: 844 }, ...TOUCH, one: 80, several: 0.28, low: 664 }
];

/**
 * The cards lie on top of every page, so what is under them must stay in reach. Seven reminders of
 * today without a time ring together at 9:00, and one more at 9:30.
 */
async function leavesThePageFree(browser, origin, { name, one, several, low, ...screen }) {
  const errors = [];
  const many = Array.from({ length: 7 }, (_, i) => open(`due-${i}`, `Due task ${i + 1}`));
  // The rest of a long page. Nothing of it is due today, and one has a step.
  const rest = Array.from({ length: 30 }, (_, i) => ({ ...open(`rest-${i}`, `Other task ${i + 1}`), schedule: null }));
  rest[12].subReminders = [{ id: 'step', title: 'Small step', completed: false }];
  // Late since yesterday and written a moment ago, so it rings nothing. The late bar opens a window for it.
  const late = { ...open('late', 'Late task'), createdAt: at(9, 20).getTime(), schedule: { date: '2026-05-10', time: null, repeat: 'none' } };
  const { context, page } = await openWorkspace(browser, origin, errors, {
    ...screen, reminders: [...many, open('stand-up', 'Stand-up', '09:30'), late, ...rest]
  });
  const stack = page.locator('.alert-toast-stack');
  const cards = page.locator('.alert-toast-card:not(.alert-toast-summary)');
  const heightOf = async locator => (await locator.boundingBox()).height;
  /** Whether a press in the middle of it reaches it, and not something that lies over it. */
  const isFree = locator => locator.evaluate(part => {
    const { x, y, width, height } = part.getBoundingClientRect();
    const top = document.elementFromPoint(x + width / 2, y + height / 2);
    return Boolean(top && part.contains(top));
  });
  const apart = async (a, b, what) => {
    const [first, second] = [await a.boundingBox(), await b.boundingBox()];
    assert(first.y + first.height <= second.y || second.y + second.height <= first.y ||
      first.x + first.width <= second.x || second.x + second.width <= first.x, `${name}: ${what}`);
  };
  const pageIsFree = async when => {
    for (const label of ['New primary reminder', 'More']) {
      assert(await isFree(page.getByLabel(label, { exact: true }).first()), `${name}: "${label}" is free ${when}`);
    }
    for (const tab of await page.locator('.ws-mobile-tab').all()) {
      assert(await isFree(tab), `${name}: the buttons at the bottom are free ${when}`);
    }
    // The last thing on the page can be scrolled out from under the cards.
    const last = page.locator('.ws-stage-body').locator('.drawer, .rows > .row').last();
    await page.locator('.ws-stage-body').evaluate(body => body.scrollTo({ top: body.scrollHeight }));
    await apart(last, stack, `the end of the page comes free ${when}`);
    await page.locator('.ws-stage-body').evaluate(body => body.scrollTo({ top: 0 }));
  };

  // Seven at once: small, four of them to read, and the page is still there.
  await page.getByText('7 reminders due · newest 4 shown').waitFor();
  assert.equal(await cards.count(), 4);
  assert(await heightOf(stack) <= several * screen.viewport.height, `${name}: several cards stay small`);
  await pageIsFree('below several cards');

  // Folded they are one line, and none of them is answered by that.
  const fold = page.getByRole('button', { name: '7 reminders due', exact: false });
  await fold.click();
  await cards.first().waitFor({ state: 'detached' });
  await page.waitForFunction(most => document.querySelector('.alert-toast-stack').offsetHeight <= most, one);
  await fold.click();
  await cards.nth(3).waitFor();

  // What somebody opens lies above what comes by itself: every line of it can be pressed, also right where
  // the cards are, and also one that has to be scrolled to first. When it closes, the cards are there again.
  // On a low phone all of it reaches down to them.
  if (low) await page.setViewportSize({ ...screen.viewport, height: low });
  const clearAll = page.getByRole('button', { name: 'Clear all' });
  const liesAbove = async (opened, what) => {
    const lines = await opened.getByRole('button').all();
    const [box, cardsAt] = [await opened.boundingBox(), await stack.boundingBox()];
    const end = Math.min(box.y + box.height, cardsAt.y + cardsAt.height);
    let onCards = 0;
    for (const line of lines) {
      const { y, height } = await line.boundingBox();
      if (y + height / 2 < cardsAt.y || y + height / 2 > end) continue;
      onCards += 1;
      assert(await isFree(line), `${name}: "${(await line.innerText()).trim()}" in ${what} lies above the cards`);
    }
    assert(onCards > 0 || !low, `${name}: ${what} reaches down to the cards, or this proves nothing`);
    for (const line of lines) {
      await line.scrollIntoViewIfNeeded();
      assert(await isFree(line), `${name}: "${(await line.innerText()).trim()}" in ${what} can be scrolled to`);
    }
  };
  const when = page.getByRole('button', { name: 'Schedule reminder date, time and repeat', exact: true });
  await when.click();
  await page.waitForFunction(() => document.querySelector('.pill > .unfold.is-on')?.getAnimations().length === 0);
  await liesAbove(page.locator('.pill > .unfold'), 'the calendar');
  await when.click();
  await clearAll.click({ trial: true });
  await openFilters(page);
  await page.getByRole('button', { name: /^Sort/ }).click();
  await liesAbove(page.locator('.menu'), 'the ways to sort');
  await page.keyboard.press('Escape');
  await page.goto(origin + '/#home');
  const find = (await openToday(page)).getByRole('searchbox', { name: /^Search notes and reminders/ });
  // While a page comes in, for a third of a second, it is a layer of its own. Nobody types that fast.
  // Still means that nothing on it grows, fades, folds or scrolls any more.
  const isStill = () => page.waitForFunction(() => {
    const body = document.querySelector('.leaf-place.is-top .leaf') ?? document.querySelector('.ws-stage-body');
    const was = window.lastScrollTop;
    window.lastScrollTop = body.scrollTop;
    return was === body.scrollTop && !document.querySelector('.ws-stage').getAnimations({ subtree: true })
      .some(({ effect }) => effect.getComputedTiming().endTime < 5000);
  }, null, { polling: 100 });
  await isStill();
  await find.fill('task');
  const found = page.getByRole('region', { name: 'Search results' });
  await found.getByRole('button', { name: 'Write it as a note', exact: true }).waitFor();
  // The page moves to make room for what was found.
  await isStill();
  await liesAbove(found, 'what was found');
  await find.press('Escape');
  await clearAll.click({ trial: true });
  await page.goto(origin + '/#reminder');
  await page.getByLabel('New primary reminder').waitFor();
  await page.getByText(/^\d+ more without a day$/).click();

  // What opens in place is a part of the page. Right above the cards it would come out under them, as if
  // nothing had happened, so there the page moves up by itself.
  const body = page.locator('.ws-stage-body');
  for (const title of screen.hasTouch ? ['Other task 12', 'Small step'] : []) {
    await isStill();
    const dots = page.getByRole('button', { name: 'More for: ' + title, exact: true });
    const aboveCards = () => dots.evaluate(button =>
      document.querySelector('.alert-toast-stack').getBoundingClientRect().top - button.getBoundingClientRect().bottom);
    await body.evaluate((part, by) => { part.scrollTop += by; }, 4 - await aboveCards());
    assert(Math.abs(await aboveCards() - 4) < 2, `${name}: "${title}" stands right above the cards, or this proves nothing`);
    await dots.tap();
    for (const word of await page.getByRole('group', { name: 'More for: ' + title, exact: true }).getByRole('button').all()) {
      for (let tries = 0; tries < 40 && !await isFree(word); tries++) await page.waitForTimeout(50);
      assert(await isFree(word), `${name}: "${await word.innerText()}" for "${title}" comes out from under the cards`);
    }
    assert(await body.evaluate(part => part.scrollWidth <= part.clientWidth), `${name}: what opens for "${title}" stays inside the page`);
    await isStill();
    await dots.tap();
  }
  await body.evaluate(part => part.scrollTo({ top: 0 }));
  if (low) await page.setViewportSize(screen.viewport);

  // Ticking a card says so in the quiet line, and its Undo is not covered by the other cards.
  const said = page.locator('.said');
  await page.getByRole('checkbox', { name: 'Mark as done: Due task 7', exact: true }).click();
  await said.getByText('Done: Due task 7').waitFor();
  // As long as the mouse is on the cards its place stays empty. Then the next one comes in.
  await page.getByText('6 reminders due · newest 3 shown').waitFor();
  await apart(said, stack, 'the quiet line stands clear of the cards');
  await page.mouse.move(5, 5);
  await page.getByText('6 reminders due · newest 4 shown').waitFor();
  await apart(said, stack, 'the quiet line stands clear of the cards');
  await said.getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).every(one => !one.completed), REMINDERS);

  // With a window open the cards cover none of its answers. What a card says then stands in the line
  // of the window, and that is not covered either.
  await page.getByRole('button', { name: /from earlier$/ }).click();
  await page.getByRole('button', { name: 'Do it now', exact: true }).click();
  const window = page.getByRole('dialog');
  await window.waitFor();
  for (const answer of await window.getByRole('button').all()) assert(await isFree(answer), `${name}: every answer of the window is free`);
  await cards.first().getByRole('button', { name: /^Later/ }).click();
  await cards.first().locator('.alert-snooze-chip', { hasText: '15m' }).click();
  await page.locator('.dialog-backdrop .said').getByText('It comes back in 15 minutes').waitFor();
  // The ticked one was seen, so its Undo gives it back to the list and does not ring again.
  await page.mouse.move(5, 5);
  await page.getByText('5 reminders due · newest 4 shown').waitFor();
  await apart(page.locator('.dialog-backdrop .said'), stack, 'the quiet line of a window stands clear of the cards');
  await window.getByRole('button', { name: 'Stop sprint', exact: true }).click();
  await window.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Clear all' }).click();
  await stack.waitFor({ state: 'detached' });

  // Somebody writes while the next one comes, and just goes on writing. Answering it with the mouse
  // does not take the keyboard either.
  const input = page.getByLabel('New primary reminder');
  await input.click();
  await page.keyboard.type('Buy oat');
  await page.clock.fastForward('05:10');
  await cards.filter({ hasText: 'Stand-up' }).waitFor();
  await page.keyboard.type(' milk');
  assert.equal(await input.inputValue(), 'Buy oat milk', `${name}: a card does not take the keyboard`);
  assert(await heightOf(stack) <= one, `${name}: one card is one line`);
  await pageIsFree('below one card');
  await cards.getByRole('button', { name: 'Got it: Stand-up', exact: true }).click();
  await stack.waitFor({ state: 'detached' });
  await page.keyboard.type(' today');
  assert.equal(await input.inputValue(), 'Buy oat milk today', `${name}: answering a card does not take the keyboard`);

  assert.deepEqual(errors, []);
  await context.close();
}

/**
 * Four cards on Home, and a hand that presses the same place more than once. The clock of the page stands
 * still and only goes on when it is told to, because a busy machine can be slower than any second press.
 */
async function openFour(browser, origin, screen) {
  const errors = [];
  const { context, page } = await openWorkspace(browser, origin, errors, {
    ...screen, reminders: [1, 2, 3, 4].map(n => open(`due-${n}`, `Due task ${n}`))
  });
  const card = n => page.locator('.alert-toast-card:not(.alert-toast-summary)').filter({ hasText: `Due task ${n}` });
  await page.goto(origin + '/#home');
  await page.locator('.home-count').waitFor();
  await card(4).waitFor();
  await page.clock.pauseAt(at(9, 40));
  /** Nothing in the box moves any more. */
  const rested = () => page.waitForFunction(() =>
    !document.querySelector('.alert-toast-stack')?.getAnimations({ subtree: true }).length);
  await rested();
  /** Lets the time go by in small steps until this is there. To save something takes as long as it takes. */
  const until = async part => {
    for (let i = 0; i < 60 && !(await part.isVisible()); i += 1) {
      await page.waitForTimeout(20);
      await page.clock.runFor(100);
    }
    await part.waitFor();
  };
  return {
    page, card, rested, until,
    due: words => until(page.locator('.alert-toast-summary').getByText(words, { exact: true })),
    clearAll: page.getByRole('button', { name: 'Clear all', exact: true }),
    /** Presses the middle of it once, and gives back a way to press the same place again. */
    async press(part) {
      const { x, y, width, height } = await part.boundingBox();
      const again = () => screen.hasTouch ? page.touchscreen.tap(x + width / 2, y + height / 2) : page.mouse.click(x + width / 2, y + height / 2);
      await again();
      return again;
    },
    /** What is really done, and that Home is still there. */
    async nothingElse(done, what) {
      // An answer that was not meant would need this time to be saved and to take its card away.
      await page.waitForTimeout(200);
      await page.clock.runFor(700);
      await rested();
      const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), REMINDERS);
      assert.deepEqual(saved.filter(one => one.completed).map(one => one.title), done.map(n => `Due task ${n}`), `${screen.name}: done after ${what}`);
      assert.equal(await page.evaluate(() => location.hash), '#home', `${screen.name}: still on Home after ${what}`);
    },
    async done() {
      assert.deepEqual(errors, []);
      await context.close();
    }
  };
}

async function onePressWithTheMouse(browser, origin) {
  const { page, card, rested, due, clearAll, press, nothingElse, done } =
    await openFour(browser, origin, { name: 'mouse', viewport: { width: 1280, height: 800 } });
  const where = () => Promise.all([clearAll, card(3), card(1)].map(async part => (await part.boundingBox()).y));
  const before = await where();

  // Whatever is answered, all others stay exactly where they are, so the same place is empty then.
  await card(4).hover();
  const gotIt = await press(card(4).getByRole('button', { name: /^Got it/ }));
  await due('3 reminders due');
  await gotIt();
  await rested();
  assert.deepEqual(await where(), before, 'nothing moves under the mouse after "Got it"');
  // Only that place rests. The next card can be answered at once.
  const tick = await press(card(2).getByRole('checkbox'));
  await due('2 reminders due');
  await tick();
  assert.deepEqual(await where(), before, 'nothing moves under the mouse after a tick');
  await page.clock.runFor(2500);
  await tick();
  await gotIt();
  await nothingElse([2], 'every place was pressed again, also much later');
  await due('2 reminders due');

  // It closes up when the mouse has left.
  await page.mouse.move(5, 5);
  await rested();
  const [top, third, first] = await where();
  assert(top > before[0] + 60 && third > before[1] + 30 && first === before[2], 'the box closes up when the mouse has left');
  await done();
}

/** At 320 wide the quiet line comes down to where the last card was, with its Undo right under the finger. */
async function onePressWithAFinger(browser, origin) {
  const { page, card, rested, until, due, press, nothingElse, done } =
    await openFour(browser, origin, { name: 'finger', viewport: { width: 320, height: 640 }, ...TOUCH });
  const fold = page.locator('.alert-toast-fold');
  const isFolded = async () => await fold.getAttribute('aria-expanded') === 'false';

  // Folding uncovers the page.
  await (await press(fold))();
  await rested();
  assert.equal(await isFolded(), true);
  await nothingElse([], 'folding');
  await page.clock.runFor(1100);
  await press(fold);
  await card(4).waitFor();
  await rested();
  await page.clock.runFor(1100);

  // An open card is high, so after it the box is a good deal smaller.
  await press(card(4).getByRole('button', { name: /^Later and more/ }));
  await rested();
  const gotIt = await press(card(4).getByRole('button', { name: /^Got it/ }));
  await due('3 reminders due');
  await gotIt();
  await rested();
  assert.equal(await isFolded(), false, 'the second tap does not fold the others away');

  const tick = await press(card(2).getByRole('checkbox'));
  await due('2 reminders due');
  await rested();
  await tick();
  await nothingElse([2], 'the circle was tapped twice');

  // The last card is gone, and an "Undo" or the page is there instead.
  await page.clock.runFor(1100);
  await press(card(3).getByRole('checkbox'));
  await until(page.locator('.said').getByText('Done: Due task 3'));
  await page.clock.runFor(1800);
  await card(3).waitFor({ state: 'detached' });
  const last = await press(card(1).getByRole('button', { name: /^Got it/ }));
  await card(1).waitFor({ state: 'detached' });
  await last();
  await nothingElse([2, 3], 'the last card was answered');
  await done();
}
