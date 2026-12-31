import assert from 'node:assert/strict';
import { openFilters } from './reminders.mjs';
import { doubleTap, standsStill } from './account.mjs';
import { inTheWay } from './suggestions.mjs';

// The quick sprint in Reminders. "Do these now" on a batch and "Do it now" for the late ones walk
// through the tasks one at a time with the 2-minute timer. A late task that has a time of day
// gets a question instead of the timer. The workspace is a guest with made-up reminders and its
// own clock. Each walk is made twice, on a desktop screen and on a phone. The sprint's windows
// have to sit between two things: above the navigation bar at the bottom of a phone, which must
// not cover their buttons, and below the alert cards, which must stay in reach while a sprint
// is up.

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

/**
 * For the alerts: two calls to sprint through, a missed meeting, and three reminders that come
 * due one after the other, each while another window of the sprint is up.
 */
const savedWithAlerts = () => [
  open('sprint-dentist', 'Call the dentist'),
  open('sprint-mom', 'Call mom back'),
  open('sprint-meeting', 'Team meeting', { date: '2026-12-23', time: '08:00', repeat: 'none' }),
  open('sprint-standup', 'Stand-up', { date: '2026-12-23', time: '10:17', repeat: 'none' }),
  open('sprint-break', 'Take a break', { date: '2026-12-23', time: '10:20', repeat: 'none' }),
  open('sprint-stretch', 'Stretch', { date: '2026-12-23', time: '10:23', repeat: 'none' })
];

const QUESTION = 'Its time has passed. Is it done, or should it move?';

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
  for (const width of [1240, 390, 320]) await nothingJumps(browser, origin, width);
  console.log('Quick sprint and two minutes: nothing covers anything, and no answer moves the window, down to 320 wide passed');
  for (const screen of SCREENS) await repeatingOnes(browser, origin, { ...screen, hasTouch: screen.name === 'phone' });
  console.log('Quick sprint and two minutes: one that repeats says that it is done and can be brought back, on a desktop and a phone passed');
  for (const screen of SCREENS) await alertsStayInReach(browser, origin, screen);
  console.log('Quick sprint: an alert that comes due stays on top of every window of the sprint, on a desktop and a phone passed');
}

/** Opens Reminders for a guest with these reminders at 10:15, and gives the tools both walks use. */
async function openGuest(browser, origin, screen, reminders) {
  const errors = [];
  const left = [];
  const { viewport, hasTouch = false, isMobile = false } = screen;
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', viewport, hasTouch, isMobile });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, reminders]);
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
  /**
   * A real double tap on a button, a little above or below its middle. Where the second tap
   * lands depends on what comes up under it, which is the point of the check.
   */
  const tapTwice = async (dialog, name, height) => {
    await dialog.waitFor();
    await page.waitForTimeout(450);
    await doubleTap(page, dialog.getByRole('button', { name, exact: true }), { height });
  };
  /** The name of the window the keyboard is in. */
  const keyboardIsIn = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);
  /** What is really saved for one reminder. */
  const stored = id => page.evaluate(([key, wanted]) =>
    JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wanted), [REMINDERS, id]);
  const batches = page.getByRole('region', { name: 'Batch mode suggestions' });
  /** The late ones are one small chip. What can be done with them opens when it is pressed. */
  const late = page.getByRole('region', { name: 'Overdue reminders triage' });
  /** Checks that the walk raised no error and sent nothing off the device, then closes it. */
  const close = async () => {
    assert.deepEqual(errors, [], `${screen.name}: the sprint raised no errors`);
    assert.deepEqual(left, [], `${screen.name}: the sprint sent nothing off the device`);
    await context.close();
  };
  return { page, step, finished, answer, tapTwice, keyboardIsIn, stored, batches, late, close };
}

async function walk(browser, origin, screen) {
  const { page, step, finished, answer, tapTwice, keyboardIsIn, stored, batches, late, close } =
    await openGuest(browser, origin, screen, saved());
  await openFilters(page);

  // 1. A batch: choose it, then "Do these now".
  assert.equal(await page.getByRole('button', { name: 'Do these now' }).count(), 0, 'No sprint button before a batch is chosen');
  await batches.getByRole('button', { name: '3 Quick Calls', exact: true }).click();
  await page.getByRole('button', { name: 'Do these now', exact: true }).click();

  // The lowest buttons can be pressed, and stopping changes nothing.
  await step(1, 3, 'Call the dentist').locator('.ignition-clock').waitFor();
  await answer(step(1, 3, 'Call the dentist'), 'Pause');
  await answer(step(1, 3, 'Call the dentist'), 'Resume');
  await answer(step(1, 3, 'Call the dentist'), 'Stop sprint');
  await step(1, 3, 'Call the dentist').waitFor({ state: 'detached' });
  assert.equal((await stored('sprint-dentist')).completed, false, `${screen.name}: stopping the sprint ticked nothing`);

  // The window is drawn outside the page, so it must not stay behind when the page is left.
  await page.getByRole('button', { name: 'Do these now', exact: true }).click();
  await step(1, 3, 'Call the dentist').waitFor();
  await page.evaluate(() => { window.location.hash = '#about'; });
  await step(1, 3, 'Call the dentist').waitFor({ state: 'detached' });
  await page.getByLabel('New primary reminder').waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('dialog').count(), 0, `${screen.name}: no window of the sprint is left on another page`);
  await page.evaluate(() => { window.location.hash = '#reminder'; });
  await page.getByLabel('New primary reminder').waitFor();
  await openFilters(page);
  await batches.getByRole('button', { name: '3 Quick Calls', exact: true }).click();

  // Started from the keyboard this time: the keyboard goes into the sprint's window with it.
  await page.getByRole('button', { name: 'Do these now', exact: true }).focus();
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

  // 2. The late ones: "Do it now" starts with them.
  await late.getByRole('button', { name: '2 from earlier', exact: true }).click();
  await late.getByRole('button', { name: 'Do it now', exact: true }).click();

  // A missed meeting gets a question, not the 2-minute timer.
  const meeting = step(1, 2, 'Team meeting');
  await meeting.getByText(QUESTION, { exact: true }).waitFor();
  assert.equal(await meeting.locator('.ignition-clock').count(), 0, 'A late task with a time gets no timer');

  // The days come up right where "Move it" was, and the answers come back right where "Back"
  // was. A double tap on either must not pick a day, answer for the task or stop the sprint.
  for (const height of [0.25, 0.75]) {
    await tapTwice(meeting, 'Move it', height);
    await meeting.getByText('Move it to', { exact: true }).waitFor();
    await tapTwice(meeting, 'Back', height);
    await meeting.getByText(QUESTION, { exact: true }).waitFor();
    await page.waitForTimeout(450);
    const untouched = await stored('sprint-meeting');
    assert.equal(untouched.schedule.date, '2026-12-23', `${screen.name}: a double tap moved the meeting to no other day`);
    assert.equal(untouched.postponeCount, undefined, `${screen.name}: a double tap counted no postponement`);
    assert.equal(untouched.completed, false, `${screen.name}: a double tap did not tick the meeting`);
    assert.equal(await meeting.count(), 1, `${screen.name}: a double tap left the sprint on the meeting`);
  }

  // A day chosen after a moment does move it.
  await answer(meeting, 'Move it');
  await answer(meeting, 'Tomorrow');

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
  await late.waitFor({ state: 'detached' });
  await close();
}

/**
 * Every window of the sprint, and the two minutes alone: no button lies on words or on another
 * button, all of them are on the screen, and the window stays as it is when only its answers change.
 * If it grew at "Pause", another button would come up under the finger, and a double tap would press it.
 */
async function nothingJumps(browser, origin, width) {
  const screen = { name: width < 700 ? 'phone' : 'desktop', viewport: { width, height: 720 }, ...(width < 700 && { hasTouch: true, isMobile: true }) };
  const { page, step, finished, answer, stored, batches, late, close } = await openGuest(browser, origin, screen, saved());
  await openFilters(page);
  /** Waits until it stands still, looks for anything that is covered, and gives back its height. */
  const height = async (dialog, what) => {
    await dialog.waitFor();
    await page.waitForTimeout(400);
    const card = dialog.locator('.dialog');
    assert.deepEqual(await inTheWay(card), [], `${width} wide, ${what}: nothing covers anything`);
    const box = await card.boundingBox();
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 720.5, `${width} wide, ${what}: all of it is on the screen`);
    return Math.round(box.height);
  };

  await batches.getByRole('button', { name: '3 Quick Calls', exact: true }).click();
  await page.getByRole('button', { name: 'Do these now', exact: true }).click();
  const timer = step(1, 3, 'Call the dentist');
  const running = await height(timer, 'the clock runs');
  const light = timer.locator('.two-minute-light');
  assert.equal(await light.evaluate(one => getComputedStyle(one).animationPlayState), 'running');
  await answer(timer, 'Pause');
  assert.equal(await height(timer, 'paused'), running, `${width} wide: the window stays as it is when the clock rests`);
  assert.equal(await light.evaluate(one => getComputedStyle(one).animationPlayState), 'paused', 'The light rests with the clock');
  await answer(timer, 'Done');
  await answer(step(2, 3, 'Call mom back'), 'Skip');
  await answer(step(3, 3, 'Call the plumber'), 'Skip');
  await height(finished, 'the end');
  await answer(finished, 'Close');
  await finished.waitFor({ state: 'detached' });

  // The one that is done leaves the list, and the others move up.
  await page.locator('[data-reminder-id="sprint-dentist"]').waitFor({ state: 'detached' });
  await standsStill(page, '.reminders');
  // The two minutes alone, from the row itself: a sign next to the words, or behind ⋯ for a finger.
  const row = page.locator('[data-reminder-id="sprint-mom"]');
  if (screen.hasTouch) {
    await row.locator('.row-more button').first().click();
    await row.getByRole('button', { name: '2 minutes', exact: true }).click();
  } else {
    await row.hover();
    await row.getByRole('button', { name: 'Start 2-minute ignition for: Call mom back', exact: true }).click();
  }
  const alone = page.getByRole('dialog', { name: '2-Minute Ignition for Call mom back', exact: true });
  const before = await height(alone, 'two minutes alone');
  await answer(alone, 'Pause');
  assert.equal(await height(alone, 'two minutes alone, paused'), before, `${width} wide: that window stays as it is, too`);
  await answer(alone, 'Add time');
  assert.equal(await height(alone, 'the lengths to add'), before, `${width} wide: and when the five lengths come up`);
  await answer(alone, 'Add 5 minutes');
  // The first of the two minutes may not have lost a second yet.
  await alone.getByText(/^(6:\d\d|7:00)$/).waitFor();
  await answer(alone, 'Park it');
  await alone.waitFor({ state: 'detached' });
  assert.equal((await stored('sprint-mom')).completed, false, 'Putting it aside ticked nothing');

  await late.getByRole('button', { name: '2 from earlier', exact: true }).click();
  await late.getByRole('button', { name: 'Do it now', exact: true }).click();
  const meeting = step(1, 2, 'Team meeting');
  await meeting.getByText('Since 8:00 AM', { exact: true }).waitFor();
  const question = await height(meeting, 'the question');
  await answer(meeting, 'Move it');
  assert.equal(await height(meeting, 'the days'), question, `${width} wide: the window stays as it is when the days come up`);
  await answer(meeting, 'Back');
  await answer(meeting, 'Stop sprint');
  await close();
}

/**
 * One that repeats is not back by itself, so somebody who does it in a window has to hear that it is done, with
 * the way to bring it back. A sprint shows that in its next window, the two minutes on the page. The first one
 * comes on Tuesdays and Thursdays: its turn was yesterday, today it has none, and the next one is tomorrow.
 */
async function repeatingOnes(browser, origin, screen) {
  const { page, step, finished, answer, stored, late, close } =
    await openGuest(browser, origin, screen, [
      open('sprint-pills', 'Take the pills', { date: '2026-12-22', time: '08:00', repeat: 'weekly', weeklyDays: [2, 4] }),
      open('sprint-page', 'Read a page', { date: '2026-12-23', time: null, repeat: 'daily' })
    ]);
  const is = async (id, completed, date, what) => {
    const now = async () => { const { completed: isDone, schedule } = await stored(id); return [isDone, schedule.date]; };
    for (let i = 0; i < 40 && (await now()).join() !== [completed, date].join(); i += 1) await page.waitForTimeout(50);
    assert.deepEqual(await now(), [completed, date], `${screen.name}: ${what}`);
  };
  const bringsBack = async (where, id, title, was) => {
    await where.getByText(`Done: ${title}`, { exact: true }).waitFor();
    await is(id, true, was, `${title} is done`);
    await where.getByRole('button', { name: 'Bring it back tomorrow', exact: true }).click();
    await is(id, false, '2026-12-24', `${title} comes back tomorrow`);
    await where.getByRole('button', { name: 'Undo', exact: true }).click();
    await is(id, true, was, `“Undo” takes that back for ${title}`);
  };

  await late.getByRole('button', { name: '1 from earlier', exact: true }).click();
  await late.getByRole('button', { name: 'Do it now', exact: true }).click();
  await answer(step(1, 1, 'Take the pills'), 'Done');
  await finished.waitFor();
  await bringsBack(finished, 'sprint-pills', 'Take the pills', '2026-12-22');
  await answer(finished, 'Close');
  await finished.waitFor({ state: 'detached' });

  const row = page.locator('.reminder-card:not(.ghost)').filter({ hasText: 'Read a page' });
  if (screen.hasTouch) {
    await row.getByRole('button', { name: 'More for: Read a page', exact: true }).click();
    await row.getByRole('button', { name: '2 minutes', exact: true }).click();
  } else {
    await row.hover();
    await row.getByRole('button', { name: 'Start 2-minute ignition for: Read a page', exact: true }).click();
  }
  const two = page.getByRole('dialog');
  await answer(two, 'Done');
  await two.waitFor({ state: 'detached' });
  await bringsBack(page.locator('.said'), 'sprint-page', 'Read a page', '2026-12-23');
  await close();
}

/**
 * A reminder that comes due while a sprint is up: its alert card must be on top of the sprint's
 * window, whichever window that is, so that it can be read and answered. A press only gets
 * through to a button that nothing lies over, so pressing "Got it" is the check.
 *
 * Jumping the clock leaves it ahead of the browser's own animation clock (see alerts.mjs), so
 * after the first jump this only uses what was drawn before it, the sprint's windows, which do
 * not animate, and the alert cards.
 */
async function alertsStayInReach(browser, origin, screen) {
  const { page, step, finished, answer, batches, late, close } =
    await openGuest(browser, origin, screen, savedWithAlerts());
  await openFilters(page);
  const cards = page.locator('.alert-toast-card:not(.alert-toast-summary)');
  const gotIt = async title => {
    const card = cards.filter({ hasText: title });
    await card.waitFor();
    await card.getByRole('button', { name: 'Got it' }).click();
    await card.waitFor({ state: 'detached' });
  };
  await late.getByRole('button', { name: '1 from earlier', exact: true }).waitFor();

  // 1. The 2-minute timer is up when "Stand-up" comes due at 10:17.
  await batches.getByRole('button', { name: '2 Quick Calls', exact: true }).click();
  await page.getByRole('button', { name: 'Do these now', exact: true }).click();
  const timer = step(1, 2, 'Call the dentist');
  await timer.locator('.ignition-clock').waitFor();
  await page.clock.fastForward('02:10');
  await gotIt('Stand-up');
  assert.equal(await timer.count(), 1, `${screen.name}: answering the alert left the timer's window up`);
  await answer(timer, 'Stop sprint');
  await timer.waitFor({ state: 'detached' });

  // 2. The question about the missed meeting is up when "Take a break" comes due at 10:20.
  await late.getByRole('button', { name: '1 from earlier', exact: true }).click();
  await late.getByRole('button', { name: 'Do it now', exact: true }).click();
  const question = step(1, 1, 'Team meeting');
  await question.getByText(QUESTION, { exact: true }).waitFor();
  await page.clock.fastForward('03:00');
  await gotIt('Take a break');
  assert.equal(await question.count(), 1, `${screen.name}: answering the alert left the question up`);
  await answer(question, 'Skip');

  // 3. The end of the sprint is up when "Stretch" comes due at 10:23.
  await finished.getByText('1 skipped', { exact: true }).waitFor();
  await page.clock.fastForward('03:00');
  await gotIt('Stretch');
  assert.equal(await finished.count(), 1, `${screen.name}: answering the alert left the end of the sprint up`);
  await answer(finished, 'Close');
  await finished.waitFor({ state: 'detached' });
  await close();
}
