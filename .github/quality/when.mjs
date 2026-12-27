import assert from 'node:assert/strict';
import { opened } from './account.mjs';

// Choosing when, right below the line it is for. The days in words are the whole answer: one press
// saves and closes, the row goes to its new place, and one quiet line says so with an "Undo". The
// calendar comes with "Choose a date", with the time and how often, and stays open. In the line to add
// a reminder it is there at once. Escape and a press elsewhere close it. The workspace is a guest with
// made-up reminders and its own clock.

/** Wednesday December 23, 2026. The device is set to UTC. */
const at = (hour, minute) => new Date(Date.UTC(2026, 11, 23, hour, minute));
const REMINDERS = 'karthik_playground_reminders_v1';

/** Written just before the page opens, so it rings no catch-up alert. */
const open = (id, title, schedule = null) => ({
  id, title, tag: 'General', completed: false, createdAt: at(9, 35).getTime(), subReminders: [], schedule
});
const once = (date, time = null) => ({ date, time, repeat: 'none' });
const saved = () => [
  open('when-invoice', 'Send the invoice', once('2026-12-22', '17:00')),
  open('when-dentist', 'Call the dentist', once('2026-12-23', '15:00')),
  open('when-class', 'Yoga class', { date: '2026-12-28', time: '18:00', repeat: 'weekly', weeklyDays: [1] }),
  ...Array.from({ length: 9 }, (_, i) => open(`when-more-${i}`, `Read chapter ${i + 1}`, once('2026-12-24'))),
  open('when-passport', 'Renew my passport'),
  open('when-last', 'Sort the photos')
];

/** Runs in the page before the app starts. Saves the made-up reminders once, as a guest's own. */
function saveAsGuest([key, reminders]) {
  try {
    if (localStorage.getItem('when-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('when-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

const SCREENS = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true }
];

export async function checkWhen(browser, origin) {
  // Each walk has a workspace of its own, so they can go at the same time. Two of them are short. They go
  // one after the other, because more pages at once would be too much for a slow computer.
  const shortOnes = async (...on) => {
    await oneWord(...on);
    await withHints(...on);
  };
  await Promise.all([
    ...SCREENS.flatMap(screen => [shortOnes, withCalendar, addWithCalendar].map(walk => walk(browser, origin, screen))),
    withKeyboard(browser, origin, SCREENS[0])
  ]);
  console.log('When: the days in words below the row, the calendar behind them and the hints, on a desktop, on a phone and with the keyboard passed');
}

/** Opens Reminders for a guest at 9:40, and gives the tools every walk uses. */
async function openGuest(browser, origin, { name, ...screen }) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', ...screen });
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
  await page.clock.install({ time: at(9, 40) });
  await page.goto(origin + '/#reminder');
  await page.getByLabel('New primary reminder').waitFor();
  // What gets a later day would go into one line. Here it stays in sight.
  const later = page.getByRole('button', { name: 'You can forget these for now', exact: true });
  if (await later.count() && await later.getAttribute('aria-expanded') === 'false') await later.press('Enter');

  const row = id => page.locator(`[data-reminder-id="when-${id}"]`);
  const time = id => row(id).locator('button.row-when');
  const word = text => page.locator('.unfold.is-on .when-words').getByRole('button', { name: text, exact: true });
  /** What is open now, in a row or in the line to add one. */
  const picker = page.locator('.unfold.is-on').getByRole('group', { name: 'Schedule reminder', exact: true });
  /** Waits until a part has come to rest. Between its opening and the scrolling it stands still for a moment, so it has to stay for a while. */
  const atRest = async part => {
    for (let last, still = 0, tries = 0; tries < 130; tries += 1) {
      const place = JSON.stringify(await part.boundingBox());
      still = place === last ? still + 1 : 0;
      if (still === 4) return;
      last = place;
      await page.waitForTimeout(60);
    }
    throw new Error(`${name}: it never stands still`);
  };
  return {
    page, row, time, word, picker,
    day: date => picker.locator(`[data-date="${date}"]`),
    /** Presses this, or the button of the calendar with this name. One that moves away between down and up takes no press, so it has to be at rest. */
    press: async what => {
      const button = typeof what === 'string' ? picker.getByRole('button', { name: what, exact: true }) : what;
      await atRest(button);
      await button.click();
    },
    /** Which month or months the calendar shows. */
    shows: text => picker.locator('.when-name').getByText(text, { exact: true }).waitFor(),
    /** Every day that is offered now. None when nothing is open. */
    words: async () => {
      const all = page.locator('.unfold.is-on .when-words > button');
      await opened(all);
      return all.allInnerTexts();
    },
    closed: () => page.waitForFunction(() => !document.querySelector('.when-words')),
    says: words => page.locator('.said-words').getByText(words, { exact: true }).waitFor(),
    undo: () => page.getByRole('button', { name: 'Undo', exact: true }).click(),
    atRest,
    /** Waits until the keyboard is on this day. */
    onDay: date => page.waitForFunction(wanted => document.activeElement?.dataset.date === wanted, date),
    /** Waits until this is what is really saved for the reminder. */
    isSavedAs: async (id, schedule) => {
      const now = () => page.evaluate(([key, one]) => JSON.parse(localStorage.getItem(key)).find(r => r.id === one).schedule, [REMINDERS, `when-${id}`]);
      for (let i = 0; i < 40 && JSON.stringify(await now()) !== JSON.stringify(schedule); i += 1) await page.waitForTimeout(50);
      assert.deepEqual(await now(), schedule, `${name}: what is saved for ${id}`);
    },
    async done() {
      const wider = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(wider <= 0, `${name}: the page can be pushed sideways by ${wider} px`);
      assert.deepEqual(errors, [], `${name}: choosing when raised no errors`);
      assert.deepEqual(left, [], `${name}: choosing when sent nothing off the device`);
      await context.close();
    }
  };
}

/** One press on a word is the whole answer. */
async function oneWord(browser, origin, screen) {
  const { page, row, time, word, words, press, closed, says, undo, isSavedAs, atRest, done } = await openGuest(browser, origin, screen);
  const isPhone = screen.name === 'phone';

  await time('invoice').click();
  await word('Choose a date').waitFor();
  assert.deepEqual(await words(), ['Today only 1 thing', 'Tomorrow', 'Saturday', 'Monday', 'Any day', 'Choose a date']);
  // They begin right below what was pressed, so the hand stays where it is, or as far that way as there is
  // room. A phone has no room for that. There they begin where the words of the line do.
  await page.waitForTimeout(450);
  await atRest(word('Today'));
  const place = locator => locator.boundingBox();
  const [pressed, first] = [await place(time('invoice')), await place(word('Today'))];
  const inset = await word('Today').evaluate(one => parseFloat(getComputedStyle(one).paddingLeft));
  const beside = first.x + inset - (isPhone ? await place(row('invoice').locator('.row-title')) : pressed).x;
  const [line, end] = [await place(page.locator('.when-words')), await place(page.locator('.when-words > button').last())];
  const isAtTheEnd = beside < 0 && Math.abs(line.x + line.width - end.x - end.width) <= 12;
  assert.ok(Math.abs(beside) < 1 || (!isPhone && isAtTheEnd), `${screen.name}: the days begin ${beside} px beside what they are for`);
  assert.ok(first.y >= pressed.y + pressed.height - 1 && first.y < pressed.y + 60, `${screen.name}: the days stand right below it`);
  if (isPhone) {
    for (const one of await page.locator('.when-words > button').all()) {
      const high = await one.evaluate(b => b.offsetHeight - 2 * parseFloat(getComputedStyle(b, '::before').top));
      assert.ok(high >= 44, `a finger has ${high} px for “${await one.innerText()}”`);
    }
  }

  await press(word('Tomorrow'));
  await closed();
  await isSavedAs('invoice', once('2026-12-24', '17:00'));
  await says('Moved to tomorrow');
  assert.equal(await time('invoice').innerText(), 'tomorrow, 5:00 PM');
  await undo();
  await isSavedAs('invoice', once('2026-12-22', '17:00'));

  // A weekly one goes along with its weekday, and that is for good, so the page says it. It is not
  // asked for the day it has already.
  await time('class').click();
  assert.deepEqual(await words(), ['Today', 'Tomorrow', 'Saturday', 'Any day', 'Choose a date']);
  await press(word('Saturday'));
  await isSavedAs('class', { date: '2026-12-26', time: '18:00', repeat: 'weekly', weeklyDays: [6] });
  await says('Every Saturday from now on');
  await undo();
  await isSavedAs('class', { date: '2026-12-28', time: '18:00', repeat: 'weekly', weeklyDays: [1] });

  await time('dentist').click();
  await press(word('Any day'));
  await closed();
  await isSavedAs('dentist', null);
  await undo();
  await isSavedAs('dentist', once('2026-12-23', '15:00'));

  // Without a day it has no time to press. Then one of its signs opens the same words.
  const last = row('last');
  await last.scrollIntoViewIfNeeded();
  if (isPhone) {
    await last.getByRole('button', { name: 'More for: Sort the photos' }).click();
    await last.getByRole('button', { name: 'Pick a day', exact: true }).click();
  } else {
    await last.hover();
    await last.getByRole('button', { name: 'Schedule reminder: Sort the photos' }).click();
  }
  // Today has two, one of them late, and tomorrow has nine. So the first day with less is Friday.
  assert.deepEqual(await words(), ['Today', 'Tomorrow', 'Friday nothing yet', 'Saturday', 'Monday', 'Choose a date']);
  await press(word('Monday'));
  const { date } = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).find(r => r.id === 'when-last').schedule, REMINDERS);
  assert.equal(date, '2026-12-28');
  await done();
}

/** The calendar stays open, every press counts at once, and what has changed is said when it closes. */
async function withCalendar(browser, origin, screen) {
  const { page, row, time, word, words, picker, day, press, shows, closed, says, undo, isSavedAs, atRest, done } = await openGuest(browser, origin, screen);
  const isPhone = screen.name === 'phone';

  await time('invoice').click();
  const before = await word('Today').boundingBox();
  await press(word('Choose a date'));
  await picker.getByRole('button', { name: 'Done' }).waitFor();
  assert.deepEqual(await words(), ['Today only 1 thing', 'Tomorrow', 'Saturday', 'Monday', 'Any day', ...(isPhone ? ['Done'] : [])]);
  // It comes into sight by itself, as far as there is room for it below the line it is for. On a phone
  // the end can stay below the edge, so the way out is on top, and all days are in sight.
  await page.waitForTimeout(900);
  await atRest(row('invoice'));
  const edges = await row('invoice').evaluate(one => {
    const stage = one.closest('.ws-stage-body').getBoundingClientRect();
    const under = part => part.getBoundingClientRect().bottom - stage.bottom;
    return { row: under(one), days: under(one.querySelector('.when-grid')), out: under(one.querySelector('.when-done')), above: stage.top - one.getBoundingClientRect().top };
  });
  assert.ok(edges.above <= 0 && edges.days <= 0 && edges.out <= 0, `${screen.name}: out of sight ${JSON.stringify(edges)}`);
  assert.ok(edges.row <= 0 || edges.above >= -14, `${screen.name}: the page could have moved further up ${JSON.stringify(edges)}`);
  // On a wide screen the words go to where the calendar begins. On a phone they stay.
  if (isPhone) assert.ok(Math.abs((await word('Today').boundingBox()).x - before.x) < 1, 'the words stay where they are');

  // It begins with this week, so nothing that is over takes up room.
  await shows('December and January');
  const dates = await picker.locator('[data-date]').evaluateAll(all => all.map(one => one.dataset.date));
  assert.deepEqual([dates[0], dates.at(-1), dates.length], ['2026-12-20', '2027-01-30', 42]);
  if (isPhone) {
    const small = await picker.locator('[data-date], .when-weekdays > button').evaluateAll(all => all.filter(one => one.offsetHeight < 38 || one.offsetWidth < 38).length);
    assert.equal(small, 0, 'every day is big enough for a finger');
    assert.equal(await picker.locator('.when-tell').textContent(), 'Tuesday, December 22', 'a finger points at no other day');
  }

  await press(word('Saturday'));
  await isSavedAs('invoice', once('2026-12-26', '17:00'));
  assert.equal(await day('2026-12-26').getAttribute('aria-selected'), 'true');
  await press('9 AM');
  await isSavedAs('invoice', once('2026-12-26', '09:00'));
  const own = picker.getByLabel('Another time');
  await own.fill('7:15 pm');
  await own.press('Enter');
  await isSavedAs('invoice', once('2026-12-26', '19:15'));
  await press('Done');
  await closed();
  await says('Set for Saturday, 7:15 PM');
  await undo();
  await isSavedAs('invoice', once('2026-12-22', '17:00'));

  // Another month by its name, and a rhythm that goes there. That is for good, so the page says it.
  await time('class').click();
  await press(word('Choose a date'));
  await press(picker.locator('.when-name'));
  await shows('Which month?');
  await press('February 2027');
  await shows('February 2027');
  await press(day('2027-02-11'));
  await isSavedAs('class', { date: '2027-02-11', time: '18:00', repeat: 'weekly', weeklyDays: [4] });
  await press('Previous month');
  await shows('January 2027');
  await press('Previous month');
  await shows('December and January');
  await press('Done');
  await closed();
  await says('Every Thursday from February 11 on');
  await undo();
  await isSavedAs('class', { date: '2026-12-28', time: '18:00', repeat: 'weekly', weeklyDays: [1] });

  // Something that comes again and again begins on the day it stands on.
  await time('dentist').click();
  await press(word('Choose a date'));
  await press('Weekly');
  await isSavedAs('dentist', { date: '2026-12-23', time: '15:00', repeat: 'weekly', weeklyDays: [3] });
  await press('Friday');
  await isSavedAs('dentist', { date: '2026-12-23', time: '15:00', repeat: 'weekly', weeklyDays: [3, 5] });
  await press('More ways to repeat');
  await press('Custom');
  await picker.getByLabel('Custom repeat interval').fill('3');
  await press('weeks');
  await isSavedAs('dentist', { date: '2026-12-23', time: '15:00', repeat: 'custom', weeklyDays: [3, 5], customEvery: 3, customUnit: 'weeks' });
  await press('Done');
  await closed();
  await says('Set for today, 3:00 PM, every 3 weeks');
  await undo();
  await isSavedAs('dentist', once('2026-12-23', '15:00'));

  // The time of another row closes this one and opens that one. A press on something else only closes.
  await time('invoice').click();
  await word('Choose a date').waitFor();
  await press(time('dentist'));
  await row('dentist').locator('.when-words').waitFor();
  await row('invoice').locator('.when-words').waitFor({ state: 'detached' });
  assert.deepEqual(await words(), ['Tomorrow', 'Saturday', 'Monday', 'Any day', 'Choose a date']);
  await press(page.getByRole('heading', { name: 'Reminders', exact: true }));
  await closed();
  await isSavedAs('dentist', once('2026-12-23', '15:00'));
  await done();
}

/** What the app says by itself: only what it has counted, in quiet grey. The pink stars are for our models. */
async function withHints(browser, origin, screen) {
  const { page, row, time, word, picker, day, press, closed, undo, isSavedAs, atRest, done } = await openGuest(browser, origin, screen);
  const isPhone = screen.name === 'phone';
  const colour = part => part.evaluate(one => getComputedStyle(one).color);
  const tip = picker.locator('.when-tip');

  // One press does what it says.
  await time('invoice').click();
  await word('Today').locator('.when-room').getByText('only 1 thing', { exact: true }).waitFor();
  await press(word('Today'));
  await closed();
  await isSavedAs('invoice', once('2026-12-23', '17:00'));
  await undo();
  await isSavedAs('invoice', once('2026-12-22', '17:00'));

  // First it is about the day. Once there is one it is about the time as well.
  const passport = row('passport');
  await passport.scrollIntoViewIfNeeded();
  if (isPhone) {
    await passport.getByRole('button', { name: 'More for: Renew my passport' }).click();
    await passport.getByRole('button', { name: 'Pick a day', exact: true }).click();
  } else {
    await passport.hover();
    await passport.getByRole('button', { name: 'Schedule reminder: Renew my passport' }).click();
  }
  const friday = word('Friday').locator('.when-room');
  await press(word('Choose a date'));
  await picker.getByRole('button', { name: 'Done' }).waitFor();
  const muted = await colour(picker.getByRole('heading', { name: 'Time', exact: true }));
  await page.waitForTimeout(700);
  const anyTime = picker.getByRole('button', { name: 'Any time' });
  await atRest(anyTime);
  // On a phone the line of the row above can get shorter with the new day. The hint itself moves nothing.
  const placeOfTimes = async () => {
    const [words, times] = [await word('Monday').boundingBox(), await anyTime.boundingBox()];
    return [times.x - words.x, times.y - words.y];
  };
  const before = await placeOfTimes();
  // Yoga is at 6 PM on Monday, so not all times of that day are the same.
  await press(day('2026-12-28'));
  await tip.getByText('nothing else at 9 AM', { exact: true }).waitFor();
  await page.waitForTimeout(400);
  await atRest(anyTime);
  assert.deepEqual([await colour(tip), await colour(friday)], [muted, muted], `${screen.name}: both are quiet`);
  assert.equal(await picker.locator('.ai-stars').count(), 0, 'counting is not a model');
  assert.deepEqual(await placeOfTimes(), before, `${screen.name}: nothing moves when it comes`);
  if (isPhone) {
    const high = await tip.evaluate(one => one.offsetHeight - 2 * parseFloat(getComputedStyle(one, '::before').top));
    assert.ok(high >= 44, `a finger has ${high} px for the hint`);
    await tip.tap();
  } else {
    await tip.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '9 AM', 'the keyboard goes on with the time');
  }
  await isSavedAs('passport', { ...once('2026-12-28', '09:00'), weeklyDays: [], customEvery: 2, customUnit: 'days' });
  assert.equal(await tip.count(), 0, 'it has said what it had to say');
  await press('Done');
  await closed();

  // What has its day already gets no hint.
  await time('dentist').click();
  await press(word('Choose a date'));
  await press(day('2026-12-28'));
  await isSavedAs('dentist', once('2026-12-28', '15:00'));
  await press('Any time');
  await isSavedAs('dentist', once('2026-12-28'));
  assert.equal(await picker.locator('.when-room, .when-tip').count(), 0);
  await done();
}

/** In the line to add a reminder it waits for "Add" what was chosen. */
async function addWithCalendar(browser, origin, screen) {
  const { page, word, picker, day, press, done } = await openGuest(browser, origin, screen);
  const field = page.getByLabel('New primary reminder');
  const understood = text => page.locator('.understood').getByText(text, { exact: true }).waitFor();

  await field.fill('Buy a gift');
  await page.getByRole('button', { name: 'Schedule reminder date, time and repeat' }).click();
  // How much is on a day already is counted on the device.
  assert.equal(await day('2026-12-24').getAttribute('aria-label'), 'Thursday, December 24, 9 things there');
  await press(day('2026-12-28'));
  await understood('Monday');
  assert.equal(await word('Monday').count(), 0, 'a day in words can be typed here');
  await press('nothing else at 9 AM');
  await understood('Monday, 9:00 AM');
  await picker.getByLabel('Another time').fill('noon');
  await picker.getByLabel('Another time').press('Enter');
  await understood('Monday, 12:00 PM');
  assert.equal(await field.inputValue(), 'Buy a gift', 'Enter in the time did not add it yet');
  await press('Any day');
  await page.waitForFunction(() => !document.querySelector('.understood.is-on'));
  await press(day('2026-12-28'));
  await press('Done');
  await page.waitForFunction(() => !document.querySelector('.sched'));
  await page.getByRole('button', { name: 'Add for Monday', exact: true }).click();
  await page.locator('.reminder-card').filter({ hasText: 'Buy a gift' }).getByText('Monday', { exact: true }).waitFor();

  // What was said about it would lie over the times of the next one, so it goes when that calendar opens.
  const said = page.locator('.said-words');
  await said.waitFor();
  await field.fill('Wrap it');
  await page.getByRole('button', { name: 'Schedule reminder date, time and repeat' }).click();
  await picker.getByRole('button', { name: 'Done' }).waitFor();
  assert.equal(await said.count(), 0, `${screen.name}: the last word lies over the calendar`);
  // It lies over the list. With the keyboard one step behind its last button it closes, or the ring would be under it.
  await picker.getByRole('button', { name: 'Done' }).focus();
  await page.keyboard.press('Tab');
  await page.waitForFunction(() => !document.querySelector('.sched'));
  assert.equal(await field.inputValue(), 'Wrap it');
  await done();
}

/** Everything works without a mouse, and the keyboard never gets lost. */
async function withKeyboard(browser, origin, screen) {
  const { page, time, word, shows, closed, says, isSavedAs, onDay, done } = await openGuest(browser, origin, screen);
  const focus = () => page.evaluate(() => {
    const { dataset, ariaLabel, textContent } = document.activeElement;
    return dataset.date ?? ariaLabel ?? textContent.trim();
  });
  const keys = async (...names) => {
    for (const name of names) await page.keyboard.press(name);
  };

  await time('invoice').focus();
  await page.keyboard.press('Enter');
  await word('Choose a date').waitFor();
  assert.equal(await focus(), 'Today');
  await page.keyboard.press('Escape');
  await closed();
  assert.equal(await focus(), 'since yesterday, 5:00 PM', 'Escape brings the keyboard back to where it came from');

  await page.keyboard.press('Enter');
  await word('Choose a date').focus();
  await page.keyboard.press('Enter');
  await onDay('2026-12-22'); // The calendar begins at the day it has.
  // Day by day, week by week and month by month. The page follows, and nothing is chosen by that.
  await keys('ArrowRight', 'ArrowDown');
  assert.equal(await focus(), '2026-12-30');
  await keys('PageDown', 'PageDown');
  await shows('February 2027');
  assert.equal(await focus(), '2027-02-28');
  await keys('ArrowUp', 'PageUp', 'ArrowLeft');
  assert.equal(await focus(), '2027-01-20');
  await isSavedAs('invoice', once('2026-12-22', '17:00'));
  await page.keyboard.press('Enter');
  await isSavedAs('invoice', once('2027-01-20', '17:00'));
  assert.equal(await focus(), '2027-01-20', 'the keyboard stays on the day');
  await page.keyboard.press('Escape');
  await closed();
  await says('Moved to Jan 20');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await isSavedAs('invoice', once('2026-12-22', '17:00'));

  await time('invoice').focus();
  await page.keyboard.press('Enter');
  await word('Choose a date').focus();
  await page.keyboard.press('Enter');
  await onDay('2026-12-22');
  await page.keyboard.press('Escape');
  await closed();
  assert.equal(await focus(), 'since yesterday, 5:00 PM', 'and from the calendar too');

  await page.keyboard.press('Enter');
  await word('Choose a date').waitFor();
  await page.keyboard.press('Tab');
  assert.equal(await focus(), 'Tomorrow');
  await page.keyboard.press('Enter');
  await closed();
  await isSavedAs('invoice', once('2026-12-24', '17:00'));
  assert.equal(await focus(), 'Toggle reminder: Call the dentist', 'the row has gone, so the next one has the keyboard');
  await done();
}
