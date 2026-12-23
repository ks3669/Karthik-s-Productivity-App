import assert from 'node:assert/strict';

// The quick sprint in Reminders. "Do these now" on a batch and "Do it now" on the late bar walk
// through the tasks one at a time with the 2-minute timer. A late task that has a time of day
// gets a question instead of the timer. The workspace is a guest with made-up reminders and its
// own clock.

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

export async function checkSprint(browser, origin) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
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

  /** The sprint's window while it shows task `position` of `total`. */
  const step = (position, total, title) =>
    page.getByRole('dialog', { name: `Quick sprint, task ${position} of ${total}: ${title}`, exact: true });
  const finished = page.getByRole('dialog', { name: 'Quick sprint finished', exact: true });
  /**
   * Answers the task that is up. The sprint ignores a press that comes right after a task
   * appears (it reads it as a double tap), so this waits a moment first, as a person would.
   */
  const answer = async (dialog, name) => {
    await dialog.waitFor();
    await page.waitForTimeout(450);
    await dialog.getByRole('button', { name, exact: true }).click();
  };
  /** What is really saved for one reminder. */
  const stored = id => page.evaluate(([key, wanted]) =>
    JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wanted), [REMINDERS, id]);

  // 1. A batch: choose it, then "Do these now".
  const batches = page.getByRole('region', { name: 'Batch mode suggestions' });
  assert.equal(await batches.getByRole('button', { name: 'Do these now' }).count(), 0, 'No sprint button before a batch is chosen');
  await batches.getByRole('button', { name: '3 Quick Calls', exact: true }).click();
  await batches.getByRole('button', { name: 'Do these now', exact: true }).click();

  await step(1, 3, 'Call the dentist').locator('.ignition-clock').waitFor();
  await answer(step(1, 3, 'Call the dentist'), 'Done');
  await answer(step(2, 3, 'Call mom back'), 'Skip');
  await answer(step(3, 3, 'Call the plumber'), 'Done');
  await finished.getByText('2 done · 1 skipped', { exact: true }).waitFor();
  await finished.getByRole('button', { name: 'Close', exact: true }).click();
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
  await finished.getByRole('button', { name: 'Close', exact: true }).click();
  await finished.waitFor({ state: 'detached' });

  const movedMeeting = await stored('sprint-meeting');
  assert.equal(movedMeeting.completed, false, 'Moving the meeting did not tick it');
  assert.equal(movedMeeting.schedule.date, '2026-12-24', 'The meeting moved to tomorrow');
  assert.equal(movedMeeting.schedule.time, '08:00', 'The meeting kept its time');
  assert.equal(movedMeeting.postponeCount, 1, 'The move was counted as one postponement');
  assert.equal((await stored('sprint-plants')).completed, true, 'Done ticked the late task');
  await lateBar.waitFor({ state: 'detached' });

  assert.deepEqual(errors, [], 'The sprint raised no errors');
  assert.deepEqual(left, [], 'The sprint sent nothing off the device');
  await context.close();
  console.log('Quick sprint: a batch and the late tasks, one at a time, with a question for a missed meeting passed');
}
