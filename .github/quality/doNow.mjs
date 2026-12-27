import assert from 'node:assert/strict';
import { opened, until } from './account.mjs';

// The start card on Home. It offers one thing at a time: a late task first, then the best batch,
// then the next task of today, then the other late tasks, and what has no day only when none of
// them is there. "Start 2 minutes" runs right in the card, a missed meeting is done or moves to
// another day, "Pick another" moves on, and the cross hides the card until the next day. The
// workspace is a guest with made-up reminders and its own clock. Each walk is made twice, on a
// desktop screen and on a phone, and every button that changes or closes the card gets a real
// double tap.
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
  // Late, with a time of day: a meeting at 8:00 this morning that was missed.
  open('now-meeting', 'Team meeting', once('2026-12-23', '08:00')),
  // Late, with no time of day: it was for yesterday.
  open('now-plants', 'Water the plants', once('2026-12-22'))
];

/** The same, but the time of the first call has passed: nine this morning. */
const savedWithMissedCall = () =>
  saved().map(item => (item.id === 'now-dentist' ? { ...item, schedule: once('2026-12-23', '09:00') } : item));

/** Nothing here is late, for today, for any day or part of a batch. */
const nothingToOffer = () => [
  open('now-checkup', 'Yearly check-up', once('2026-12-24', '14:30')),
  open('now-done', 'Send the invoice', once('2026-12-22'), { completed: true, completedAt: at(9, 0).getTime() })
];

/** One overdue task, and a reminder that comes due two minutes after the page opens. */
const savedWithAlert = () => [
  open('now-plants', 'Water the plants', once('2026-12-22')),
  open('now-report', 'Write the report', once('2026-12-23', '15:00')),
  open('now-standup', 'Stand-up', once('2026-12-23', '10:17'))
];

const QUESTION = 'Is it done, or should it move?';
/** Where a late one can go. The days are the ones of a Wednesday. */
const DAYS = ['Today', 'Tomorrow', 'Saturday'];
const TOP = ['Hide until tomorrow'];
const START = 'Start 2 minutes';
const OTHER = 'Pick another';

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
  // The desktop and the phone at the same time. Each walk has a workspace of its own.
  const onBothScreens = walks => Promise.all(SCREENS.map(async screen => {
    for (const walk of walks) await walk(browser, origin, screen);
  }));
  await onBothScreens([offersAndStarts, missedMeeting, missedInBatch, twoMinutes]);
  console.log('Start card: the late task, the batch and the next task, two minutes right in the card, with a question for a missed meeting, on a desktop and a phone passed');
  await onBothScreens([notToday, nothingUseful, holdsBackPresses, keyboardStaysPut, alertStaysInReach]);
  console.log('Start card: hidden until the next day, no card when nothing is useful, presses held back right after a change, the keyboard left where it is, and an alert stays on top, on a desktop and a phone passed');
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
  // "Today" and "Tomorrow" are there once Home has read the reminders.
  await page.locator('.days').waitFor();
  // The phone has the navigation bar at the bottom. The desktop does not.
  assert.equal(await page.locator('.ws-mobile-dock').count(), screen.name === 'phone' ? 1 : 0, `${screen.name}: the bottom bar`);

  const card = page.getByRole('region', { name: 'A good place to start', exact: true });
  /** What the card says: the offer, the line under it, and its buttons in order. The cross has only a name. */
  const shows = async () => {
    await opened(card.locator('.do-now-title'));
    return {
      title: await card.locator('.do-now-title').innerText(),
      detail: await card.locator('.do-now-detail').innerText(),
      buttons: await card.locator('.start-in:not(.ghost) button').evaluateAll(buttons =>
        buttons.map(button => button.getAttribute('aria-label') ?? button.innerText))
    };
  };
  /**
   * Presses a button of the card. The card ignores a press that comes right after it changed
   * (it reads it as a double tap), so this waits a moment first, as a person would.
   */
  const press = async name => {
    await card.waitFor();
    await page.waitForTimeout(450);
    await card.getByRole('button', { name, exact: true }).click();
  };
  /** Where a button of the card is, once nothing holds back a press any more and the card has stopped moving. */
  const atRest = async name => {
    await card.waitFor();
    await page.waitForTimeout(450);
    await page.locator('.do-now-shield').waitFor({ state: 'detached' });
    const button = card.getByRole('button', { name, exact: true });
    let box, last;
    await until(async () => {
      last = JSON.stringify(box);
      box = await button.boundingBox();
      return box && JSON.stringify(box) === last;
    }, `${name} stands still`);
    return box;
  };
  /**
   * A real double tap on a button of the card, a little above or below its middle. Where the
   * second tap lands depends on what is under it by then, which is the point of the check.
   */
  const doubleTap = async (name, height) => {
    const box = await atRest(name);
    await card.getByRole('button', { name, exact: true }).dblclick({ position: { x: box.width / 2, y: box.height * height } });
  };
  /**
   * Two taps on the same spot of the screen, a set time apart, whatever is there by then. The clock of the page
   * stands still for them. On a slow machine the second tap would else come so late that the card rightly takes it.
   */
  const tapTwice = async (name, gap) => {
    const box = await atRest(name);
    const spot = [box.x + box.width / 2, box.y + box.height / 2];
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    await page.mouse.click(...spot);
    await page.clock.runFor(gap);
    await page.mouse.click(...spot);
    await page.clock.resume();
  };
  /** The card while it is on task `position` of `total` of a batch. */
  const step = (position, total, title) => card
    .filter({ has: page.getByRole('status').filter({ hasText: ` · ${position} of ${total}` }) })
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  /** Presses a button of the card once it is on that task, after the moment it takes to accept a press. */
  const answer = async (task, name) => {
    await task.waitFor();
    await press(name);
  };
  /** Everything that is really saved, to see that nothing changed. */
  const everything = () => page.evaluate(key => localStorage.getItem(key), REMINDERS);
  /** What is really saved for one reminder. */
  const stored = id => page.evaluate(([key, wanted]) =>
    JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wanted), [REMINDERS, id]);
  /** Opens another page, waits until Home is really gone, runs `there`, and comes back. */
  const leaveAndComeBack = async (there = async () => {}) => {
    await page.goto(origin + '/#notes');
    await page.locator('.home').waitFor({ state: 'detached' });
    await there();
    await page.goto(origin + '/#home');
    await card.waitFor();
  };
  const pageOpen = () => page.evaluate(() => document.body.getAttribute('data-view'));
  /** Checks that the walk raised no error and sent nothing off the device, then closes it. */
  const close = async () => {
    assert.deepEqual(errors, [], `${screen.name}: the card raised no errors`);
    assert.deepEqual(left, [], `${screen.name}: the card sent nothing off the device`);
    await context.close();
  };
  return { page, card, shows, press, doubleTap, tapTwice, step, answer, everything, stored, pageOpen, leaveAndComeBack, close };
}

/** Every offer in turn, a double tap on "Pick another", and a batch started from Home. */
async function offersAndStarts(browser, origin, screen) {
  const { page, card, shows, press, doubleTap, tapTwice, step, answer, everything, stored, pageOpen, leaveAndComeBack, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();

  // The late task first, with everything that can be done with it.
  assert.deepEqual(await shows(), {
    title: 'Water the plants',
    detail: 'Since yesterday',
    buttons: [...TOP, START, 'Done', OTHER, ...DAYS]
  }, `${screen.name}: the card offers the task left over from yesterday first`);

  // The card sits above the field, and the bottom bar of a phone covers none of its buttons.
  // (For a moment after it comes up the card holds back every press on Home. That has passed.)
  await page.locator('.do-now-shield').waitFor({ state: 'detached' });
  const reach = await page.evaluate(() => {
    const bar = document.querySelector('.ws-mobile-dock')?.getBoundingClientRect();
    const cardBox = document.querySelector('.do-now-card').getBoundingClientRect();
    return {
      aboveTheField: cardBox.bottom <= document.querySelector('.home-search').getBoundingClientRect().top,
      buttons: [...document.querySelectorAll('.do-now-card button')].map(button => {
        const box = button.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return (top === button || button.contains(top)) && (!bar || box.bottom <= bar.top) && box.height >= 36;
      })
    };
  });
  assert.deepEqual(reach, { aboveTheField: true, buttons: Array(7).fill(true) },
    `${screen.name}: the card is above the field and all its buttons can be pressed`);

  // A double tap on "Pick another" moves on by one, not by two. The batch is next.
  await doubleTap('Pick another', 0.25);
  assert.deepEqual(await shows(), {
    title: '3 Quick Calls',
    detail: 'Call the dentist, Call mom back, Call the plumber',
    buttons: [...TOP, START, OTHER]
  }, `${screen.name}: a double tap on "Pick another" moves on to the batch, and no further`);

  await doubleTap('Pick another', 0.75);
  assert.deepEqual(await shows(), {
    title: 'Write the report',
    detail: 'Today at 3:00 PM',
    buttons: [...TOP, START, 'Done', OTHER]
  }, `${screen.name}: then the next task of today, and again no further`);

  // The other late task comes last. It is a missed meeting, so it is never offered "Start 2 minutes".
  await press('Pick another');
  assert.deepEqual(await shows(), {
    title: 'Team meeting',
    detail: 'Since 8:00 AM',
    buttons: [...TOP, 'Done', OTHER, ...DAYS]
  }, `${screen.name}: then the missed meeting, which is done or moves to another day`);

  await press('Pick another');
  assert.equal((await shows()).title, 'Water the plants', `${screen.name}: after the last offer the first one comes again`);
  assert.equal(await pageOpen(), 'home', `${screen.name}: picking another offer opens nothing`);
  assert.equal(await everything(), before, `${screen.name}: picking another offer changes nothing that is saved`);

  // Back to the batch, and start it with two taps on the same spot. The second one lands on what
  // the card shows by then, for example on "Done".
  await press('Pick another');
  assert.equal((await shows()).title, '3 Quick Calls');
  await tapTwice('Start 2 minutes', 340);
  await step(1, 3, 'Call the dentist').waitFor();
  assert.equal(await pageOpen(), 'home', `${screen.name}: "Start 2 minutes" runs right in the card`);
  await page.waitForTimeout(700);
  assert.equal(await step(1, 3, 'Call the dentist').count(), 1, `${screen.name}: the second tap did not finish, stop or skip a task`);
  assert.equal(await everything(), before, `${screen.name}: starting the batch changes nothing that is saved`);

  // "Done" ticks the first call and moves on to the second.
  await answer(step(1, 3, 'Call the dentist'), 'Done');
  await step(2, 3, 'Call mom back').waitFor();
  assert.equal((await stored('now-dentist')).completed, true, `${screen.name}: "Done" in the card ticks the task`);
  assert.equal((await stored('now-mom')).completed, false);
  await answer(step(2, 3, 'Call mom back'), 'Stop');
  await step(2, 3, 'Call mom back').waitFor({ state: 'detached' });

  // The card has caught up: the batch is down to the two calls that are left.
  const two = { title: '2 Quick Calls', detail: 'Call mom back, Call the plumber', buttons: [...TOP, START, OTHER] };
  assert.deepEqual(await shows(), two, `${screen.name}: after "Stop" the batch no longer holds the call that was ticked`);
  // The same after a visit to another page, where the first offer is up again.
  await leaveAndComeBack();
  await press('Pick another');
  assert.deepEqual(await shows(), two, `${screen.name}: and the same after a visit to another page`);
  await close();
}

/** A missed meeting is done or moves. It never gets the clock. */
async function missedMeeting(browser, origin, screen) {
  const { page, card, shows, press, doubleTap, everything, stored, pageOpen, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();

  for (let i = 0; i < 2; i += 1) await press('Pick another');
  // A double tap brings the meeting up, and answers nothing.
  await doubleTap('Pick another', 0.5);
  await page.waitForTimeout(500);
  assert.deepEqual(await shows(), { title: 'Team meeting', detail: 'Since 8:00 AM', buttons: [...TOP, 'Done', OTHER, ...DAYS] },
    `${screen.name}: a missed meeting is done or moves, and has no "Start 2 minutes" button`);
  assert.equal(await card.getByRole('timer').count(), 0, `${screen.name}: and no clock`);
  assert.equal(await everything(), before, `${screen.name}: looking at it changed nothing`);
  // The short answer stands right below the words and in their middle, and the days to move it to below that.
  const place = one => one.evaluate(part => part.getBoundingClientRect().toJSON());
  const [words, done, day] = [card.locator('.start-words'), card.locator('.is-main'), card.getByRole('button', { name: 'Today', exact: true })];
  const [wordsAt, doneAt, dayAt] = [await place(words), await place(done), await place(day)];
  const middle = (wordsAt.left + wordsAt.right) / 2;
  assert(doneAt.top >= wordsAt.bottom && doneAt.top - wordsAt.bottom < 24 && doneAt.left < middle && dayAt.top >= doneAt.bottom - 1,
    `${screen.name}: "Done" stands below the words and the days below it: ${JSON.stringify({ wordsAt, doneAt, dayAt })}`);

  // "Tomorrow": the meeting moves, the quiet line says so, and "Undo" brings it back.
  await press('Tomorrow');
  const line = page.getByRole('status').filter({ hasText: 'Moved to tomorrow' });
  await line.waitFor();
  assert.deepEqual([(await stored('now-meeting')).completed, (await stored('now-meeting')).schedule], [false, once('2026-12-24', '08:00')],
    `${screen.name}: "Tomorrow" moves the meeting to tomorrow, at its time`);
  await line.getByRole('button', { name: 'Undo', exact: true }).click();
  await line.waitFor({ state: 'detached' });
  assert.deepEqual((await stored('now-meeting')).schedule, once('2026-12-23', '08:00'), `${screen.name}: "Undo" brings it back`);
  assert.equal(await pageOpen(), 'home');

  // Moved again: it is no longer late, so the card no longer offers it.
  for (let i = 0; i < 4 && (await shows()).title !== 'Team meeting'; i += 1) await press('Pick another');
  await press('Tomorrow');
  await page.waitForTimeout(500);
  const offered = [];
  for (let i = 0; i < 4; i += 1) {
    offered.push((await shows()).title);
    await press('Pick another');
  }
  assert.deepEqual(offered, ['Water the plants', '3 Quick Calls', 'Write the report', 'Water the plants'],
    `${screen.name}: the meeting that was moved is no longer offered`);
  await close();
}

/** In a batch, one whose time has passed gets the question, and the others get the clock. */
async function missedInBatch(browser, origin, screen) {
  const { page, card, shows, press, step, answer, stored, close } = await openGuest(browser, origin, screen, savedWithMissedCall());
  await card.waitFor();
  for (let i = 0; i < 4 && (await shows()).title !== '3 Quick Calls'; i += 1) await press('Pick another');
  await press('Start 2 minutes');
  const first = step(1, 3, 'Call the dentist');
  await first.waitFor();
  assert.equal(await first.getByText(QUESTION).count(), 1, `${screen.name}: the missed call gets the question`);
  assert.equal(await first.getByRole('timer').count(), 0, `${screen.name}: and no clock`);
  assert.deepEqual((await shows()).buttons, ['Skip', 'Stop', 'Done', ...DAYS], `${screen.name}: with the days it can move to`);
  await answer(first, 'Tomorrow');
  const second = step(2, 3, 'Call mom back');
  await second.waitFor();
  assert.equal((await stored('now-dentist')).schedule.date, '2026-12-24', `${screen.name}: the call was moved to tomorrow`);
  assert.equal(await second.getByRole('timer').count(), 1, `${screen.name}: the next one gets the clock`);
  await close();
}

/** Two minutes of one task, right in the card, and on from there in the Focus Timer. */
async function twoMinutes(browser, origin, screen) {
  const { page, card, shows, press, everything, pageOpen, leaveAndComeBack, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();
  const seconds = async () => {
    const [minutes, rest] = (await card.getByRole('timer').innerText()).split(':').map(Number);
    return minutes * 60 + rest;
  };
  await press('Start 2 minutes');
  await card.getByRole('timer').waitFor();
  assert.deepEqual(await shows(), {
    title: 'Water the plants', detail: 'Only start. You can stop whenever you like.', buttons: ['Stop', 'Done', 'Pause', 'Keep going']
  }, `${screen.name}: the two minutes run in the card`);
  await page.waitForTimeout(1300);
  const left = await seconds();
  assert(left < 120 && left > 110, `${screen.name}: the clock runs, ${left} seconds are left`);

  // It goes on while another page is open. Paused, it waits.
  await leaveAndComeBack(() => page.waitForTimeout(1100));
  assert(await seconds() < left, `${screen.name}: the clock went on while another page was open`);
  await press('Pause');
  const paused = await seconds();
  await page.waitForTimeout(1300);
  assert.equal(await seconds(), paused, `${screen.name}: a paused clock waits`);
  assert.equal(await card.locator('.two-minute-light').evaluate(light => getComputedStyle(light).animationPlayState), 'paused',
    `${screen.name}: and so does the light in the card`);
  assert.equal(await everything(), before, `${screen.name}: none of it changes anything that is saved`);

  await press('Keep going');
  await page.waitForFunction(() => document.body.getAttribute('data-view') === 'pomodoro');
  await page.getByLabel('Current focus task').waitFor();
  assert.deepEqual([await pageOpen(), await page.getByLabel('Current focus task').inputValue()], ['pomodoro', 'Water the plants'],
    `${screen.name}: "Keep going" opens the Focus Timer with the task`);
  assert.equal(await everything(), before);
  await close();
}

/** The cross hides the card for the rest of the day, and a double tap on it opens nothing. */
async function notToday(browser, origin, screen) {
  const { page, card, shows, doubleTap, everything, pageOpen, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await card.waitFor();

  // The card goes, and the field moves up to where the button was. The second tap of a
  // double tap must not land in it.
  await doubleTap('Hide until tomorrow', 0.5);
  await card.waitFor({ state: 'detached' });
  await page.waitForTimeout(600);
  assert.equal(await pageOpen(), 'home', `${screen.name}: a double tap on "Hide until tomorrow" opens no other page`);
  assert.equal(await page.getByRole('dialog').count(), 0, `${screen.name}: and no window`);
  assert.equal(await everything(), before, `${screen.name}: hiding the card changes nothing that is saved`);
  assert.equal(await page.evaluate(() => document.activeElement?.className ?? ''), 'sr-only', `${screen.name}: and does not begin to type`);
  // The rest of Home is still there and works.
  assert.equal(await page.locator('.universal-search-input').count(), 1);
  assert.equal(await page.locator('.days').count(), 1);

  // It stays away after a visit to another page.
  await page.goto(origin + '/#reminder');
  await page.getByLabel('New primary reminder').waitFor();
  await page.goto(origin + '/#home');
  await page.locator('.days').waitFor();
  await page.waitForTimeout(500);
  assert.equal(await card.count(), 0, `${screen.name}: the card stays away after a visit to another page`);

  // The next day it is back by itself, with what is late by then.
  await page.clock.fastForward('14:00:00');
  await card.waitFor();
  assert.deepEqual(await shows(), {
    title: 'Water the plants',
    detail: 'Since Dec 22',
    buttons: [...TOP, START, 'Done', OTHER, ...DAYS]
  }, `${screen.name}: the card is back the next day`);
  await close();
}

/** With nothing late, nothing for today or any day and no batch, Home has no such card. */
async function nothingUseful(browser, origin, screen) {
  const milk = await openGuest(browser, origin, screen, [open('now-milk', 'Buy milk'), ...nothingToOffer()]);
  await milk.card.waitFor();
  assert.deepEqual(await milk.shows(), {
    title: 'Buy milk', detail: 'Any day is fine, even today', buttons: [...TOP, START, 'Done']
  }, `${screen.name}: what has no day is offered when nothing else is there`);
  await milk.close();

  const { page, card, close } = await openGuest(browser, origin, screen, nothingToOffer());
  await page.waitForTimeout(500);
  assert.equal(await card.count(), 0, `${screen.name}: the card is not there when nothing is worth offering`);
  assert.equal(await page.locator('.do-now-shield').count(), 0);
  // The rest of Home is as it always was.
  assert.equal(await page.locator('.universal-search-input').count(), 1);
  await page.getByRole('button', { name: 'Tomorrow, 1 planned', exact: true }).waitFor();
  assert.equal(await page.locator('.home-ideas button').count(), 3, `${screen.name}: there are ways to begin instead`);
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
  // The card is there as soon as Home opens. Nothing moved, so nothing is covered, and only its own
  // buttons wait a moment.
  await page.waitForTimeout(450);
  assert.equal(await page.locator('.do-now-shield').count(), 0, `${screen.name}: nothing is covered while nothing changes`);
  assert.equal((await shows()).title, 'Water the plants');

  // All in one go, so the moment cannot pass in between: "Pick another", a look at the cover,
  // and then every button of the card pressed the way the Enter key presses it.
  const held = await page.evaluate(async () => {
    const shown = document.querySelector('.do-now-card');
    const named = name => [...shown.querySelectorAll('button')].find(button =>
      (button.getAttribute('aria-label') ?? button.textContent.trim()) === name);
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
    named('Hide until tomorrow').click();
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
  assert.equal(await pageOpen(), 'home', `${screen.name}: a press on the main button right after the change opens nothing`);
  assert.equal(await card.getByRole('timer').count(), 0, `${screen.name}: and starts nothing`);
  assert.equal(await page.getByRole('dialog').count(), 0, `${screen.name}: and opens no window`);
  assert.deepEqual(await shows(), {
    title: '3 Quick Calls',
    detail: 'Call the dentist, Call mom back, Call the plumber',
    buttons: [...TOP, START, OTHER]
  }, `${screen.name}: the card is still there, on the offer it had just moved to`);
  assert.equal(await page.locator('.do-now-shield').count(), 0, `${screen.name}: the cover is gone again after the moment`);
  assert.equal(await everything(), before, `${screen.name}: none of it changed anything that is saved`);
  await close();
}

/**
 * Hiding the card by keyboard puts the keyboard on a line that says where it went. After
 * that the keyboard stays wherever the person puts it, also when this account's data is read
 * again, which a save in another tab or a download from the cloud asks for at any moment.
 */
async function keyboardStaysPut(browser, origin, screen) {
  const { page, card, close } = await openGuest(browser, origin, screen, saved());
  const LINE = '“A good place to start” is hidden until tomorrow.';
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
  await card.getByRole('button', { name: 'Hide until tomorrow', exact: true }).focus();
  await page.keyboard.press('Enter');
  await card.waitFor({ state: 'detached' });
  assert.equal(await keyboardIsOn(), LINE, `${screen.name}: after hiding the card the keyboard is on the line that says where the card went`);

  // Home reads its data again. The line is not taken away under the keyboard.
  await readAgain();
  assert.equal(await keyboardIsOn(), LINE, `${screen.name}: the line stays under the keyboard while Home reads its data again`);

  // The person moves on to the search box and types. Reading the data again, twice, must not
  // pull the keyboard out of the box.
  const search = page.getByPlaceholder(/Find or add/).first();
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
