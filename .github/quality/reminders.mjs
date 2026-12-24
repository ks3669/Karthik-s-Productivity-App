import assert from 'node:assert/strict';

// What is easily lost on a calm page. In a long list a new reminder, a finished one and the Recycle Bin
// can still be reached, and a chosen group can be done from the calendar too. On a phone nothing in the
// line to add moves away from the finger, and "Urgent" stays on until somebody turns it off. The
// workspace is a guest with made-up reminders and its own clock.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
const REMINDERS = 'karthik_playground_reminders_v1';

/** Written just before the page opens, so it rings no catch-up alert. */
const open = (title, date = null, more = {}) => ({
  id: `page-${title}`, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [],
  schedule: date && { date, time: null, repeat: 'none' }, ...more
});
const SAVED = [
  open('Pay the electricity bill', '2026-12-23', { tag: 'Urgent' }),
  open('Pay the phone bill', '2026-12-24'),
  open('Pay the water bill'),
  open('Send the signed papers for the new apartment'),
  ...Array.from({ length: 40 }, (_, i) => open(`Read chapter ${i + 1}`, '2026-12-23')),
  open('Morning walk', '2026-12-23', { completed: true, completedAt: NOW.getTime() - 600_000 })
];

/** Runs in the page before the app starts. */
function saveAsGuest([key, reminders]) {
  try {
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
  } catch {
    // A blank page has no storage to save to.
  }
}

export async function checkReminders(browser, origin) {
  // Each walk has a workspace of its own, so both can go at the same time.
  await Promise.all([longList, lineToAdd].map(walk => walk(browser, origin)));
  console.log('Reminders: what is new, done, deleted or done together can be reached, and the line to add stays calm passed');
}

async function openGuest(browser, origin, screen) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', reducedMotion: 'reduce', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, SAVED]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    errors.push(`Left the page: ${url.href}`);
    return route.abort();
  });
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(origin + '/#reminder');
  const field = page.getByLabel('New primary reminder');
  await field.waitFor();
  return {
    page, field,
    press: (name, options) => page.getByRole('button', { name, exact: true, ...options }).click(),
    row: title => page.locator('.reminder-card:not(.ghost)').filter({ has: page.locator('.row-title').getByText(title, { exact: true }) }),
    async done() {
      assert.deepEqual(errors, [], 'No page error, and no request left the test server');
      await context.close();
    }
  };
}

async function longList(browser, origin) {
  const { page, field, press, row, done } = await openGuest(browser, origin, { viewport: { width: 1280, height: 720 } });
  const isInSight = title => row(title).evaluate(one => {
    const { top, bottom } = one.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight;
  });
  /** The page glides there, so this waits until the row has come into sight. */
  const comesIntoSight = async title => {
    for (let i = 0; i < 60 && !(await isInSight(title)); i += 1) await page.waitForTimeout(50);
    return isInSight(title);
  };
  const offered = page.locator('.said').getByRole('button', { name: 'Show it' });

  await field.fill('Call grandpa');
  await field.press('Enter');
  await offered.waitFor();
  assert.equal(await isInSight('Call grandpa'), false, 'Any day is far below a long today');
  await offered.click();
  await page.locator('.just-found').filter({ hasText: 'Call grandpa' }).waitFor();
  assert.equal(await comesIntoSight('Call grandpa'), true, '“Show it” leads to the new one');

  await field.fill('Read chapter 41 today');
  await field.press('Enter');
  await page.locator('.said-words').getByText('Added for today', { exact: true }).waitFor();
  await field.fill('pay the phone bill');
  await field.press('Enter');
  await page.locator('.said-words').getByText('Kept existing “Pay the phone bill” (Tomorrow).', { exact: true }).waitFor();
  await offered.waitFor();

  // One that is done is found too, and is not offered to be added again.
  const search = page.getByLabel('Search reminders');
  await search.fill('morning walk');
  await row('Morning walk').waitFor();
  assert.equal(await page.locator('.rem-empty').count(), 0, 'Nobody says that there is no morning walk');
  await page.getByRole('tab', { name: 'Urgent' }).click();
  await search.fill('grandpa');
  await press('Look everywhere');
  await row('Call grandpa').waitFor();
  await search.fill('');

  await page.locator('.rem-together').getByRole('button', { name: /Bank & Bills/ }).click();
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.locator('.rem-calendar').getByRole('button', { name: 'Do these now' }).click();
  await page.getByRole('dialog').getByText('Pay the electricity bill', { exact: true }).waitFor();
  // The sprint takes no answer in its first moment, so that a double tap does not answer twice.
  await page.waitForTimeout(450);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  await press('More');
  await page.locator('.menu').getByRole('button', { name: /^Recycle Bin/ }).click();
  await page.getByRole('heading', { name: 'Recycle Bin' }).waitFor();
  await done();
}

async function lineToAdd(browser, origin) {
  const { page, field, press, done } = await openGuest(browser, origin, { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const line = page.locator('.reminder-composer');
  const places = () => line.evaluate(box => {
    const { left, top } = box.getBoundingClientRect();
    return ['Dictate reminder by voice', 'Schedule reminder date, time and repeat'].map(name => {
      const at = box.querySelector(`[aria-label="${name}"]`).getBoundingClientRect();
      return [Math.round(at.left - left), Math.round(at.top - top)];
    });
  });
  const before = await places();

  await field.fill('Send the parcel tomorrow 3pm');
  await line.getByText('Tomorrow, 3:00 PM', { exact: true }).waitFor();
  assert.deepEqual(await places(), before, 'The microphone and the calendar stay where they are');
  assert.deepEqual(await line.evaluate(box => {
    const { left, right, bottom } = box.getBoundingClientRect();
    return [...box.querySelectorAll('button, .understood')].filter(part => part.offsetParent && !part.closest('.unfold'))
      .filter(part => { const at = part.getBoundingClientRect(); return at.left < left || at.right > right || at.bottom > bottom || part.scrollWidth > part.clientWidth + 1; })
      .map(part => part.textContent || part.ariaLabel);
  }), [], 'Everything in the line has its room');

  await press('Priority: General');
  await page.locator('.menu').getByRole('button', { name: 'Urgent' }).click();
  await press('Add');
  await line.getByRole('button', { name: /^Urgent stays on/ }).waitFor();
  await field.fill('Buy stamps');
  await press('Add');
  await line.getByRole('button', { name: /^Urgent stays on/ }).click();
  await field.fill('Take a photo');
  await press('Add');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))[0].title === 'Take a photo', REMINDERS);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).slice(0, 3).map(one => `${one.title}: ${one.tag}`), REMINDERS);
  assert.deepEqual(saved, ['Take a photo: General', 'Buy stamps: Urgent', 'Send the parcel: Urgent']);

  // This changes one that was saved before. A phone cuts long words, but never the day and time it has now.
  await field.fill('Send the signed papers for the new apartment tomorrow 5pm');
  await press('Add');
  await page.locator('.said-words').getByText(/^Updated/).waitFor();
  assert.equal(await page.locator('.said-words').evaluate(line => {
    const words = line.firstChild;
    const time = document.createRange();
    time.setStart(words, words.data.indexOf('5:00'));
    time.setEnd(words, words.data.indexOf('5:00') + 7);
    return time.getBoundingClientRect().bottom <= line.getBoundingClientRect().bottom;
  }), true, 'The new day and time can be read');
  await done();
}
