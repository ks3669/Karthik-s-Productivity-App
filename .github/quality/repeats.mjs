import assert from 'node:assert/strict';
import { openToday } from './leaves.mjs';

// "Every Monday" stays every Monday, whether it is said on the Reminders page or typed into Cmd+K or on Home.
// It once became a single Monday, and the words for the rest were gone from the title as well.
// What a line says before it is saved has to be what is saved then.
// The workspace is a guest with nothing in it and its own clock.

const REMINDERS = 'karthik_playground_reminders_v1';

/** Runs in the page before the app starts. The browser of these tests cannot listen, so this hears what a test gives to `hear`. */
function startEmpty() {
  try {
    if (!localStorage.getItem('karthik_playground_seed10_v1')) {
      localStorage.setItem('karthik_playground_reminders_v1', '[]');
      localStorage.setItem('karthik_playground_notes_v1', '[]');
      localStorage.setItem('karthik_playground_seed10_v1', 'done');
    }
  } catch {
    // A blank page has no storage to save to.
  }
  window.SpeechRecognition = class {
    get processLocally() { return true; }
    set processLocally(_on) { /* It never leaves the device. */ }
    start() {
      window.hear = transcript =>
        this.onresult({ resultIndex: 0, results: [{ isFinal: true, length: 1, 0: { transcript } }] });
      this.onstart();
    }
    stop() { window.hear = null; }
    abort() { window.hear = null; }
  };
}

export async function checkRepeats(browser, origin) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(startEmpty);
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
  // Wednesday December 23, 2026. The device is set to UTC.
  await page.clock.install({ time: new Date(Date.UTC(2026, 11, 23, 10, 15)) });
  await page.goto(origin + '/#reminder');
  const line = page.getByLabel('New primary reminder');
  const understood = page.locator('.understood');

  /** Waits until this one is really saved, and gives back when it comes. */
  const savedAs = async title => {
    const handle = await page.waitForFunction(([key, name]) =>
      JSON.parse(localStorage.getItem(key) || '[]').find(item => item?.title === name), [REMINDERS, title]);
    const { date, time, repeat, weeklyDays = [] } = (await handle.jsonValue()).schedule;
    return { date, time, repeat, weeklyDays };
  };
  const card = title => page.locator('[data-reminder-id]').filter({ hasText: title });

  // Said into the empty line. The words stand there first, and Enter saves them.
  const say = async words => {
    await page.getByRole('button', { name: 'Dictate reminder by voice' }).click();
    await page.waitForFunction(() => window.hear);
    await page.evaluate(said => window.hear(said), words);
  };
  const isWritten = title => page.waitForFunction(words =>
    document.querySelector('[aria-label="New primary reminder"]').value === words, title);
  await say('remind me to water the plants every Monday');
  await isWritten('Water the plants');
  await understood.getByText('Monday, weekly', { exact: true }).waitFor();
  await line.press('Enter');
  assert.deepEqual(await savedAs('Water the plants'), { date: '2026-12-28', time: null, repeat: 'weekly', weeklyDays: [1] });
  await card('Water the plants').getByText('Monday, weekly', { exact: true }).waitFor();

  // One that does not come again is still a single day.
  await say('pay the plumber on Monday');
  await isWritten('Pay the plumber');
  await understood.getByText('Monday', { exact: true }).waitFor();
  await line.press('Enter');
  assert.deepEqual(await savedAs('Pay the plumber'), { date: '2026-12-28', time: null, repeat: 'none', weeklyDays: [] });

  // Typed into Cmd+K, which says first when it will come.
  const palette = page.getByRole('dialog', { name: 'Quick command palette' });
  const offer = async words => {
    await page.keyboard.press('ControlOrMeta+k');
    await palette.getByRole('textbox').fill(words);
    return palette.getByRole('button', { name: /^Remind me: / });
  };
  const vitamins = await offer('Take vitamins every day at 8pm');
  await vitamins.getByText('Today, 8:00 PM, daily', { exact: true }).waitFor();
  await vitamins.click();
  assert.deepEqual(await savedAs('Take vitamins'), { date: '2026-12-23', time: '20:00', repeat: 'daily', weeklyDays: [] });
  // Cmd+K opens Reminders after saving. Wait for that, or the app takes the test back there from Home.
  await palette.waitFor({ state: 'hidden' });

  // Typed above the list of today. It is something to add, so Enter adds it.
  await page.goto(origin + '/#home');
  await openToday(page);
  const search = page.getByRole('searchbox').or(page.getByLabel('Search notes and reminders, or add a reminder')).first();
  await search.fill('Call the family every Sunday at 10am');
  await page.getByRole('button', { name: /^Remind me: Call the family/ }).getByText('Sunday, 10:00 AM, weekly', { exact: true }).waitFor();
  await search.press('Enter');
  assert.deepEqual(await savedAs('Call the family'), { date: '2026-12-27', time: '10:00', repeat: 'weekly', weeklyDays: [0] });

  // All of them are still there with it after the page is loaded again.
  await page.goto(origin + '/#reminder');
  await page.reload();
  await card('Take vitamins').getByText('8:00 PM, daily', { exact: true }).waitFor();
  await card('Water the plants').getByText('Monday, weekly', { exact: true }).waitFor();
  await card('Call the family').getByText('Sunday, 10:00 AM, weekly', { exact: true }).waitFor();

  assert.deepEqual(left, [], 'Nothing is sent anywhere');
  assert.deepEqual(errors, []);
  await context.close();
  console.log('What comes again is saved that way, said and typed');
}
