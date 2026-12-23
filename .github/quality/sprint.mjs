import assert from 'node:assert/strict';

// The quick sprint in Reminders. "Do these now" on a batch and "Do it now" on the late bar walk
// through the tasks one at a time with the 2-minute timer. A late task that has a time of day
// gets a question instead of the timer. The workspace is a guest with made-up reminders and its
// own clock. The walk is made twice, on a desktop screen and on a phone, where the navigation
// bar at the bottom must not cover any button of the sprint.

/** A moment on Wednesday December 23, 2026. The device is set to UTC. */
const at = (hour, minute) => new Date(Date.UTC(2026, 11, 23, hour, minute));
const REMINDERS = 'karthik_playground_reminders_v1';

/** An open reminder, written just before the page opens so it rings no catch-up alert. */
const open = (id, title, schedule = null) => ({
  id, title, tag: 'General', completed: false, createdAt: at(10, 10).getTime(), subReminders: [], schedule
});

const saved = () => [
  // Three calls: the app offers them as one batch.
  open('sprint-dentist', 'Call the dentist'),
  open('sprint-mom', 'Call mom back'),
  open('sprint-plumber', 'Call the plumber'),
  // Late, with a time of day: 8:00 this morning. The clock says 10:15.
  open('sprint-meeting', 'Team meeting', { date: '2026-12-23', time: '08:00', repeat: 'none' }),
  // Late, with no time of day: it was for yesterday.
  open('sprint-plants', 'Water the plants', { date: '2026-12-22', time: null, repeat: 'none' })
];

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('sprint-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('sprint-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

const SCREENS = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 375, height: 812 } }
];

export async function checkSprint(browser, origin) {
  for (const screen of SCREENS) await walk(browser, origin, screen);
  console.log('Quick sprint: a batch and the late tasks, one at a time, with a question for a missed meeting, on a desktop and a phone passed');
}

async function walk(browser, origin, screen) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', viewport: screen.viewport });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, saved()]);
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
  await page.clock.install({ time: at(10, 15) });
  await page.goto(origin + '/#reminder');
  await page.locator('.ws-shell').waitFor();
  await page.getByLabel('New primary reminder').waitFor();
  // The phone has the navigation bar at the bottom. The desktop does not.
  assert.equal(await page.locator('.ws-mobile-dock').count(), screen.name === 'phone' ? 1 : 0, `${screen.name}: the bottom bar`);

  /** The sprint's window while it shows task `position` of `total`. */
  const step = (position, total, title) =>
    page.getByRole('dialog', { name: `Quick sprint, task ${position} of ${total}: ${title}`, exact: true });
  const finished = page.getByRole('dialog', { name: 'Quick sprint finished', exact: true });
  /**
   * Presses a button of the window that is up. The sprint ignores a press that comes right
   * after a window appears (it reads it as a double tap), so this waits a moment first, as a
   * person would.
   */
  const answer = async (dialog, name) => {
    await dialog.waitFor();
    await page.waitForTimeout(450);
    await dialog.getByRole('button', { name, exact: true }).click();
  };
  /** The name of the window the keyboard is in. */
  const keyboardIsIn = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);
  /** What is really saved for one reminder. */
  const stored = id => page.evaluate(([key, wanted]) =>
    JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wanted), [REMINDERS, id]);

  // 1. A batch: choose it, then "Do these now".
  const batches = page.getByRole('region', { name: 'Batch mode suggestions' });
  assert.equal(await batches.getByRole('button', { name: 'Do these now' }).count(), 0, 'No sprint button before a batch is chosen');
  await batches.getByRole('button', { name: '3 Quick Calls', exact: true }).click();
  await batches.getByRole('button', { name: 'Do these now', exact: true }).click();

  // The lowest button can be pressed, and stopping changes nothing.
  await step(1, 3, 'Call the dentist').locator('.ignition-clock').waitFor();
  await answer(step(1, 3, 'Call the dentist'), 'Stop sprint');
  await step(1, 3, 'Call the dentist').waitFor({ state: 'detached' });
  assert.equal((await stored('sprint-dentist')).completed, false, `${screen.name}: stopping the sprint ticked nothing`);

  // The window is drawn outside the page, so it must not stay behind when the page is left.
  await batches.getByRole('button', { name: 'Do these now', exact: true }).click();
  await step(1, 3, 'Call the dentist').waitFor();
  await page.evaluate(() => { window.location.hash = '#about'; });
  await step(1, 3, 'Call the dentist').waitFor({ state: 'detached' });
  await page.getByLabel('New primary reminder').waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('dialog').count(), 0, `${screen.name}: no window of the sprint is left on another page`);
  await page.evaluate(() => { window.location.hash = '#reminder'; });
  await page.getByLabel('New primary reminder').waitFor();
  await batches.getByRole('button', { name: '3 Quick Calls', exact: true }).click();

  // Started from the keyboard this time: the keyboard goes into the sprint's window with it.
  await batches.getByRole('button', { name: 'Do these now', exact: true }).focus();
  await page.keyboard.press('Enter');
  await step(1, 3, 'Call the dentist').locator('.ignition-clock').waitFor();
  assert.equal(await keyboardIsIn(), 'Quick sprint, task 1 of 3: Call the dentist', `${screen.name}: the keyboard is in the first task`);
  await answer(step(1, 3, 'Call the dentist'), 'Done');
  await step(2, 3, 'Call mom back').waitFor();
  assert.equal(await keyboardIsIn(), 'Quick sprint, task 2 of 3: Call mom back', `${screen.name}: the keyboard moved on to the second task`);
  await answer(step(2, 3, 'Call mom back'), 'Skip');
  await answer(step(3, 3, 'Call the plumber'), 'Done');
  await finished.getByText('2 done · 1 skipped', { exact: true }).waitFor();
  await answer(finished, 'Close');
  await finished.waitFor({ state: 'detached' });

  assert.equal((await stored('sprint-dentist')).completed, true, 'Done ticked the first call');
  assert.equal((await stored('sprint-mom')).completed, false, 'Skip left the second call open');
  assert.equal((await stored('sprint-plumber')).completed, true, 'Done ticked the third call');

  // 2. The late bar: "Do it now" starts with the late tasks.
  const lateBar = page.getByRole('region', { name: 'Overdue reminders triage' });
  await lateBar.getByText('2 overdue reminders').waitFor();
  await lateBar.getByRole('button', { name: 'Do it now', exact: true }).click();

  // A missed meeting gets a question, not the 2-minute timer.
  const meeting = step(1, 2, 'Team meeting');
  await meeting.getByText('Its time has passed. Is it done, or should it move?', { exact: true }).waitFor();
  assert.equal(await meeting.locator('.ignition-clock').count(), 0, 'A late task with a time gets no timer');
  await answer(meeting, 'Move it');
  await meeting.getByRole('button', { name: 'Tomorrow', exact: true }).click();

  // A late task with no time of day gets the timer.
  const plants = step(2, 2, 'Water the plants');
  await plants.locator('.ignition-clock').waitFor();
  await answer(plants, 'Done');
  await finished.getByText('1 done · 1 moved', { exact: true }).waitFor();
  await answer(finished, 'Close');
  await finished.waitFor({ state: 'detached' });

  const movedMeeting = await stored('sprint-meeting');
  assert.equal(movedMeeting.completed, false, 'Moving the meeting did not tick it');
  assert.equal(movedMeeting.schedule.date, '2026-12-24', 'The meeting moved to tomorrow');
  assert.equal(movedMeeting.schedule.time, '08:00', 'The meeting kept its time');
  assert.equal(movedMeeting.postponeCount, 1, 'The move was counted as one postponement');
  assert.equal((await stored('sprint-plants')).completed, true, 'Done ticked the late task');
  await lateBar.waitFor({ state: 'detached' });

  assert.deepEqual(errors, [], `${screen.name}: the sprint raised no errors`);
  assert.deepEqual(left, [], `${screen.name}: the sprint sent nothing off the device`);
  await context.close();
}
