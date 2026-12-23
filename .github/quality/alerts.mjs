import assert from 'node:assert/strict';

// Reminder alerts must reach people inside the app whatever their browser says about
// notifications. Each workspace here is a guest with made-up reminders and its own clock.
//
// Jumping that clock leaves it ahead of the browser's own animation clock, so animations that
// start after a jump never end here. Everything that needs one to end (moving between pages,
// one card making room for another) is checked before the first jump. After a jump a page is
// always loaded afresh, and a card is only looked for, never counted.
const at = (hour, minute) => new Date(Date.UTC(2026, 4, 11, hour, minute));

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

async function openWorkspace(browser, origin, errors, notifications) {
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  if (notifications) await context.addInitScript(actOutNotifications, notifications);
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

  // More alerts than fit are counted instead of dropped. A card lies over the button once it
  // shows, so the button is pressed from the keyboard.
  await openMenu(page);
  for (let shown = 1; shown <= 6; shown++) {
    await testAlert.press('Enter');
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

  // A snoozed alert stays away for its 15 minutes, then comes back.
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
  const asked = await openWorkspace(browser, origin, errors, 'default');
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
}
