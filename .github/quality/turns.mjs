import assert from 'node:assert/strict';
import { openFilters } from './reminders.mjs';

// Of what repeats only one turn is open, and only that one can be late or be moved. The page once went by
// the day on which a rhythm began: then tonight's pill was "from earlier", and moving the late ones together
// took it to another day for good and without its time. Here somebody comes back after two days, moves what
// was left and takes it back. Then the same words are typed again for one that repeats, which must not take
// its place without a question. And "every week" that was once saved without any day alerts on the weekday it
// was made. The workspace is a guest with made-up reminders and its own clock.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
const REMINDERS = 'karthik_playground_reminders_v1';
const BIN = 'karthik_playground_reminders_trash_v1';

const open = (id, title, schedule, more = {}) => ({
  // Written just before the page opens, so it rings no catch-up alert.
  id, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [], schedule, ...more
});
const SAVED = [
  open('pills', 'Take the pills', { date: '2026-12-01', time: '20:00', repeat: 'daily' }),
  open('stretch', 'Stretch', { date: '2026-12-01', time: '08:00', repeat: 'daily' }),
  open('plants', 'Water the plants', { date: '2026-12-07', time: '08:00', repeat: 'weekly', weeklyDays: [1] }, {
    subReminders: [{ id: 'step', title: 'Fill the can', completed: true }, { id: 'step-2', title: 'The balcony too', completed: false }]
  }),
  open('grandma', 'Call grandma', { date: '2024-12-22', time: null, repeat: 'yearly' }),
  open('invoice', 'Send the invoice', { date: '2026-12-22', time: '17:00', repeat: 'none' }),
  // Made last week, also on a Wednesday. The app no longer saves "every week" without a day.
  open('bins', 'Put the bins out', { date: null, time: '09:44', repeat: 'weekly' }, { createdAt: Date.UTC(2026, 11, 16, 9, 0) })
];

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('turns-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('turns-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

/** Runs in the page. What the database of this browser has for one key: the app reads that when it opens again. */
const readDatabase = key => new Promise((resolve, reject) => {
  const opening = indexedDB.open('karthik-playground-db');
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const get = opening.result.transaction('kv').objectStore('kv').get(key);
    get.onerror = () => reject(get.error);
    get.onsuccess = () => {
      opening.result.close();
      resolve(get.result ?? []);
    };
  };
});

const SCREENS = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
];

export async function checkTurns(browser, origin) {
  await Promise.all(SCREENS.map(screen => walk(browser, origin, screen)));
  console.log('What repeats: only a missed turn is from earlier, moving it changes no other one, and nothing takes its place without a question');
}

async function walk(browser, origin, { name, ...screen }) {
  const isPhone = name === 'phone';
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', reducedMotion: 'reduce', ...screen });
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
  const field = page.getByLabel('New primary reminder');
  await field.waitFor();

  const press = button => button.click();
  const button = words => page.getByRole('button', { name: words, exact: true });
  const says = words => page.locator('.said-words').getByText(words, { exact: true }).waitFor();
  const fromEarlier = page.getByRole('region', { name: 'Overdue reminders triage' });
  /** What the list says about when, one after the other from the top. */
  const list = () => page.locator('.reminder-card:not(.ghost)').evaluateAll(rows =>
    rows.map(row => [row.querySelector('.row-title').textContent, row.querySelector('.row-when')?.textContent]));
  /** What is really saved: when, how often, and which steps are ticked. */
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).map(({ title, schedule, subReminders }) =>
    [title, schedule, subReminders.map(step => step.completed)]), REMINDERS);
  /** The hidden marks in the bin. They say that a reminder is gone for good, so that no older copy brings it back. */
  const marks = async () => (await page.evaluate(readDatabase, BIN)).filter(one => one.purged).map(one => one.title).sort();
  /** Asks again until it is so, and says what is there instead when it never gets so. */
  const becomes = async (read, wanted, what) => {
    for (let i = 0; i < 60 && JSON.stringify(await read()) !== JSON.stringify(wanted); i += 1) await page.waitForTimeout(50);
    assert.deepEqual(await read(), wanted, `${name}: ${what}`);
  };
  const isSaved = (wanted, what) => becomes(saved, wanted, what);
  const asItWas = await saved();
  assert.equal(asItWas.length, SAVED.length);

  // What can be done together is offered beside the filters.
  await openFilters(page);

  // 1. Three were really missed. The pill of tonight was not, and the stretching of this morning is no thing of
  // an earlier day: its row says that its time is over.
  await fromEarlier.getByRole('button', { name: '3 from earlier', exact: true }).waitFor();
  const before = await list();
  assert.deepEqual(before, [
    ['Water the plants', 'since Dec 21, 8:00 AM, weekly'],
    ['Send the invoice', 'since yesterday, 5:00 PM'],
    ['Call grandma', 'since yesterday, yearly'],
    ['Stretch', 'since 8:00 AM, daily'],
    ['Put the bins out', '9:44 AM, weekly'],
    ['Take the pills', '8:00 PM, daily']
  ], `${name}: what the list says`);

  // 2. All of them go to today: on the desktop from the chip, on the phone behind the first one that was moved.
  if (isPhone) {
    await press(button('since yesterday, 5:00 PM'));
    await press(page.locator('.unfold.is-on .when-words').getByRole('button', { name: /^Today/ }));
    await says('Moved to today');
    await press(button('Move the other 2 late ones too'));
  } else {
    await press(fromEarlier.getByRole('button', { name: '3 from earlier', exact: true }));
    await press(fromEarlier.getByRole('button', { name: 'Today', exact: true }));
  }
  await says('All 3 moved to today, just this once');
  // The line stays as long as the keyboard is on it, however slow the machine is.
  await button('Undo').focus();
  await fromEarlier.waitFor({ state: 'detached' });
  const once = time => ({ date: '2026-12-23', time, repeat: 'none' });
  const [pills, stretch, [plants, everyMonday], [grandma, everyYear], [invoice], bins] = asItWas;
  await isSaved([
    pills,
    stretch,
    // The missed turn stands for today, with its steps as they were. The rhythm waits for its next turn with fresh ones.
    [plants, once(null), [true, false]],
    [plants, { ...everyMonday, date: '2026-12-28' }, [false, false]],
    [grandma, once(null), []],
    [grandma, { ...everyYear, date: '2027-12-22' }, []],
    [invoice, once('17:00'), []],
    bins
  ], 'only the missed turns have moved');
  assert.deepEqual((await list()).filter(([title]) => title === plants), [[plants, 'any time']]);
  // The next turns wait in one line, which names them.
  assert.match(await page.locator('.rem-fold').filter({ hasText: 'You can forget these for now' }).locator('.rem-fold-words').innerText(),
    /^Water the plants, Monday\s·\sCall grandma, /);
  assert(await page.getByRole('region', { name: 'Batch mode suggestions' }).or(page.getByRole('tab', { name: 'Urgent', exact: true })).count() > 0, `${name}: what can be done together would be seen here`);
  // Grandma of today and grandma of next year are one call, and not "2 Quick Calls" to do together.
  assert.equal(await page.getByText('Quick Calls').count(), 0, `${name}: a moved turn is not counted twice`);

  // 3. One Undo brings back all of it, and nothing stands there twice, also not after the page is loaded again.
  if (isPhone) await press(button('Undo'));
  else await page.keyboard.press('ControlOrMeta+z');
  await fromEarlier.getByRole('button', { name: '3 from earlier', exact: true }).waitFor();
  await isSaved(asItWas, 'everything is as it was');
  // The database gets it a moment later than the quick storage, and no hand loads a page again within that moment.
  await becomes(marks, [grandma, plants], 'the two that only the move had made are gone for good');
  await page.reload();
  await fromEarlier.getByRole('button', { name: '3 from earlier', exact: true }).waitFor();
  assert.deepEqual(await list(), before, `${name}: the list says the same as in the beginning`);

  // 4. The same words again. On the same day nothing is different, and the turn that was missed stays missed.
  await field.fill('Water the plants every Monday');
  await field.press('Enter');
  await page.locator('.said-words').getByText(/^Kept existing “Water the plants”/).waitFor();
  // On another day it asks first, and until there is an answer nothing changes.
  await field.fill('Water the plants every Friday at 8am');
  await field.press('Enter');
  const question = page.getByRole('group', { name: /^“Water the plants” is in your list already, on another day\./ });
  const keep = question.getByRole('button', { name: /^Keep the one you have/ });
  await keep.waitFor();
  await isSaved(asItWas, 'the question has changed nothing');
  await press(keep);
  await question.waitFor({ state: 'detached' });
  await isSaved(asItWas, 'the one that was there is kept as it was');

  // 5. The bins of every Wednesday, saved without a day. A jump of the clock comes last, because animations that
  // begin after it never end here.
  const card = page.locator('.alert-toast-card').filter({ hasText: 'Put the bins out' });
  assert.equal(await card.count(), 0, `${name}: no alert before its time`);
  await page.clock.fastForward('05:00');
  await card.waitFor();
  await isSaved(asItWas, 'it is only read as if it had a day');

  const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(wider <= 0, `${name}: the page can be pushed sideways by ${wider} px`);
  assert.deepEqual(errors, [], `${name}: no errors`);
  assert.deepEqual(left, [], `${name}: nothing left the device`);
  await context.close();
}
