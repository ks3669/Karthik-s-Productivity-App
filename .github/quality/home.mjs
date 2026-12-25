import assert from 'node:assert/strict';

// "Today" and "Tomorrow" on Home must tell the truth about the day: today in time order with
// the times shown, late reminders marked, "Next at" only for something still ahead, and what has
// no day always there. The one on the start card is not listed again, so the two are read together.
// Each workspace here is a guest with made-up reminders and its own clock.
//
// Jumping that clock leaves it ahead of the browser's own animation clock, so animations that
// start after a jump never end here: a page opened after one stays faded out. The words of the
// lines are there at once, so they are read straight after a jump. Moving between pages does
// animate, so that is done before the first jump, and the next morning gets a workspace of its
// own, started from what the day before left saved.

/** A moment on Wednesday December 23, 2026, or on another day of that month. The device is set to UTC. */
const at = (hour, minute, day = 23) => new Date(Date.UTC(2026, 11, day, hour, minute));
const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
const REMINDERS = 'karthik_playground_reminders_v1';
const NOTES = 'karthik_playground_notes_v1';
const SIZES = [[390, 844], [768, 1024], [1440, 900]];

let made = 0;
/** A made-up reminder, written a few minutes before the page opens so it rings no catch-up alert. */
function reminder(title, schedule = null, extra = {}) {
  made += 1;
  return { id: 'home-' + made, title, tag: 'General', completed: false, createdAt: at(9, 20).getTime(),
    subReminders: [], schedule, ...extra };
}
const once = (date, time = null) => ({ date, time, repeat: 'none' });

/** Saved in an order that is neither by time nor by day, as people really add them. */
const plenty = () => [
  reminder('Water plants', null, { tag: 'Today' }),
  reminder('Someday list'),
  reminder('Call the bank', once(TODAY, '15:00')),
  reminder('Send invoice', once('2026-12-22', '17:00')),
  reminder('Buy milk', once(TODAY)),
  reminder('Already done', once(TODAY, '10:00'), { completed: true, completedAt: at(9, 0).getTime() }),
  reminder('Dentist', once(TOMORROW, '14:30')),
  reminder('Stand-up', once(TODAY, '09:00')),
  reminder('Vitamins', { date: '2026-12-01', time: '08:00', repeat: 'daily' }),
  reminder('Pack bag', once(TOMORROW)),
  reminder('Renew passport', once('2026-12-19')),
  reminder('Team lunch', once(TODAY, '12:30')),
  reminder('Read that book'),
  reminder('Time but no day', { date: null, time: '16:00', repeat: 'none' }),
  // Every Monday since November 2 and never ticked: last due on Monday December 21.
  reminder('Weekly review', { date: '2026-11-02', time: '10:00', repeat: 'weekly' }),
  // Saved today, a Wednesday, but set to repeat on Mondays: it has not come due yet, so Home leaves it out.
  reminder('Monday only', { date: TODAY, time: '08:30', repeat: 'weekly', weeklyDays: [1] })
];

/**
 * More today than the list has room for. They are written just before the page opens at half
 * past six in the evening, so the eight that have passed ring no catch-up alert.
 */
const crowded = () => [11, 12, 13, 14, 15, 16, 17, 18, 19].map(hour =>
  reminder(`At ${hour}`, once(TODAY, `${hour}:00`), { createdAt: at(18, 25).getTime() }));

/** Things that are not reminders at all, and reminders whose schedule cannot be read. */
const damaged = () => [
  null,
  7,
  'Buy milk',
  { id: 'home-no-title', completed: false },
  reminder('Broken schedule', 'tomorrow'),
  reminder('Number for a date', { date: 20261223, time: null, repeat: 'none' }, { tag: 'Today' }),
  reminder('Time that is not a time', { date: TODAY, time: '25:99', repeat: 'none' }),
  reminder('Team lunch', once(TODAY, '12:30'))
];

/** For the doors: one that is urgent and late, one still ahead, and one that is done and does not count. */
const few = () => [
  reminder('Send invoice', once('2026-12-22', '17:00'), { tag: 'Urgent' }),
  reminder('Team lunch', once(TODAY, '12:30')),
  reminder('Already done', once(TODAY, '10:00'), { completed: true, completedAt: at(9, 0).getTime() })
];
const TRIP = 'Weekend trip to the lake with everybody from the old team';
const toTick = (words, isDone) => `<li data-type="taskItem" data-checked="${isDone}"><label><input type="checkbox"` +
  `${isDone ? ' checked="checked"' : ''}><span></span></label><div><p>${words}</p></div></li>`;
/** The garden was changed last, but in the trip something is still to be ticked. */
const twoNotes = () => [
  { id: 'note-garden', title: 'Garden', html: '<p>Plant the bulbs.</p>', createdAt: at(8, 0).getTime(), updatedAt: at(9, 10).getTime() },
  { id: 'note-trip', title: TRIP, createdAt: at(8, 0).getTime(), updatedAt: at(9, 0).getTime(),
    html: `<ul data-type="taskList">${toTick('Warm jacket', true)}${toTick('Charger', false)}</ul>` }
];
/** A round with 12 minutes and 34 seconds left. Every number is another one, so none can stand in for another. */
const runningTimer = () => ({
  durations: { focus: 40, short: 7, long: 20 }, currentMode: 'focus', remainingSeconds: 754, isRunning: true,
  endTime: at(9, 25).getTime() + 754_000, completedFocusSessions: 3, soundEnabled: false, autoStart: false, taskLabel: 'Write the report'
});

/** Runs in the page before the app starts. Saves the made-up things once, as a guest's own. */
function saveAsGuest([key, reminders, others]) {
  try {
    if (localStorage.getItem('home-journey-saved')) return;
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    for (const [name, value] of Object.entries(others)) localStorage.setItem(name, JSON.stringify(value));
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('home-journey-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

async function openWorkspace(browser, origin, reminders, time, others = {}) {
  const errors = [];
  const left = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, reminders, others]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      left.push(url.href);
      return route.abort();
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (/briefing|smart-schedule|diagram|gmail-extract|prettify/.test(url.pathname)) left.push(url.href);
    return route.fulfill({ status: 401, json: {} });
  });
  const page = await context.newPage();
  await page.clock.install({ time });
  await openHome(page, origin);
  return { context, page, errors, left };
}

async function openHome(page, origin) {
  await page.goto(origin + '/#home');
  await page.locator('.days').waitFor();
}

/** What a day shows: each row's title, the text beside it, and whether that text is marked late. */
const read = (page, day) => page.getByRole('list', { name: day, exact: true }).locator('.row-words').evaluateAll(rows =>
  rows.map(row => {
    const due = row.querySelector('.row-when');
    const line = [row.querySelector('.row-title').textContent];
    if (due) line.push(due.textContent, due.classList.contains('is-late') ? 'late' : 'on time');
    return line.join(' | ');
  }));
const today = page => read(page, 'Today');
const tomorrow = page => read(page, 'Tomorrow');
/** The one reminder on the start card, which stands above the list and not in it. */
const onCard = page => page.locator('.do-now-title');
const said = page => page.locator('.day-said');
const row = (page, title) => page.locator('.days .row-words').filter({ hasText: title }).first();
/** A row under Today only. The same title can also stand under Tomorrow, and that must not count. */
const todayRow = (page, title) =>
  page.getByRole('list', { name: 'Today', exact: true }).locator('.row-words').filter({ hasText: title }).first();

/** Waits until the days and everything they sit inside are fully drawn, so a page nobody could see cannot pass. */
const canBeSeen = page => page.waitForFunction(() => {
  let part = document.querySelector('.days');
  if (!part) return false;
  for (; part; part = part.parentElement) {
    const style = getComputedStyle(part);
    if (style.opacity !== '1' || style.visibility !== 'visible' || style.display === 'none') return false;
  }
  return true;
});

const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.locator('.days').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** Waits until this note is open on its page, with the keyboard in its text. */
const writingIn = (page, title) => page.waitForFunction(wanted =>
  document.querySelector('[aria-label="Note title"]')?.value === wanted &&
  document.activeElement?.getAttribute('aria-label') === 'Note body', title);

/** Both days fit the screen and every row keeps both its title and the text behind it in view. */
async function fitsAt(page, width) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    'No sideways scroll at ' + width);
  const problems = await page.locator('.days .row-words').evaluateAll(rows => rows.flatMap(row => {
    const day = row.closest('.day').getBoundingClientRect();
    // The words flow like a sentence, so a long title has a box for each of its lines.
    const label = [...row.querySelector('.row-title').getClientRects()];
    const due = [...row.querySelector('.row-when')?.getClientRects() ?? []];
    const room = row.getBoundingClientRect().width;
    const title = row.textContent;
    const isCut = box => box.left < day.left - 0.5 || box.right > day.right + 0.5;
    const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 6 && b.top < a.bottom - 6;
    const found = [];
    if (room < 60) found.push('title squeezed to ' + Math.round(room) + 'px: ' + title);
    if (label.some(isCut)) found.push('title cut off: ' + title);
    if (due.some(isCut)) found.push('time cut off: ' + title);
    if (due.some(box => label.some(line => over(box, line)))) found.push('time over the title: ' + title);
    return found;
  }));
  assert.deepEqual(problems, [], 'Rows fit at ' + width);
}

/** A full day: order, times, late marks, what has no day, what is next, a tick, and the clock moving on. */
async function aFullDay(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, plenty(), at(9, 25));

  // 9:25 in the morning. Late ones first, oldest first. Then today by time. Then no time, then no day.
  // The oldest late one is on the start card.
  assert.equal(await onCard(page).innerText(), 'Renew passport');
  assert.equal(await page.locator('.do-now-detail').innerText(), 'Since Dec 19');
  assert.deepEqual(await today(page), [
    'Weekly review | since Dec 21 | late',
    'Send invoice | since yesterday | late',
    'Vitamins | since 8:00 AM | late',
    'Stand-up | since 9:00 AM | late',
    'Team lunch | 12:30 PM | on time',
    'Call the bank | 3:00 PM | on time',
    'Water plants',
    'Buy milk',
    'Someday list | any day | on time',
    '2 more for any day'
  ]);
  assert.deepEqual(await tomorrow(page), [
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Pack bag'
  ]);
  assert.equal(await said(page).innerText(), 'Next at 12:30 PM: Team lunch');
  assert.equal(await page.locator('.days').getByText('Already done').count(), 0, 'A finished reminder is not listed');
  assert.equal(await page.locator('.home').getByText('Monday only').count(), 0, 'A repeat that has not come due is not listed');
  await canBeSeen(page);
  console.log('Home: today in time order with times, late marks, what has no day and what is next passed');

  // The late mark is a different colour as well as a word.
  const colours = await page.evaluate(() => ['.days .row-when.is-late', '.days .row-when:not(.is-late)']
    .map(selector => getComputedStyle(document.querySelector(selector)).color));
  assert.notEqual(colours[0], colours[1], 'Late text has its own colour');

  // Phone, tablet and desktop: nothing runs off the side and every row can be reached.
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
    for (const title of ['Weekly review', '2 more for any day', 'Pack bag']) {
      await row(page, title).scrollIntoViewIfNeeded();
      const box = await row(page, title).boundingBox();
      // Compared in whole pixels. Rows sit on fractions of a pixel and the browser scrolls in
      // whole pixels, so a row brought into view can stay a fraction of a pixel over an edge
      // (its bottom at 900.08 in a window of 900, with the wider font of GitHub's machines).
      // Less than one pixel over an edge counts as reached. One pixel or more does not.
      assert(box && Math.ceil(box.x) >= 0 && Math.floor(box.x + box.width) <= width &&
        Math.ceil(box.y) >= 0 && Math.floor(box.y + box.height) <= height,
        `"${title}" can be reached at ${width}`);
    }
    await shot(page, 'home-' + width);
  }
  console.log('Home: both days on phone, tablet and desktop passed');

  // "Today" in Reminders is the same day as on Home.
  await page.goto(origin + '/#reminder');
  await page.getByRole('tab', { name: 'Today' }).click();
  await page.getByLabel('Toggle reminder: Someday list', { exact: true }).waitFor({ state: 'detached' });
  const filtered = await page.getByLabel(/^Toggle reminder: /).evaluateAll(all => all
    .filter(one => !one.closest('.completed-drawer')).map(one => one.getAttribute('aria-label').slice(17)));
  await openHome(page, origin);
  assert.deepEqual(filtered.sort(), [await onCard(page).innerText(), ...(await today(page))
    .filter(line => !line.includes('any day')).map(line => line.split(' | ')[0])].sort(), 'The Today filter lists what Home lists');

  // A tick right on Home: it can be seen, it is saved, the line goes, and "Undo" brings it back to its place.
  const isDone = title => page.evaluate(([key, wanted]) => JSON.parse(localStorage.getItem(key))
    .find(saved => saved && saved.title === wanted).completed, [REMINDERS, title]);
  const before = await today(page);
  await page.locator('.days').getByLabel('Toggle reminder: Water plants', { exact: true }).click();
  const word = page.getByRole('status').filter({ hasText: 'Done: Water plants' });
  await word.waitFor();
  await todayRow(page, 'Water plants').waitFor({ state: 'detached' });
  assert.equal(await isDone('Water plants'), true, 'A tick on Home is saved');
  assert.deepEqual(await today(page), before.filter(line => line !== 'Water plants'), 'Nothing else in the list moves');
  await word.getByRole('button', { name: 'Undo', exact: true }).click();
  await todayRow(page, 'Water plants').waitFor();
  assert.equal(await isDone('Water plants'), false, '"Undo" takes the tick back');
  assert.deepEqual(await today(page), before, 'and brings the line back to its place');
  console.log('Home: a tick right in the list, and "Undo", passed');

  // A row opens its reminder. Ticking it there takes it off Home.
  await row(page, 'Call the bank').click();
  const tick = page.getByLabel('Toggle reminder: Call the bank', { exact: true });
  await tick.waitFor();
  await tick.click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))
    .some(saved => saved && saved.title === 'Call the bank' && saved.completed), REMINDERS);
  await openHome(page, origin);
  assert.equal(await page.locator('.home').getByText('Call the bank').count(), 0, 'A ticked reminder leaves Home');
  assert.equal(await said(page).innerText(), 'Next at 12:30 PM: Team lunch');
  console.log('Home: a row opens its reminder and a ticked reminder leaves the list passed');

  // Home stays open and lunch time passes. Nobody presses refresh.
  await page.clock.fastForward('03:06:00');
  await todayRow(page, 'Team lunch').getByText('since 12:30 PM').waitFor();
  assert.deepEqual((await today(page)).slice(2, 6), [
    'Vitamins | since 8:00 AM | late',
    'Stand-up | since 9:00 AM | late',
    'Team lunch | since 12:30 PM | late',
    'Water plants'
  ]);
  await said(page).getByText('Any time today: Water plants').waitFor();

  // Still open at midnight: today's leftovers become late and tomorrow becomes today.
  // The dentist is under Tomorrow until then, so the check below can only pass once the day has turned.
  assert.equal(await todayRow(page, 'Dentist').count(), 0, 'Before midnight the dentist is not under Today');
  await page.clock.fastForward('11:35:00');
  await todayRow(page, 'Dentist').getByText('2:30 PM').waitFor();
  await todayRow(page, 'Team lunch').getByText('since yesterday').waitFor();
  await said(page).getByText('Next at 8:00 AM: Vitamins').waitFor();
  console.log('Home updating by itself when a time passes and at midnight passed');

  // What this day leaves saved on the device is what the next morning starts from.
  const saved = JSON.parse(await page.evaluate(key => localStorage.getItem(key), REMINDERS));
  return { context, errors, left, saved };
}

/** The next morning, opened afresh. Only the three newest late ones are named and the rest are counted. */
async function theNextMorning(browser, origin, saved) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, saved, at(7, 30, 24));
  assert.equal(await onCard(page).innerText(), 'Renew passport');
  assert.deepEqual(await today(page), [
    'Stand-up | since yesterday | late',
    'Team lunch | since yesterday | late',
    'Buy milk | since yesterday | late',
    '2 more from before',
    'Vitamins | 8:00 AM | on time',
    'Dentist | 2:30 PM | on time',
    'Water plants',
    'Pack bag',
    'Someday list | any day | on time',
    '2 more for any day'
  ]);
  assert.deepEqual(await tomorrow(page), ['Vitamins | 8:00 AM | on time']);
  assert.equal(await said(page).innerText(), 'Next at 8:00 AM: Vitamins');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
  }
  await shot(page, 'home-next-morning');
  console.log('Home the next morning: late from earlier days, counted and in order passed');

  return { context, errors, left };
}

/** A day with more reminders than the list has room for: the one still ahead is not the one left out. */
async function aCrowdedDay(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, crowded(), at(18, 30));
  const rows = [await onCard(page).innerText(), ...await today(page)];
  assert.equal(rows.length, 9, 'Eight reminders, one of them on the card, and the count of the rest');
  assert.deepEqual([rows[0], ...rows.slice(-3)], [
    'At 11',
    'At 17 | since 5:00 PM | late',
    'At 19 | 7:00 PM | on time',
    '1 more today'
  ]);
  assert.equal(await said(page).innerText(), 'Next at 7:00 PM: At 19');
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
    await todayRow(page, 'At 19').scrollIntoViewIfNeeded();
    const box = await todayRow(page, 'At 19').boundingBox();
    assert(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height,
      `"At 19" can be reached at ${width}`);
  }
  await shot(page, 'home-crowded');
  console.log('Home on a crowded day: the reminder still ahead stays in the list passed');
  return { context, errors, left };
}

/** Saved reminders that are damaged do not take the days away, and the good ones still show. */
async function withDamagedReminders(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, damaged(), at(9, 25));
  // The start card has what comes first, as on every other day.
  assert.equal(await onCard(page).innerText(), 'Team lunch');
  assert.deepEqual(await today(page), [
    'Number for a date',
    'Time that is not a time',
    'Broken schedule | any day | on time'
  ]);
  // The card says when it is, so no sentence says it a second time.
  assert.equal(await said(page).count(), 0);
  await canBeSeen(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await fitsAt(page, width);
  }
  console.log('Home with damaged reminders passed');
  return { context, errors, left };
}

/** The three doors: what is true behind each one, that they lead there, and that they fit on every screen. */
async function theDoors(browser, origin) {
  const { context, page, errors, left } = await openWorkspace(browser, origin, few(), at(9, 25), {
    [NOTES]: twoNotes(),
    karthik_playground_pomodoro_v1: runningTimer(),
    karthik_playground_pomo_history_v1: { '2026-12-22': { minutes: 95, sessions: 4 }, [TODAY]: { minutes: 35, sessions: 1 } }
  });
  const says = () => page.locator('.door').evaluateAll(all => all.map(one =>
    ['.door-name', '.door-words'].map(part => one.querySelector(part).textContent).join(' | ')));
  // The sidebar has buttons with the same words.
  const door = name => page.locator('.doors').getByRole('button', { name });
  const timeLeft = page.locator('.door[data-target="pomodoro"] .door-words');

  const [reminders, note, timer] = await says();
  assert.deepEqual([reminders, note], ['All reminders | 2 open', TRIP + ' | Next: Charger']);
  assert.match(timer, /^Focus Timer \| 12:[23]\d left$/);
  await page.waitForFunction(before => document.querySelector('.door[data-target="pomodoro"] .door-words').textContent !== before,
    await timeLeft.innerText());
  assert.match(await timeLeft.innerText(), /^12:[23]\d left$/, 'The time on the door goes on by itself');

  await canBeSeen(page);
  for (const [width, height] of [[320, 640], ...SIZES, [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No sideways scroll at ' + width);
    const boxes = await page.locator('.door').evaluateAll(all => all.map(one => {
      const box = part => { const { left, right, top, bottom } = part.getBoundingClientRect(); return { left, right, top, bottom }; };
      return { ...box(one), picture: box(one.querySelector('i')), words: ['.door-name', '.door-words'].map(part => box(one.querySelector(part))) };
    }));
    const where = `at ${width}: ${JSON.stringify(boxes)}`;
    assert(boxes.every(one => one.bottom - one.top >= 44 && one.left >= 0 && one.right <= width), 'Every door is big enough and on the screen ' + where);
    assert(boxes.every(({ words: [name, about], ...one }) => [name, about].every(line => line.left >= one.picture.right && line.right <= one.right &&
      line.top >= one.top && line.bottom <= one.bottom && line.bottom - line.top < 30) && about.top >= name.bottom - 1),
      'The name and its line stand beside the picture, each on one line ' + where);
    const [first, second, third] = boxes;
    if (width < 700) assert(second.top >= first.bottom - 1 && third.top >= second.bottom - 1, 'On a phone they stand one below the other ' + where);
    else assert(first.top === second.top && second.top === third.top && second.left >= first.right && third.left >= second.right, 'They stand side by side ' + where);

    // "Urgent" on the start card stands behind the time, or below it. There it begins where the time begins.
    const [time, urgent] = await page.locator('.do-now-detail > *').evaluateAll(parts => parts.map(part => part.getBoundingClientRect().toJSON()));
    assert(urgent.left >= time.right || urgent.top >= time.bottom - 1 && Math.abs(urgent.left - time.left) < 1, `"Urgent" stands in line at ${width}`);
    // The same for the days it can move to: a word that wraps begins under the first word.
    const words = await page.locator('.start-move > *').evaluateAll(parts => parts.map(part => {
      const range = document.createRange();
      range.selectNodeContents(part);
      return range.getBoundingClientRect().toJSON();
    }));
    assert(words.every((word, i) => i === 0 || word.left >= words[i - 1].right || Math.abs(word.left - words[0].left) < 1),
      `The days stand in line at ${width}: ${words.map(word => Math.round(word.left)).join(', ')}`);
    await shot(page, 'home-doors-' + width);
  }
  console.log('Home: what the three doors say, and their place from phone to wide screen passed');

  await door(/^All reminders/).click();
  await page.getByLabel('Toggle reminder: Team lunch', { exact: true }).waitFor();
  await page.goBack();
  // With the keyboard: the door of a note opens exactly this one, although another one was changed later. What was
  // next in it is ticked right there.
  await door(/^Notes: Weekend trip/).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: TRIP, exact: true }).waitFor();
  await page.getByLabel('Note contents', { exact: true }).getByRole('checkbox').last().click();
  await page.waitForFunction(key => !JSON.parse(localStorage.getItem(key)).find(({ id }) => id === 'note-trip').html.includes('data-checked="false"'), NOTES);
  await page.goBack();
  // Now nothing is left to tick, so the same note opens ready to write in.
  await door(TRIP + ' Carry on writing').click();
  await writingIn(page, TRIP);
  await page.goBack();
  await door(/^Notes: Weekend trip/).waitFor();
  // Another tab deletes it, and the door is pressed before the news of that has come. It leads to the list then, and
  // never to an empty page.
  await page.evaluate(() => {
    const tell = window.dispatchEvent;
    window.dispatchEvent = event => event.type === 'playground:notes-updated' || tell.call(window, event);
  });
  const other = await context.newPage();
  await other.goto(origin + '/#notes');
  await other.getByRole('button', { name: 'Delete note: ' + TRIP, exact: true }).press('Enter');
  await other.waitForFunction(key => JSON.parse(localStorage.getItem(key)).length === 1, NOTES);
  // The copy in localStorage is there at once. The tab stays open until the database has it too.
  await other.waitForFunction(() => !localStorage.getItem('karthik_pg_pending_idb_v1'));
  await other.close();
  await door(/^Notes: Weekend trip/).click();
  await page.getByRole('list', { name: 'Saved notes', exact: true }).waitFor();
  assert.deepEqual(await page.locator('.note-library-card .row-title').allInnerTexts(), ['Garden'], 'The list shows what is still there');
  await page.goBack();
  await door('Garden Carry on writing').waitFor();
  await door(/^Focus Timer/).click();
  await page.getByRole('timer').getByText(/^1[12]:\d\d$/).waitFor();
  await page.goBack();

  // The round ends while Home is open: its 40 minutes come to the 35 of this morning, and nothing of yesterday.
  await timeLeft.waitFor();
  await page.clock.fastForward('13:00');
  await timeLeft.getByText('75 minutes today', { exact: true }).waitFor();
  console.log('Home: each door leads to its page, and says when a round is done passed');
  return { context, errors, left };
}

/** What the white line finds says its day like a person. A note started there opens, and what is written is saved. */
async function aStartedNote(browser, origin) {
  const late = reminder('Send the December invoice', once('2026-12-22', '17:00'),
    { tag: 'Urgent', subReminders: [{ id: 'number', title: 'Look up the invoice number', completed: false }] });
  const { context, page, errors, left } = await openWorkspace(browser, origin, [late, ...few()], at(9, 25));
  const field = page.getByRole('searchbox', { name: 'Search notes and reminders, or add one', exact: true });
  await field.fill('invoice');
  const found = page.locator('.universal-result-btn', { hasText: 'Send the December invoice' });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const parts = await found.locator('.found-title, small').evaluateAll(all => all.map(part => {
      const { left, top, bottom } = part.getBoundingClientRect();
      return { words: part.innerText, isWhole: part.scrollWidth <= part.clientWidth, left, top, bottom };
    }));
    assert.deepEqual(parts.map(({ words }) => words), ['Send the December invoice', 'Yesterday, 5:00 PM, Urgent', 'Step: Look up the invoice number']);
    // On a phone the time goes right below the title, so that this can be read, and the step right below the time.
    const [title, when, step] = parts;
    const isBelow = (one, other) => one.left === other.left && Math.abs(one.top - other.bottom) < 4;
    assert(parts.every(part => part.isWhole) && (width < 700 ? isBelow(when, title) && isBelow(step, when) : when.left > title.left && isBelow(step, title)),
      `At ${width}: ${JSON.stringify(parts)}`);
    // Enter does the first line, and this one is called that. The letters of a phone cover the lower half of the page.
    const [first] = await page.locator('.universal-result-btn').evaluateAll(all => all.map(line =>
      ({ words: line.innerText, isLit: line.classList.contains('is-active'), bottom: line.getBoundingClientRect().bottom })));
    assert(first.isLit && first.words.startsWith('Send the December invoice') && first.bottom < 844 / 2, `At ${width}: ${JSON.stringify(first)}`);
    await shot(page, 'home-found-' + width);
  }
  const offer = page.getByRole('button', { name: 'Start a note: Lunch with the plumber', exact: true });
  await field.fill('lunch  with the plumber');
  await offer.waitFor();
  // The two that were found only have one of these words each, so they come after what was typed. The note is always last.
  assert.deepEqual(await page.locator('.universal-result-btn .found-title').allInnerTexts(),
    ['Remind me: Lunch with the plumber', 'Send the December invoice', 'Team lunch', 'Start a note: Lunch with the plumber']);
  for (const [width, height] of [[320, 640], ...SIZES]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No sideways scroll at ' + width);
    await offer.scrollIntoViewIfNeeded();
    const box = await offer.boundingBox();
    assert(box.height >= 32 && box.x >= 0 && box.x + box.width <= width && Math.floor(box.y + box.height) <= height, `The line can be reached at ${width}`);
    await shot(page, 'home-write-' + width);
  }
  // One step up from the first line is the last one.
  await field.press('ArrowUp');
  await field.press('Enter');
  await writingIn(page, 'Lunch with the plumber');
  await page.keyboard.type('Ask about the tap.');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))[0].html.includes('Ask about the tap.'), NOTES);
  const saved = await page.evaluate(keys => keys.map(key => JSON.parse(localStorage.getItem(key)).map(({ title }) => title)), [NOTES, REMINDERS]);
  assert.deepEqual(saved, [['Lunch with the plumber'], [late, ...few()].map(({ title }) => title)], 'It is one note, and no reminder');
  await page.goBack();
  await page.locator('.doors').getByRole('button', { name: 'Lunch with the plumber Carry on writing' }).waitFor();
  assert.equal(await field.inputValue(), '', 'The field is empty again');
  console.log('Home: a note started in the field below the greeting passed');
  return { context, errors, left };
}

/** One sees why something was found, also on a small phone and with large letters: the found word is in sight below the title. */
async function theFoundWord(browser, origin) {
  const trip = { id: 'trip', title: 'Weekend', createdAt: 1, updatedAt: 1, html:
    '<p>We take the early train on Saturday. If the weather turns bad before noon we visit the museum with Anna, and the lake on Sunday.</p>' };
  const plan = reminder('Plan the trip', null,
    { subReminders: [{ id: 'ask', title: 'Ask Anna on the phone when she last went to the museum', completed: false }] });
  const { context, page, errors, left } = await openWorkspace(browser, origin, [plan], at(9, 25), { [NOTES]: [trip] });
  await page.getByRole('searchbox', { name: 'Search notes and reminders, or add one', exact: true }).fill('museum');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const size of [100, 200]) {
      await page.evaluate(percent => { document.documentElement.style.fontSize = percent + '%'; }, size);
      // When the window has just changed, the page still arranges itself. What counts is how it comes to rest.
      await page.locator('.found-below').first().evaluate(line => new Promise(rests => {
        const look = was => {
          const { left, right, top } = line.getBoundingClientRect();
          const now = [left, right, top].join();
          return now === was ? rests() : setTimeout(look, 60, now);
        };
        look();
      }));
      const lines = await page.locator('.found-below').evaluateAll(all => all.map(line => {
        const [word, box] = [line.querySelector('mark'), line].map(part => part.getBoundingClientRect());
        // The "…" at the end of the last row takes the place of a letter or two.
        const { fontSize, lineHeight } = getComputedStyle(line);
        const dots = box.bottom - word.bottom < word.height / 2 ? parseFloat(fontSize) : 0;
        return { words: line.innerText, isSeen: word.right <= box.right - dots && word.bottom <= box.bottom + 1, rows: Math.round(box.height / parseFloat(lineHeight)) };
      }));
      assert(lines.length === 2 && lines.every(({ isSeen, rows }) => isSeen && rows <= size / 100), `At ${width} and ${size} %: ${JSON.stringify(lines)}`);
      await shot(page, `home-found-word-${width}-${size}`);
    }
  }
  console.log('Home: the found word is in sight below the title passed');
  return { context, errors, left };
}

/** What somebody types is what is saved, "Undo" gives it back, and what is too long for a reminder becomes a note. */
async function theTypedWords(browser, origin) {
  const long = 'Ask the landlord about the heating, the window and the door. '.repeat(5).trim();
  const late = reminder('Write to the family about the summer, the tickets and the house. '.repeat(5).trim(), once('2026-12-22', '17:00'));
  const { context, page, errors, left } = await openWorkspace(browser, origin, [late, ...few()], at(9, 25));
  await onCard(page).filter({ hasText: 'Write to the family' }).waitFor();
  for (const [width, height] of [[320, 640], ...SIZES]) {
    await page.setViewportSize({ width, height });
    // A very long title leaves the button of the card in sight. The page needs a moment to arrange itself.
    await page.waitForFunction(() =>
      document.querySelector('.start-acts > .btn-primary').getBoundingClientRect().bottom < innerHeight - 64);
  }
  await shot(page, 'home-long-title');
  const field = page.getByRole('searchbox', { name: 'Search notes and reminders, or add one', exact: true });
  const titles = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).map(({ title }) => title), REMINDERS);
  const before = await titles();
  for (const [words, title = words] of [
    ['7 eggs'], ['Read https://www.youtube.com/watch?v=abc123'], ['Ask the ER nurse: is it done?'], ['Sun cream for Mia'], [long],
    ['2 tickets for Mia tomorrow at 3pm', '2 tickets for Mia']
  ]) {
    await field.fill(words);
    await page.getByRole('button', { name: `Remind me: ${title}` }).waitFor();
    await field.press('Enter');
    await page.waitForFunction(() => document.querySelector('.universal-search-input').value === '');
    assert.deepEqual(await titles(), [title, ...before], `"${words}" is saved as it was typed`);
    await page.locator('.said').getByRole('button', { name: 'Undo', exact: true }).click();
    await page.waitForFunction(typed => document.querySelector('.universal-search-input').value === typed, words);
    assert.deepEqual(await titles(), before, '"Undo" takes it away again');
  }
  await field.fill(long.repeat(2));
  const first = page.locator('.universal-result-btn').first();
  assert.match(await first.innerText(), /^Start a note: Ask the landlord/);
  assert.equal(await page.getByRole('button', { name: /^Remind me: / }).count(), 0, 'Only a note has room for all of it');
  await field.press('Enter');
  await writingIn(page, 'Ask the landlord about the heating, the window and the door. Ask the landlord…');
  const [note] = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), NOTES);
  assert.equal(note.html, `<p>${long.repeat(2)}</p>`, 'Every letter is in the note');

  // The field on the Reminders page takes nothing of a paste that is too long, and leads to the note as well.
  await page.goto(origin + '/#reminder');
  const line = page.getByRole('textbox', { name: 'New primary reminder', exact: true });
  await line.fill('Read this');
  await line.fill('Read this ' + long.repeat(2));
  assert.equal(await line.inputValue(), 'Read this');
  await shot(page, 'home-too-long');
  await page.getByRole('button', { name: 'Start a note', exact: true }).click();
  await writingIn(page, 'Read this Ask the landlord about the heating, the window and the door. Ask the…');
  console.log('Home: typed words stay as they were typed, and nothing is cut, passed');
  return { context, errors, left };
}

export async function checkHome(browser, origin) {
  const run = async (name, check) => {
    try {
      const { context, errors, left, saved } = await check();
      await context.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(left, [], 'Home sent nothing off this device');
      return saved;
    } catch (error) {
      error.message = `Home, ${name}: ${error.message}`;
      throw error;
    }
  };
  const saved = await run('a full day', () => aFullDay(browser, origin));
  await run('the next morning', () => theNextMorning(browser, origin, saved));
  await run('a crowded day', () => aCrowdedDay(browser, origin));
  await run('damaged reminders', () => withDamagedReminders(browser, origin));
  await run('the doors', () => theDoors(browser, origin));
  await run('a started note', () => aStartedNote(browser, origin));
  await run('the found word', () => theFoundWord(browser, origin));
  await run('typed words', () => theTypedWords(browser, origin));
}
