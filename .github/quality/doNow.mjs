import assert from 'node:assert/strict';

// Home's "Do this now" card. It offers one thing at a time: an overdue task first, then the
// best batch, then the next task of today, then the other overdue tasks. "Start 2 minutes"
// opens a quick sprint on the Reminders page, a missed meeting gets "Done or move it" and the
// sprint's question, "Pick another" moves on, and "Not today" hides the card until the next
// day. The workspace is a guest with made-up reminders and its own clock. Each walk is made
// twice, on a desktop screen and on a phone, and every button that changes or closes the card
// gets a real double tap.
//
// Each walk has a workspace of its own, and moves between pages before its clock is jumped:
// a jump leaves that clock ahead of the browser's own animation clock, and a page opened after
// one never finishes fading in.

/** A moment on Wednesday December 23, 2026. The device is set to UTC. */
const at = (hour, minute) => new Date(Date.UTC(2026, 11, 23, hour, minute));
const REMINDERS = 'karthik_playground_reminders_v1';

/** An open reminder, written just before the page opens so it rings no catch-up alert. */
const open = (id, title, schedule = null, extra = {}) => ({
  id, title, tag: 'General', completed: false, createdAt: at(10, 10).getTime(), subReminders: [], schedule, ...extra
});
const once = (date, time = null) => ({ date, time, repeat: 'none' });

/** Saved in an order that is not the order the card offers them in. */
const saved = () => [
  // The next task of today: 3:00 this afternoon. The clock says 10:15.
  open('now-report', 'Write the report', once('2026-12-23', '15:00')),
  // Three calls: the app offers them as one batch.
  open('now-dentist', 'Call the dentist'),
  open('now-mom', 'Call mom back'),
  open('now-plumber', 'Call the plumber'),
  // Overdue, with a time of day: a meeting at 8:00 this morning that was missed.
  open('now-meeting', 'Team meeting', once('2026-12-23', '08:00')),
  // Overdue, with no time of day: it was for yesterday.
  open('now-plants', 'Water the plants', once('2026-12-22'))
];

/** Nothing here is overdue, due today or part of a batch. */
const nothingToOffer = () => [
  open('now-milk', 'Buy milk'),
  open('now-checkup', 'Yearly check-up', once('2026-12-24', '14:30')),
  open('now-done', 'Send the invoice', once('2026-12-22'), { completed: true, completedAt: at(9, 0).getTime() })
];

/** One overdue task, and a reminder that comes due two minutes after the page opens. */
const savedWithAlert = () => [
  open('now-plants', 'Water the plants', once('2026-12-22')),
  open('now-report', 'Write the report', once('2026-12-23', '15:00')),
  open('now-standup', 'Stand-up', once('2026-12-23', '10:17'))
];

const QUESTION = 'Its time has passed. Is it done, or should it move?';

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('do-now-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('do-now-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

const SCREENS = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 375, height: 812 } }
];

export async function checkDoNow(browser, origin) {
  for (const screen of SCREENS) {
    await offersAndStarts(browser, origin, screen);
    await missedMeeting(browser, origin, screen);
  }
  console.log('Do this now: the overdue task, the batch and the next task, started from Home, with a question for a missed meeting, on a desktop and a phone passed');
  for (const screen of SCREENS) {
    await notToday(browser, origin, screen);
    await nothingUseful(browser, origin, screen);
    await holdsBackPresses(browser, origin, screen);
    await keyboardStaysPut(browser, origin, screen);
    await alertStaysInReach(browser, origin, screen);
  }
  console.log('Do this now: "Not today" until the next day, no card when nothing is useful, presses held back right after a change, the keyboard left where it is, and an alert stays on top, on a desktop and a phone passed');
}

/** Opens Home for a guest with these reminders at 10:15, and gives the tools every walk uses. */
async function openGuest(browser, origin, screen, reminders) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', viewport: screen.viewport });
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
  await page.goto(origin + '/#home');
  await page.locator('.ws-shell').waitFor();
  // The "Today & Tomorrow" card is there once Home has read the reminders.
  await page.locator('.briefing-card').waitFor();
  // The phone has the navigation bar at the bottom. The desktop does not.
  assert.equal(await page.locator('.ws-mobile-dock').count(), screen.name === 'phone' ? 1 : 0, `${screen.name}: the bottom bar`);

  const card = page.getByRole('region', { name: 'Do this now', exact: true });
  /** What the card says: the offer, the line under it, and its buttons in order. */
  const shows = async () => ({
    title: await card.locator('.do-now-title').innerText(),
    detail: await card.locator('.do-now-detail').innerText(),
    buttons: await card.getByRole('button').allInnerTexts()
  });
  /**
   * Presses a button of the card. The card ignores a press that comes right after it changed
   * (it reads it as a double tap), so this waits a moment first, as a person would.
   */
  const press = async name => {
    await card.waitFor();
    await page.waitForTimeout(450);
    await card.getByRole('button', { name, exact: true }).click();
  };
  /**
   * A real double tap on a button of the card, a little above or below its middle. Where the
   * second tap lands depends on what is under it by then, which is the point of the check.
   */
  const doubleTap = async (name, height) => {
    await card.waitFor();
    await page.waitForTimeout(450);
    const button = card.getByRole('button', { name, exact: true });
    const box = await button.boundingBox();
    await button.dblclick({ position: { x: box.width / 2, y: box.height * height } });
  };
  /** Two taps on the same spot of the screen, a set time apart, whatever is there by then. */
  const tapTwice = async (name, gap) => {
    await card.waitFor();
    await page.waitForTimeout(450);
    const box = await card.getByRole('button', { name, exact: true }).boundingBox();
    const spot = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.click(...spot);
    await page.waitForTimeout(gap);
    await page.mouse.click(...spot);
  };
  /** The sprint's window on the Reminders page while it shows task `position` of `total`. */
  const step = (position, total, title) =>
    page.getByRole('dialog', { name: `Quick sprint, task ${position} of ${total}: ${title}`, exact: true });
  /** Presses a button of the sprint's window, after the moment it takes to accept a press. */
  const answer = async (dialog, name) => {
    await dialog.waitFor();
    await page.waitForTimeout(450);
    await dialog.getByRole('button', { name, exact: true }).click();
  };
  /** Everything that is really saved, to see that nothing changed. */
  const everything = () => page.evaluate(key => localStorage.getItem(key), REMINDERS);
  /** What is really saved for one reminder. */
  const stored = id => page.evaluate(([key, wanted]) =>
    JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wanted), [REMINDERS, id]);
  /** The page the app is on. */
  const pageOpen = () => page.evaluate(() => document.body.getAttribute('data-view'));
  /** Checks that the walk raised no error and sent nothing off the device, then closes it. */
  const close = async () => {
    assert.deepEqual(errors, [], `${screen.name}: the card raised no errors`);
    assert.deepEqual(left, [], `${screen.name}: the card sent nothing off the device`);
    await context.close();
  };
  return { page, card, shows, press, doubleTap, tapTwice, step, answer, everything, stored, pageOpen, close };
}

/** Every offer in turn, a double tap on "Pick another", and a batch started from Home. */
async function offersAndStarts(browser, origin, screen) {
  const { page, card, shows, press, doubleTap, tapTwice, step, answer, everything, stored, pageOpen, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();

  // The overdue task first, with the three buttons.
  assert.deepEqual(await shows(), {
    title: 'Water the plants',
    detail: 'Overdue · yesterday',
    buttons: ['Start 2 minutes', 'Pick another', 'Not today']
  }, `${screen.name}: the card offers the task left over from yesterday first`);

  // The card sits above the three pages, and the bottom bar of a phone covers none of its buttons.
  // (For a moment after it comes up the card holds back every press on Home. That has passed.)
  await page.locator('.do-now-shield').waitFor({ state: 'detached' });
  const reach = await page.evaluate(() => {
    const bar = document.querySelector('.ws-mobile-dock')?.getBoundingClientRect();
    const cardBox = document.querySelector('.do-now-card').getBoundingClientRect();
    return {
      aboveThePages: cardBox.bottom <= document.querySelector('.service-btn').getBoundingClientRect().top,
      buttons: [...document.querySelectorAll('.do-now-card button')].map(button => {
        const box = button.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return (top === button || button.contains(top)) && (!bar || box.bottom <= bar.top) && box.height >= 36;
      })
    };
  });
  assert.deepEqual(reach, { aboveThePages: true, buttons: [true, true, true] },
    `${screen.name}: the card is above the three pages and all its buttons can be pressed`);

  // A double tap on "Pick another" moves on by one, not by two. The batch is next.
  await doubleTap('Pick another', 0.25);
  assert.deepEqual(await shows(), {
    title: '3 Quick Calls',
    detail: 'Call the dentist, Call mom back, Call the plumber',
    buttons: ['Start 2 minutes', 'Pick another', 'Not today']
  }, `${screen.name}: a double tap on "Pick another" moves on to the batch, and no further`);

  await doubleTap('Pick another', 0.75);
  assert.deepEqual(await shows(), {
    title: 'Write the report',
    detail: 'Next up today at 3:00 PM',
    buttons: ['Start 2 minutes', 'Pick another', 'Not today']
  }, `${screen.name}: then the next task of today, and again no further`);

  // The other overdue task comes last. It is a missed meeting, so it is never offered "Start 2 minutes".
  await press('Pick another');
  assert.deepEqual(await shows(), {
    title: 'Team meeting',
    detail: 'Overdue · today at 8:00 AM',
    buttons: ['Done or move it', 'Pick another', 'Not today']
  }, `${screen.name}: then the missed meeting, with "Done or move it"`);

  await press('Pick another');
  assert.equal((await shows()).title, 'Water the plants', `${screen.name}: after the last offer the first one comes again`);
  assert.equal(await pageOpen(), 'home', `${screen.name}: picking another offer opens nothing`);
  assert.equal(await everything(), before, `${screen.name}: picking another offer changes nothing that is saved`);

  // Back to the batch, and start it with two taps on the same spot. The second one lands on
  // the Reminders page, where the sprint's window is already up and holds it back.
  await press('Pick another');
  assert.equal((await shows()).title, '3 Quick Calls');
  await tapTwice('Start 2 minutes', 220);
  await step(1, 3, 'Call the dentist').waitFor();
  assert.equal(await pageOpen(), 'reminder', `${screen.name}: "Start 2 minutes" opens the Reminders page`);
  await page.waitForTimeout(700);
  assert.equal(await step(1, 3, 'Call the dentist').count(), 1, `${screen.name}: the second tap did not close the sprint or skip a task`);
  assert.equal(await everything(), before, `${screen.name}: starting the batch changes nothing that is saved`);

  // The sprint is the real one: "Done" ticks the first call and moves on to the second.
  await answer(step(1, 3, 'Call the dentist'), 'Done');
  await step(2, 3, 'Call mom back').waitFor();
  assert.equal((await stored('now-dentist')).completed, true, `${screen.name}: "Done" in the sprint ticks the task`);
  assert.equal((await stored('now-mom')).completed, false);
  await answer(step(2, 3, 'Call mom back'), 'Stop sprint');
  await step(2, 3, 'Call mom back').waitFor({ state: 'detached' });

  // Home again. The card has caught up: the batch is down to the two calls that are left.
  await page.goto(origin + '/#home');
  await card.waitFor();
  await press('Pick another');
  assert.deepEqual(await shows(), {
    title: '2 Quick Calls',
    detail: 'Call mom back, Call the plumber',
    buttons: ['Start 2 minutes', 'Pick another', 'Not today']
  }, `${screen.name}: back on Home the batch no longer holds the call that was ticked`);
  await close();
}

/** A missed meeting is handed to the sprint's question, not to the timer. */
async function missedMeeting(browser, origin, screen) {
  const { page, card, shows, press, doubleTap, step, answer, stored, pageOpen, close } =
    await openGuest(browser, origin, screen, saved());

  for (let i = 0; i < 3; i += 1) await press('Pick another');
  assert.equal((await shows()).title, 'Team meeting');
  assert.equal(await card.getByRole('button', { name: 'Start 2 minutes', exact: true }).count(), 0,
    `${screen.name}: a missed meeting has no "Start 2 minutes" button`);

  // A double tap on its button opens the question once, and answers nothing.
  await doubleTap('Done or move it', 0.5);
  const meeting = step(1, 1, 'Team meeting');
  await meeting.waitFor();
  assert.equal(await pageOpen(), 'reminder', `${screen.name}: "Done or move it" opens the Reminders page`);
  assert.equal(await meeting.getByText(QUESTION).count(), 1, `${screen.name}: the missed meeting gets the question`);
  assert.equal(await meeting.locator('.ignition-clock').count(), 0, `${screen.name}: and no 2-minute timer`);
  await page.waitForTimeout(500);
  assert.equal(await meeting.count(), 1, `${screen.name}: the double tap left the question open`);
  assert.deepEqual([(await stored('now-meeting')).completed, (await stored('now-meeting')).schedule.date], [false, '2026-12-23'],
    `${screen.name}: opening the question changed nothing`);

  // "Move it", then "Tomorrow": the meeting moves, and the sprint of one is finished.
  await answer(meeting, 'Move it');
  await answer(meeting, 'Tomorrow');
  const finished = page.getByRole('dialog', { name: 'Quick sprint finished', exact: true });
  await finished.waitFor();
  assert.equal((await stored('now-meeting')).schedule.date, '2026-12-24', `${screen.name}: "Tomorrow" moves the meeting to tomorrow`);
  await answer(finished, 'Close');
  await finished.waitFor({ state: 'detached' });

  // Home again: the meeting is no longer overdue, so the card no longer offers it.
  await page.goto(origin + '/#home');
  await card.waitFor();
  const offered = [];
  for (let i = 0; i < 4; i += 1) {
    offered.push((await shows()).title);
    await press('Pick another');
  }
  assert.deepEqual(offered, ['Water the plants', '3 Quick Calls', 'Write the report', 'Water the plants'],
    `${screen.name}: back on Home the meeting that was moved is no longer offered`);
  await close();
}

/** "Not today" hides the card for the rest of the day, and a double tap on it opens nothing. */
async function notToday(browser, origin, screen) {
  const { page, card, shows, doubleTap, everything, pageOpen, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await card.waitFor();

  // The card goes, and the three pages move up to where the button was. The second tap of a
  // double tap must not open one of them.
  await doubleTap('Not today', 0.5);
  await card.waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  assert.equal(await pageOpen(), 'home', `${screen.name}: a double tap on "Not today" opens no other page`);
  assert.equal(await page.getByRole('dialog').count(), 0, `${screen.name}: and no window`);
  assert.equal(await everything(), before, `${screen.name}: "Not today" changes nothing that is saved`);
  // The rest of Home is still there and works: the pages, and the "Today & Tomorrow" card.
  assert.equal(await page.locator('.service-btn').count(), 3);
  assert.equal(await page.locator('.briefing-card').count(), 1);

  // It stays away after a visit to another page.
  await page.locator('.service-btn[data-target="reminder"]').click();
  await page.getByLabel('New primary reminder').waitFor();
  await page.goto(origin + '/#home');
  await page.locator('.briefing-card').waitFor();
  await page.waitForTimeout(500);
  assert.equal(await card.count(), 0, `${screen.name}: the card stays away after a visit to another page`);

  // The next day it is back by itself, with what is overdue by then.
  await page.clock.fastForward('14:00:00');
  await card.waitFor();
  assert.deepEqual(await shows(), {
    title: 'Water the plants',
    detail: 'Overdue · Dec 22',
    buttons: ['Start 2 minutes', 'Pick another', 'Not today']
  }, `${screen.name}: the card is back the next day`);
  await close();
}

/** With nothing overdue, nothing due today and no batch, Home has no such card. */
async function nothingUseful(browser, origin, screen) {
  const { page, card, close } = await openGuest(browser, origin, screen, nothingToOffer());
  await page.waitForTimeout(500);
  assert.equal(await card.count(), 0, `${screen.name}: the card is not there when nothing is worth offering`);
  assert.equal(await page.locator('.do-now-shield').count(), 0);
  // The rest of Home is as it always was.
  assert.equal(await page.locator('.service-btn').count(), 3);
  assert.equal(await page.locator('.briefing-card').getByText('Yearly check-up').count(), 1);
  await close();
}

/**
 * Right after the card changes, a press on Home does not count. For a tap there is a cover
 * over all of Home, down to the links at the bottom. A press that needs no tap, such as the
 * Enter key, is not stopped by a cover: the card's own buttons ignore it.
 */
async function holdsBackPresses(browser, origin, screen) {
  const { page, card, shows, everything, pageOpen, close } = await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await card.waitFor();
  await page.locator('.do-now-shield').waitFor({ state: 'detached' });
  assert.equal((await shows()).title, 'Water the plants');

  // All in one go, so the moment cannot pass in between: "Pick another", a look at the cover,
  // and then every button of the card pressed the way the Enter key presses it.
  const held = await page.evaluate(async () => {
    const shown = document.querySelector('.do-now-card');
    const named = name => [...shown.querySelectorAll('button')].find(button => button.textContent.trim() === name);
    const box = element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height].map(Math.round).join(' ');
    };
    named('Pick another').click();
    await new Promise(drawn => setTimeout(drawn, 0));
    const cover = document.querySelector('.do-now-shield');
    const home = document.querySelector('section[aria-label="Productivity Hub Home"]');
    const look = {
      offer: shown.querySelector('.do-now-title').textContent,
      coverIsUp: Boolean(cover),
      coverIsAllOfHome: Boolean(cover) && cover.parentElement === home && box(cover) === box(home),
      homeHoldsTheLinksBelow: home.contains(document.querySelector('.home-footer-row')),
      // The bottom bar of a phone does not move when the card changes. It stays in reach.
      barIsOutside: !home.contains(document.querySelector('.ws-mobile-dock'))
    };
    shown.querySelector('.do-now-btn.is-main').click();
    named('Not today').click();
    named('Pick another').click();
    return look;
  });
  assert.deepEqual(held, {
    offer: '3 Quick Calls',
    coverIsUp: true,
    coverIsAllOfHome: true,
    homeHoldsTheLinksBelow: true,
    barIsOutside: true
  }, `${screen.name}: right after the card changes, a cover lies over all of Home and nothing else`);

  await page.waitForTimeout(700);
  assert.equal(await pageOpen(), 'home', `${screen.name}: a press on the main button right after the change starts nothing`);
  assert.equal(await page.getByRole('dialog').count(), 0, `${screen.name}: and opens no window`);
  assert.deepEqual(await shows(), {
    title: '3 Quick Calls',
    detail: 'Call the dentist, Call mom back, Call the plumber',
    buttons: ['Start 2 minutes', 'Pick another', 'Not today']
  }, `${screen.name}: the card is still there, on the offer it had just moved to`);
  assert.equal(await page.locator('.do-now-shield').count(), 0, `${screen.name}: the cover is gone again after the moment`);
  assert.equal(await everything(), before, `${screen.name}: none of it changed anything that is saved`);
  await close();
}

/**
 * "Not today" by keyboard puts the keyboard on a line that says where the card went. After
 * that the keyboard stays wherever the person puts it, also when this account's data is read
 * again, which a save in another tab or a download from the cloud asks for at any moment.
 */
async function keyboardStaysPut(browser, origin, screen) {
  const { page, card, close } = await openGuest(browser, origin, screen, saved());
  const LINE = '“Do this now” is hidden for today.';
  /** What the app sends to its open pages to make them read their data again (scope.ts, announceWorkspace). */
  const readAgain = async () => {
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('playground:storage-scope-changed', { detail: { userId: null } }));
    });
    await page.waitForTimeout(600);
  };
  const keyboardIsOn = () => page.evaluate(() => {
    const on = document.activeElement;
    return !on || on === document.body ? 'nothing' : on.textContent || on.getAttribute('placeholder') || on.tagName;
  });

  await card.waitFor();
  await page.waitForTimeout(450);
  await card.getByRole('button', { name: 'Not today', exact: true }).focus();
  await page.keyboard.press('Enter');
  await card.waitFor({ state: 'detached' });
  assert.equal(await keyboardIsOn(), LINE, `${screen.name}: after "Not today" the keyboard is on the line that says where the card went`);

  // Home reads its data again. The line is not taken away under the keyboard.
  await readAgain();
  assert.equal(await keyboardIsOn(), LINE, `${screen.name}: the line stays under the keyboard while Home reads its data again`);

  // The person moves on to the search box and types. Reading the data again, twice, must not
  // pull the keyboard out of the box.
  const search = page.getByPlaceholder(/Search notes/).first();
  await search.click();
  await page.keyboard.type('abc');
  for (const typed of ['abcdef', 'abcdefdef']) {
    await readAgain();
    await page.keyboard.type('def');
    assert.equal(await search.inputValue(), typed, `${screen.name}: typing goes on in the search box after Home read its data again`);
  }
  assert.equal(await card.count(), 0, `${screen.name}: and the card stays hidden for today`);
  await close();
}

/** An alert that comes due while Home is open stays on top of the card, also right after a press. */
async function alertStaysInReach(browser, origin, screen) {
  const { page, card, shows, press, close } = await openGuest(browser, origin, screen, savedWithAlert());
  await card.waitFor();
  assert.equal((await shows()).title, 'Water the plants');

  await page.clock.fastForward('02:05');
  const alert = page.locator('.alert-toast-card:not(.alert-toast-summary)').filter({ hasText: 'Stand-up' });
  await alert.waitFor();

  // Right after "Pick another" the card holds back presses on Home for a moment. The alert is
  // not part of Home: its button must be the thing a press reaches, even then.
  await press('Pick another');
  const onTop = await page.evaluate(() => {
    const button = [...document.querySelectorAll('.alert-toast-card button')].find(b => b.textContent.trim() === 'Got it');
    const box = button.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return { holdingBack: document.querySelectorAll('.do-now-shield').length, alertOnTop: top === button || button.contains(top) };
  });
  assert.deepEqual(onTop, { holdingBack: 1, alertOnTop: true }, `${screen.name}: the alert's button is on top while the card holds back presses`);
  await alert.getByRole('button', { name: 'Got it' }).click();
  await alert.waitFor({ state: 'detached' });
  assert.equal(await card.count(), 1, `${screen.name}: the card is still there after the alert was answered`);
  await close();
}
