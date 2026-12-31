import assert from 'node:assert/strict';
import { doubleTap, until } from './account.mjs';
import { onTop, openToday, settled, stepsAreMade } from './leaves.mjs';

// "Start now" on Home. It opens one thing and two minutes of it, and nothing else is in sight: a late task first, then
// the best batch, then the next task of today, and what has no day only when none of them is there. A missed meeting is
// done or moves to another day, "Something easier" changes to a smaller thing, and everything rare waits behind one
// button. The workspace is a guest with made-up reminders and its own clock. Each walk is made twice, on a desktop
// screen and on a phone, and every button that changes or closes the page gets a real double tap.

/** A moment on Wednesday December 23, 2026. The device is set to UTC. */
const at = (hour, minute) => new Date(Date.UTC(2026, 11, 23, hour, minute));
const REMINDERS = 'karthik_playground_reminders_v1';

/** An open reminder, written just before the page opens so it rings no catch-up alert. */
const open = (id, title, schedule = null, extra = {}) => ({
  id, title, tag: 'General', completed: false, createdAt: at(10, 10).getTime(), subReminders: [], schedule, ...extra
});
const once = (date, time = null) => ({ date, time, repeat: 'none' });

/** Saved in an order that is not the order they are offered in. */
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

/** Nothing here is late, for today or for any day. One was done this morning. */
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

const EASY = 'Something easier';
const ONLY_START = 'Only start. You can stop whenever you like.';
/** Where a late one can go. The days are the ones of a Wednesday. */
const DAYS = ['Today', 'Tomorrow', 'Saturday'];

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
  { name: 'phone', viewport: { width: 375, height: 667 }, hasTouch: true }
];

export async function checkDoNow(browser, origin) {
  // The desktop and the phone at the same time. Each walk has a workspace of its own.
  const onBothScreens = walks => Promise.all(SCREENS.map(async screen => {
    for (const walk of walks) await walk(browser, origin, screen);
  }));
  await onBothScreens([oneThing, somethingEasier, aBatch, missedMeeting, missedInBatch, twoMinutes]);
  console.log('Start now: one thing at a time, something easier, several in a row, two minutes that go on elsewhere, and a question for a missed meeting, on a desktop and a phone passed');
  await onBothScreens([untilTomorrow, nothingUseful, holdsBackPresses, keyboardStaysPut, alertStaysInReach, allItsWords]);
  console.log('Start now: hidden until the next day, something to plan when nothing is left, presses held back right after a change, the keyboard left where it is, and an alert stays on top, on a desktop and a phone passed');
}

/** Opens Home for a guest with these reminders at 10:15, and gives the tools every walk uses. */
async function openGuest(browser, origin, screen, reminders) {
  const errors = [];
  const left = [];
  const { name, ...how } = screen;
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', ...how });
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
  // The number and the button are there once Home has read the reminders.
  await page.locator('.home-count').waitFor();
  // The phone has the navigation bar at the bottom. The desktop does not.
  assert.equal(await page.locator('.ws-mobile-dock').count(), name === 'phone' ? 1 : 0, `${name}: the bottom bar`);

  const card = page.getByRole('dialog', { name: 'A good place to start', exact: true });
  /** The one button of Home. */
  const main = page.locator('.home-start');
  /** What the page says: the thing, the line under it, where in a row it is, and its buttons in order. */
  const shows = async () => ({
    title: await card.locator('.do-now-title').innerText(),
    detail: await card.locator('.do-now-detail').innerText(),
    buttons: await card.locator('button:visible').evaluateAll(buttons =>
      buttons.map(button => button.getAttribute('aria-label') ?? button.innerText.trim()))
  });
  const titled = title => card.filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  /** Right after something else came up a press does not count, because it can be a double tap. So this waits as a person would. */
  const settle = async () => {
    await card.waitFor();
    await settled(page);
    await page.waitForTimeout(400);
  };
  const start = async () => {
    await main.click();
    await settle();
  };
  const press = async words => {
    await settle();
    await card.getByRole('button', { name: words, exact: true }).click();
  };
  /** Everything rare waits behind the three dots. */
  const more = async words => {
    await press('More ways');
    await card.locator('.menu').getByRole('button', { name: words }).click();
  };
  return {
    page, name, card, main, shows, titled, settle, start, press, more,
    /** Two taps on a button, whatever is under the second one by then. */
    tapTwice: async (words, how) => {
      await settle();
      await doubleTap(page, card.getByRole('button', { name: words, exact: true }), how);
    },
    /** It has shrunk back into Home. */
    closed: () => card.waitFor({ state: 'detached' }),
    /** Everything that is really saved, to see that nothing changed. */
    everything: () => page.evaluate(key => localStorage.getItem(key), REMINDERS),
    /** What is really saved for one reminder. */
    stored: id => page.evaluate(([key, wanted]) =>
      JSON.parse(localStorage.getItem(key) || '[]').find(item => item && item.id === wanted), [REMINDERS, id]),
    seconds: async () => {
      const [minutes, rest] = (await card.getByRole('timer').innerText()).split(':').map(Number);
      return minutes * 60 + rest;
    },
    /** Opens another page, waits until Home is really gone, runs `there`, and comes back. */
    leaveAndComeBack: async (there = async () => {}) => {
      await stepsAreMade(page);
      await page.goto(origin + '/#notes');
      await page.locator('.home').waitFor({ state: 'detached' });
      await there();
      await page.goto(origin + '/#home');
      await page.locator('.home-count').waitFor();
    },
    pageOpen: () => page.evaluate(() => document.body.getAttribute('data-view')),
    /** Checks that the walk raised no error and sent nothing off the device, then closes it. */
    close: async () => {
      assert.deepEqual(errors, [], `${name}: no page error`);
      assert.deepEqual(left, [], `${name}: nothing left the device`);
      await context.close();
    }
  };
}

/** Home names no task. One press leads to one, with nothing else in sight, and it goes back to where it came from. */
async function oneThing(browser, origin, screen) {
  const { page, name, card, main, shows, settle, start, press, tapTwice, closed, everything, stored, close } = await openGuest(browser, origin, screen, saved());
  const before = await everything();
  assert.equal(await page.locator('.home-count').innerText(), '3 tasks today');
  assert.equal(await main.innerText(), 'Start now');
  for (const title of ['Water the plants', 'Team meeting', 'Write the report']) {
    assert.equal(await page.locator('.home').getByText(title).count(), 0, `${name}: Home does not name "${title}"`);
  }

  // A double tap opens it and presses nothing in it.
  await doubleTap(page, main);
  await settle();
  assert.deepEqual(await shows(), { title: 'Water the plants', detail: ONLY_START, buttons: ['Stop', 'More ways', 'Done', 'Add time', EASY] },
    `${name}: the late task comes first, and only "Done", more time and one way out are there`);
  assert.equal(await everything(), before, `${name}: opening it changes nothing that is saved`);

  // It covers all of the window, also the menu, and everything on it can be reached.
  const reach = await page.evaluate(() => {
    const whole = document.querySelector('.start-page');
    const { left, top, right, bottom } = whole.getBoundingClientRect();
    return {
      isAll: left <= 0 && top <= 0 && right >= innerWidth && bottom >= innerHeight,
      buttons: [...whole.querySelectorAll('button')].filter(button => button.checkVisibility()).map(button => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return (hit === button || button.contains(hit)) && box.height >= 40 && box.top >= 0 && box.bottom <= innerHeight;
      }),
      behind: [...document.querySelectorAll('.home button, .ws-nav button, .ws-mobile-dock button')].filter(button => !button.closest('[inert]')).length
    };
  });
  assert.deepEqual(reach, { isAll: true, buttons: Array(5).fill(true), behind: 0 }, `${name}: one page, all buttons in reach, and nothing behind it is on`);

  // "Done" ticks it. The second tap of a double tap does not begin the next one.
  await tapTwice('Done');
  await closed();
  await page.waitForTimeout(500);
  assert.equal(await card.count(), 0, `${name}: a double tap on "Done" starts nothing new`);
  assert.equal((await stored('now-plants')).completed, true);
  assert.equal(await page.locator('.home-count').innerText(), '2 tasks left');
  const line = page.getByRole('status').filter({ hasText: 'Done: Water the plants' });
  await line.getByRole('button', { name: 'Undo', exact: true }).click();
  await until(async () => !(await stored('now-plants')).completed, `${name}: "Undo" brings it back`);
  await start();
  assert.equal((await shows()).title, 'Water the plants', `${name}: and it is up again`);
  await press('Stop');
  await closed();
  assert.equal(await main.innerText(), 'Start now', `${name}: "Stop" stops the clock`);
  await close();
}

/** For somebody who cannot get going with what is up. The smallest thing comes first, and no meeting that is over. */
async function somethingEasier(browser, origin, screen) {
  const { name, card, main, shows, titled, start, press, tapTwice, closed, everything, pageOpen, close } = await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await start();
  const seen = [(await shows()).title];
  // A double tap moves on by one, not by two.
  for (const next of ['Write the report', 'Call the dentist', 'Call mom back']) {
    await tapTwice(EASY, { height: seen.length % 2 ? 0.25 : 0.75 });
    await titled(next).waitFor();
    seen.push((await shows()).title);
  }
  assert.deepEqual(seen, ['Water the plants', 'Write the report', 'Call the dentist', 'Call mom back'], `${name}: one after the other`);
  await press(EASY);
  await titled('Call the plumber').waitFor();
  // Several at once come last. There the way out is the next one of them. What is over is no way to begin.
  await press(EASY);
  await titled('Call the dentist').waitFor();
  assert.equal(await card.locator('.start-state').innerText(), 'Just two minutes, 1 of 3');
  assert.deepEqual((await shows()).buttons, ['Stop', 'More ways', 'Done', 'Add time', 'Skip']);
  assert.equal(await pageOpen(), 'home');
  assert.equal(await everything(), before, `${name}: looking for something easier changes nothing that is saved`);
  // What was found that way is what "Start now" begins with from now on.
  await press('Stop');
  await closed();
  assert.equal(await main.innerText(), 'Start now');
  await start();
  assert.equal(await card.locator('.start-state').innerText(), 'Just two minutes, 1 of 3', `${name}: what was chosen stays`);
  await close();
}

/** Three calls, one after the other. */
async function aBatch(browser, origin, screen) {
  const { page, name, card, main, titled, start, press, tapTwice, closed, everything, stored, close } = await openGuest(browser, origin, screen,
    saved().filter(({ title }) => title.startsWith('Call')));
  const before = await everything();
  const place = () => card.locator('.start-state').innerText();
  await start();
  await titled('Call the dentist').waitFor();
  assert.equal(await place(), 'Just two minutes, 1 of 3');
  assert.equal(await everything(), before);
  // The second one comes up under the finger, and is not done by the same double tap.
  await tapTwice('Done');
  await titled('Call mom back').waitFor();
  await page.waitForTimeout(500);
  assert.equal(await place(), 'Just two minutes, 2 of 3');
  assert.deepEqual([(await stored('now-dentist')).completed, (await stored('now-mom')).completed], [true, false], `${name}: one double tap, one tick`);
  await press('Skip');
  await titled('Call the plumber').waitFor();
  assert.equal(await place(), 'Just two minutes, 3 of 3');
  await press('Done');
  await closed();
  await page.getByRole('status').filter({ hasText: '2 done, 1 skipped' }).waitFor();
  assert.equal((await stored('now-mom')).completed, false, `${name}: what was skipped is still open`);
  assert.equal(await main.innerText(), 'Start now');
  await close();
}

/** A missed meeting is done or moves. It never gets the clock. */
async function missedMeeting(browser, origin, screen) {
  const { page, name, card, shows, start, press, tapTwice, closed, everything, stored, pageOpen, close } =
    await openGuest(browser, origin, screen, saved().filter(({ id }) => ['now-meeting', 'now-report'].includes(id)));
  const before = await everything();
  await start();
  assert.deepEqual(await shows(), { title: 'Team meeting', detail: 'Since 8:00 AM', buttons: ['Stop', 'More ways', 'Done', ...DAYS, EASY] },
    `${name}: a missed meeting is done or moves`);
  assert.equal(await card.locator('.start-state').innerText(), 'Is it done, or should it move?');
  assert.equal(await card.getByRole('timer').count(), 0, `${name}: and has no clock`);
  assert.equal(await everything(), before, `${name}: looking at it changes nothing`);

  // "Tomorrow": the meeting moves, the quiet line says so, and "Undo" brings it back.
  await tapTwice('Tomorrow');
  await closed();
  const line = page.getByRole('status').filter({ hasText: 'Moved to tomorrow' });
  await line.waitFor();
  assert.deepEqual([(await stored('now-meeting')).completed, (await stored('now-meeting')).schedule], [false, once('2026-12-24', '08:00')],
    `${name}: "Tomorrow" moves the meeting to tomorrow, at its time`);
  assert.equal(await card.count(), 0);
  await line.getByRole('button', { name: 'Undo', exact: true }).click();
  await line.waitFor({ state: 'detached' });
  assert.deepEqual((await stored('now-meeting')).schedule, once('2026-12-23', '08:00'), `${name}: "Undo" brings it back`);
  assert.equal(await pageOpen(), 'home');
  await start();
  await press('Done');
  await closed();
  assert.equal((await stored('now-meeting')).completed, true);
  await close();
}

/** In a batch, one whose time has passed gets the question, and the others get the clock. */
async function missedInBatch(browser, origin, screen) {
  const { name, card, shows, titled, settle, start, press, stored, close } = await openGuest(browser, origin, screen, savedWithMissedCall());
  await start();
  for (let i = 0; i < 6 && !(await card.locator('.start-state').innerText()).endsWith('1 of 3'); i += 1) await press(EASY);
  await titled('Call the dentist').waitFor();
  await settle();
  assert.equal(await card.getByRole('timer').count(), 0, `${name}: the missed call has no clock`);
  assert.deepEqual((await shows()).buttons, ['Stop', 'More ways', 'Done', ...DAYS, 'Skip'], `${name}: but the days it can move to`);
  await press('Tomorrow');
  await titled('Call mom back').waitFor();
  assert.equal((await stored('now-dentist')).schedule.date, '2026-12-24', `${name}: the call was moved to tomorrow`);
  assert.equal(await card.getByRole('timer').count(), 1, `${name}: the next one gets the clock`);
  await close();
}

/** Two minutes of one task. They go on while somebody looks elsewhere, and on from there in the Focus Timer. */
async function twoMinutes(browser, origin, screen) {
  const { page, name, card, main, settle, start, press, more, closed, everything, seconds, leaveAndComeBack, pageOpen, close } =
    await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await start();
  await page.waitForTimeout(1300);
  const left = await seconds();
  assert(left < 120 && left > 105, `${name}: the clock runs, ${left} seconds are left`);

  // Going back is no "Stop". Home says that it goes on, and so it does on another page.
  await page.goBack();
  await closed();
  assert.match(await main.innerText(), /^Go on\s*1:\d\d$/);
  await leaveAndComeBack(() => page.waitForTimeout(1100));
  await main.click();
  await settle();
  assert(await seconds() < left, `${name}: the clock went on while another page was open`);

  await more('Pause');
  await card.locator('.start-state').getByText('Paused').waitFor();
  const paused = await seconds();
  await page.waitForTimeout(1300);
  assert.equal(await seconds(), paused, `${name}: a paused clock waits`);
  assert.equal(await card.locator('.two-minute-light').evaluate(light => getComputedStyle(light).animationPlayState), 'paused', `${name}: and so does its light`);
  await page.keyboard.press('Escape');
  await closed();
  assert.equal(await main.innerText(), 'Go on', `${name}: a clock that waits has no time to say`);
  await main.click();
  await more('Resume');
  await until(async () => await seconds() < paused, `${name}: it goes on`);

  // When they are over, that is said, and nobody is thrown out.
  await page.clock.fastForward('02:05');
  await card.locator('.start-state').getByText('Two minutes are over. Well started.').waitFor();
  assert.equal(await seconds(), 0);
  assert.equal(await everything(), before, `${name}: none of it changes anything that is saved`);
  // Some things take longer. Five more minutes go on from there, and one press takes them back.
  await press('Add time');
  await press('Add 5 minutes');
  await until(async () => { const now = await seconds(); return now > 285 && now <= 300; }, `${name}: five minutes more`);
  assert.equal(await card.locator('.start-state').innerText(), '7 minutes in all');
  await press('Add time');
  await press('Add 10 minutes');
  await until(async () => await seconds() > 880, `${name}: and ten on top`);
  await card.getByRole('button', { name: 'Undo', exact: true }).click();
  await until(async () => await seconds() <= 300, `${name}: "Undo" takes the ten back`);
  await page.clock.fastForward('05:05');
  await card.locator('.start-state').getByText('Time is up. Well started.').waitFor();
  await press('Keep going, 25 minutes');
  await page.waitForFunction(() => document.body.getAttribute('data-view') === 'pomodoro');
  await page.getByLabel('Current focus task').waitFor();
  assert.deepEqual([await pageOpen(), await page.getByLabel('Current focus task').inputValue()], ['pomodoro', 'Water the plants'],
    `${name}: "Keep going" opens the Focus Timer with the task`);
  assert.equal(await everything(), before);
  await close();
}

/** Whoever wants no button today hides it. Everything else is still there, and the next day it is back by itself. */
async function untilTomorrow(browser, origin, screen) {
  const { page, name, card, main, shows, start, more, closed, everything, leaveAndComeBack, close } = await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await start();
  await more(/^Hide until tomorrow/);
  await closed();
  assert.equal(await main.count(), 0, `${name}: Home has no button now`);
  const line = page.getByRole('status').filter({ hasText: 'Hidden until tomorrow' });
  await line.getByRole('button', { name: 'Undo', exact: true }).click();
  await main.waitFor();
  await start();
  await more(/^Hide until tomorrow/);
  await closed();
  assert.equal(await everything(), before, `${name}: hiding it changes nothing that is saved`);
  // What lies behind the number is still there and works.
  const today = await openToday(page);
  assert.equal(await today.locator('.universal-search-input').count(), 1);
  await onTop(page).locator('.leaf-back').click();
  await leaveAndComeBack();
  await page.waitForTimeout(400);
  assert.equal(await main.count(), 0, `${name}: it stays away after a visit to another page`);

  // The next day it is back by itself, with what is late by then.
  await page.clock.fastForward('14:00:00');
  await main.waitFor();
  await main.click();
  await card.waitFor();
  assert.equal((await shows()).title, 'Water the plants', `${name}: the next day it is there again`);
  await close();
}

/** With nothing left to begin with, Home offers to plan. */
async function nothingUseful(browser, origin, screen) {
  const milk = await openGuest(browser, origin, screen, [open('now-milk', 'Buy milk'), ...nothingToOffer()]);
  await milk.start();
  assert.deepEqual(await milk.shows(), { title: 'Buy milk', detail: ONLY_START, buttons: ['Stop', 'More ways', 'Done', 'Add time'] },
    `${screen.name}: what has no day is offered when nothing else is there, and nothing easier when there is nothing else`);
  await milk.close();

  // Everything is done: on to tomorrow, right in the calendar, with the line to write in.
  const done = await openGuest(browser, origin, screen, nothingToOffer());
  assert.equal(await done.main.innerText(), 'Plan tomorrow');
  await done.main.click();
  await done.page.getByRole('region', { name: 'Reminders for Thursday, December 24' }).waitFor();
  assert.equal(await done.pageOpen(), 'calendar');
  await done.page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'New primary reminder');
  await done.page.keyboard.type('Buy flour');
  await done.page.keyboard.press('Enter');
  await until(() => done.page.evaluate(key => JSON.parse(localStorage.getItem(key)).some(one => one.title === 'Buy flour' && one.schedule?.date === '2026-12-24'), REMINDERS),
    `${screen.name}: what is written there is for tomorrow`);
  await done.close();

  // Nothing at all: today is there to be planned, with ways to begin.
  const empty = await openGuest(browser, origin, screen, []);
  assert.equal(await empty.main.innerText(), 'Plan today');
  await empty.main.click();
  const today = onTop(empty.page).locator('.today');
  await today.waitFor();
  assert.equal(await today.locator('.home-ideas button').count(), 3, `${screen.name}: there are ways to begin`);
  await empty.close();
}

/** Right after something else comes up, no press counts, whatever makes it: a tap, a key or another program. */
async function holdsBackPresses(browser, origin, screen) {
  const { page, name, card, shows, titled, start, everything, pageOpen, close } = await openGuest(browser, origin, screen, saved());
  const before = await everything();
  await start();
  // All in one go, so the moment cannot pass in between.
  await page.evaluate(async () => {
    const named = words => [...document.querySelectorAll('.start-page button')].find(button => (button.getAttribute('aria-label') ?? button.textContent.trim()) === words);
    named('Something easier').click();
    await new Promise(drawn => setTimeout(drawn, 0));
    for (const words of ['Done', 'Something easier', 'Stop']) named(words).click();
  });
  await page.waitForTimeout(700);
  await titled('Write the report').waitFor();
  assert.equal((await shows()).title, 'Write the report', `${name}: it moved on by one and is still there`);
  assert.equal(await card.count(), 1);
  assert.equal(await pageOpen(), 'home');
  assert.equal(await everything(), before, `${name}: none of it changed anything that is saved`);
  await close();
}

/**
 * The keyboard goes in with it and comes back to the button. After that it stays wherever somebody puts it, also when
 * this account's data is read again, which a save in another tab asks for at any moment.
 */
async function keyboardStaysPut(browser, origin, screen) {
  const { page, name, card, main, settle, closed, everything, close } = await openGuest(browser, origin, screen, saved());
  const before = await everything();
  /** What the app sends to its open pages to make them read their data again (scope.ts, announceWorkspace). */
  const readAgain = async () => {
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('playground:storage-scope-changed', { detail: { userId: null } }));
    });
    await page.waitForTimeout(600);
  };
  const isOnMain = () => main.evaluate(button => button === document.activeElement);
  // Enter that is held down opens it once, and presses nothing in it.
  await main.focus();
  for (let i = 0; i < 8; i += 1) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await settle();
  assert.equal(await everything(), before, `${name}: a held key opens it and does no more`);
  assert(await card.evaluate(one => one.contains(document.activeElement)), `${name}: the keyboard is in it`);
  await readAgain();
  assert.equal(await card.count(), 1, `${name}: it stays open while the data is read again`);
  await page.keyboard.press('Escape');
  await closed();
  await until(isOnMain, `${name}: the keyboard is back on the button`);

  // Somebody types behind the number. Reading the data again, twice, must not pull the keyboard out of the field.
  const search = (await openToday(page)).getByRole('searchbox').first();
  await search.click();
  await page.keyboard.type('abc');
  for (const typed of ['abcdef', 'abcdefdef']) {
    await readAgain();
    await page.keyboard.type('def');
    assert.equal(await search.inputValue(), typed, `${name}: typing goes on after the data was read again`);
  }
  await close();
}

/** However long a reminder is, all of its words are in sight, and so are the clock and the button below it. */
async function allItsWords(browser, origin, screen) {
  const sentence = 'Think about taking the context outside of the window, and what that means for the chapter on memory. ';
  const sizes = [];
  for (const title of ['Call mom', sentence.trim(), sentence.repeat(2).trim(), sentence.repeat(4).trim()]) {
    const { name, card, start, close } = await openGuest(browser, origin, screen, [open('now-long', title)]);
    await start();
    const { isWhole, size, reach } = await card.locator('.start-title').evaluate(one => {
      const { width } = one.getBoundingClientRect();
      const isIn = part => {
        const box = part.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight && part.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      };
      return {
        isWhole: one.scrollHeight <= one.clientHeight + 1 && one.scrollWidth <= Math.ceil(width),
        size: parseFloat(getComputedStyle(one).fontSize),
        reach: ['.start-clock', '.start-done'].map(part => isIn(document.querySelector(part)))
      };
    });
    assert(isWhole, `${name}: all ${title.length} letters are in sight`);
    assert.deepEqual(reach, [true, true], `${name}: the clock and "Done" stay in reach below ${title.length} letters`);
    sizes.push(size);
    await close();
  }
  assert(sizes[0] > sizes[3] && sizes[3] >= 16, `${screen.name}: the letters get smaller, and stay big enough to read: ${sizes}`);
}

/** An alert that comes due meanwhile stays on top, and can be answered without leaving. */
async function alertStaysInReach(browser, origin, screen) {
  const { page, name, card, shows, start, close } = await openGuest(browser, origin, screen, savedWithAlert());
  await start();
  assert.equal((await shows()).title, 'Water the plants');
  await page.clock.fastForward('02:05');
  const alert = page.locator('.alert-toast-card:not(.alert-toast-summary)').filter({ hasText: 'Stand-up' });
  await alert.waitFor();
  await settled(page);
  assert.equal(await page.evaluate(() => {
    const button = [...document.querySelectorAll('.alert-toast-card button')].find(b => b.textContent.trim() === 'Got it');
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return hit === button || button.contains(hit);
  }), true, `${name}: the alert's button is on top`);
  // What it lies on can be scrolled out from under it.
  const under = await page.evaluate(async () => {
    const words = [];
    for (const button of document.querySelectorAll('.start-acts button')) {
      const all = button.closest('.start-page');
      all.scrollTop = all.scrollHeight;
      const { x, y, width, height } = button.getBoundingClientRect();
      if (!button.contains(document.elementFromPoint(x + width / 2, y + height / 2))) words.push(button.textContent.trim());
      all.scrollTop = 0;
    }
    return words;
  });
  assert.deepEqual(under, [], `${name}: no button stays under the alert`);
  await alert.getByRole('button', { name: 'Got it' }).click();
  await alert.waitFor({ state: 'detached' });
  assert.equal(await card.count(), 1, `${name}: what was up is still there after the alert was answered`);
  await close();
}
