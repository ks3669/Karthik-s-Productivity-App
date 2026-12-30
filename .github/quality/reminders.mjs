import assert from 'node:assert/strict';

// What is easily lost on a calm page. In a long list a new reminder, a finished one and the Recycle Bin
// can still be reached, and a chosen group can be done from the calendar too. On a phone nothing in the
// line to add moves away from the finger, and "Urgent" stays on until somebody turns it off. On two
// pages side by side nothing jumps from one to the other. A late one says since when, with its time, and
// all of it can be read on the narrowest phone. The workspace is a guest with made-up reminders and its
// own clock.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
const REMINDERS = 'karthik_playground_reminders_v1';

/** Written just before the page opens, so it rings no catch-up alert. */
const open = (title, date = null, more = {}) => ({
  id: `page-${title}`, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [],
  schedule: date && { date, time: null, repeat: 'none' }, ...more
});
const SAVED = [
  open('Pay the electricity bill', '2026-12-23', { tag: 'Urgent' }),
  open('Pay the phone bill', '2026-12-24'),
  open('Pay the water bill'),
  open('Send the signed papers for the new apartment'),
  ...Array.from({ length: 40 }, (_, i) => open(`Read chapter ${i + 1}`, '2026-12-23')),
  open('Morning walk', '2026-12-23', { completed: true, completedAt: NOW.getTime() - 600_000 })
];

/** For two pages: nothing is planned for later yet. */
const FEW = [
  open('Finish the slides', '2026-12-23', { category: 'work' }),
  open('Buy milk', '2026-12-23', { category: 'errands' }),
  open('Water the plants', '2026-12-23', { category: 'home' }),
  open('Call mom')
];

/** All of them late but the last. The long ones have more behind their words than fits into one line of a phone. */
const once = (date, time) => ({ date, time, repeat: 'none' });
const weekly = (date, time, weeklyDays) => ({ date, time, repeat: 'weekly', weeklyDays });
const LONG = 'Call the insurance about the water damage in the kitchen and ask what they still need from us';
const LATE = [
  open('Send the invoice', null, { schedule: once('2026-12-22', '17:00'), postponeCount: 2, category: 'finance', tag: 'Urgent' }),
  open(LONG, null, { schedule: once('2026-12-01', '08:00') }),
  open('Water the plants', null, { schedule: weekly('2026-12-21', '08:00', [1, 2, 4, 5]) }),
  open('Send the parcel', null, { schedule: once('2025-12-31', '22:30'), category: 'errands' }),
  open('Take the pills', null, { schedule: once('2026-12-23', '08:00') }),
  open('Go for a run', null, { schedule: weekly('2026-12-23', '15:00', [1, 2, 3, 4, 5, 6]) })
];

/** Runs in the page before the app starts. */
function saveAsGuest([key, reminders]) {
  try {
    localStorage.setItem(key, JSON.stringify(reminders));
    localStorage.setItem('karthik_playground_notes_v1', '[]');
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
  } catch {
    // A blank page has no storage to save to.
  }
}

export async function checkReminders(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([longList, lineToAdd, twoPages, lateOnes, wordsToChange, keyboardGoesAlong, typedSteps].map(walk => walk(browser, origin)));
  console.log('Reminders: what is new, done, deleted or done together can be reached, the line to add stays calm, nothing jumps on two pages, a late one says its time passed, the keyboard goes along, and a typed step is never lost');
}

/** In the plain list the filters wait behind "…". */
export async function openFilters(page) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.locator('.menu').getByRole('button', { name: 'Filter and sort' }).click();
  await page.getByRole('tab', { name: 'Urgent', exact: true }).waitFor();
}

async function openGuest(browser, origin, screen, saved = SAVED) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', reducedMotion: 'reduce', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(saveAsGuest, [REMINDERS, saved]);
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    errors.push(`Left the page: ${url.href}`);
    return route.abort();
  });
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(origin + '/#reminder');
  const field = page.getByLabel('New primary reminder');
  await field.waitFor();
  return {
    page, field,
    press: (name, options) => page.getByRole('button', { name, exact: true, ...options }).click(),
    row: title => page.locator('.reminder-card:not(.ghost)').filter({ has: page.locator('.row-title').getByText(title, { exact: true }) }),
    async done() {
      assert.deepEqual(errors, [], 'No page error, and no request left the test server');
      await context.close();
    }
  };
}

async function longList(browser, origin) {
  const { page, field, press, row, done } = await openGuest(browser, origin, { viewport: { width: 1280, height: 720 } });
  const isInSight = title => row(title).evaluate(one => {
    const { top, bottom } = one.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight;
  });
  /** The page glides there, so this waits until the row has come into sight. */
  const comesIntoSight = async title => {
    for (let i = 0; i < 60 && !(await isInSight(title)); i += 1) await page.waitForTimeout(50);
    return isInSight(title);
  };
  const offered = page.locator('.said').getByRole('button', { name: 'Show it' });

  await field.fill('Call grandpa');
  await field.press('Enter');
  await offered.waitFor();
  assert.equal(await isInSight('Call grandpa'), false, 'Any day is far below a long today');
  await offered.click();
  await page.locator('.just-found').filter({ hasText: 'Call grandpa' }).waitFor();
  assert.equal(await comesIntoSight('Call grandpa'), true, '“Show it” leads to the new one');

  await field.fill('Read chapter 41 today');
  await field.press('Enter');
  await page.locator('.said-words').getByText('Added for today', { exact: true }).waitFor();
  await field.fill('pay the phone bill');
  await field.press('Enter');
  await page.locator('.said-words').getByText('Kept existing “Pay the phone bill” (Tomorrow)', { exact: true }).waitFor();
  await offered.waitFor();

  // One that is done is found too, and is not offered to be added again.
  const search = page.getByLabel('Search reminders');
  await search.fill('morning walk');
  await row('Morning walk').waitFor();
  assert.equal(await page.locator('.rem-empty').count(), 0, 'Nobody says that there is no morning walk');
  await search.fill('');
  await openFilters(page);
  await page.getByRole('tab', { name: 'Urgent' }).click();
  await search.fill('grandpa');
  await press('Look everywhere');
  await row('Call grandpa').waitFor();
  await search.fill('');

  await page.locator('.rem-together').getByRole('button', { name: /Bank & Bills/ }).click();
  await page.getByLabel('Reminders layout').getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.locator('.rem-calendar').getByRole('button', { name: 'Do these now' }).click();
  await page.getByRole('dialog').getByText('Pay the electricity bill', { exact: true }).waitFor();
  // The sprint takes no answer in its first moment, so that a double tap does not answer twice.
  await page.waitForTimeout(450);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  await press('More');
  await page.locator('.menu').getByRole('button', { name: /^Recycle Bin/ }).click();
  await page.getByRole('heading', { name: 'Recycle Bin' }).waitFor();
  await done();
}

async function lineToAdd(browser, origin) {
  const { page, field, press, done } = await openGuest(browser, origin, { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const line = page.locator('.reminder-composer');
  const places = () => line.evaluate(box => {
    const { left, top } = box.getBoundingClientRect();
    return ['Dictate reminder by voice', 'Schedule reminder date, time and repeat'].map(name => {
      const at = box.querySelector(`[aria-label="${name}"]`).getBoundingClientRect();
      return [Math.round(at.left - left), Math.round(at.top - top)];
    });
  });
  const before = await places();

  await field.fill('Send the parcel tomorrow 3pm');
  await line.getByText('Add for tomorrow, 3 PM', { exact: true }).waitFor();
  assert.deepEqual(await places(), before, 'The microphone and the calendar stay where they are');
  assert.deepEqual(await line.evaluate(box => {
    const { left, right, bottom } = box.getBoundingClientRect();
    return [...box.querySelectorAll('button')].filter(part => part.offsetParent && !part.closest('.unfold'))
      .filter(part => { const at = part.getBoundingClientRect(); return at.left < left || at.right > right || at.bottom > bottom || part.scrollWidth > part.clientWidth + 1; })
      .map(part => part.textContent || part.ariaLabel);
  }), [], 'Everything in the line has its room');

  await press('Priority: General');
  await page.locator('.menu').getByRole('button', { name: 'Urgent' }).click();
  await press('Add for tomorrow, 3 PM');
  await line.getByRole('button', { name: /^Urgent stays on/ }).waitFor();
  await field.fill('Buy stamps');
  await press('Add');
  await line.getByRole('button', { name: /^Urgent stays on/ }).click();
  await field.fill('Take a photo');
  await press('Add');
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))[0].title === 'Take a photo', REMINDERS);
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).slice(0, 3).map(one => `${one.title}: ${one.tag}`), REMINDERS);
  assert.deepEqual(saved, ['Take a photo: General', 'Buy stamps: Urgent', 'Send the parcel: Urgent']);

  // This changes one that was saved before. A phone cuts long words, but never the day and time it has now.
  await field.fill('Send the signed papers for the new apartment tomorrow 5pm');
  await press('Add for tomorrow, 5 PM');
  await page.locator('.said-words').getByText(/^Updated/).waitFor();
  assert.equal(await page.locator('.said-words').evaluate(line => {
    const words = line.firstChild;
    const time = document.createRange();
    time.setStart(words, words.data.indexOf('5:00'));
    time.setEnd(words, words.data.indexOf('5:00') + 7);
    return time.getBoundingClientRect().bottom <= line.getBoundingClientRect().bottom;
  }), true, 'The new day and time can be read');
  await done();
}

async function twoPages(browser, origin) {
  const { page, field, press, done } = await openGuest(browser, origin, { viewport: { width: 1920, height: 1080 }, reducedMotion: 'no-preference' }, FEW);
  await press('Split screen');
  await page.locator('.reminders > .rows.on-right').waitFor({ state: 'attached' });
  // Written down when it begins, because on a slow machine it can be over before one can look.
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    window.moves = [];
    Element.prototype.animate = function (steps, options) {
      if (this.matches('.reminders > .rows > *')) {
        window.moves.push([(this.querySelector('h2, .row-title') ?? this).textContent, this.matches('.ghost') ? 'leaves' : steps.opacity ? 'appears' : 'slides']);
      }
      return animate.call(this, steps, options);
    };
  });
  /** Where every line belongs: on which page and how far down, also while it is still on its way. */
  const places = () => page.locator('.reminders > .rows').evaluateAll(lists => lists.flatMap((list, at) =>
    [...list.children].filter(line => !line.matches('.ghost')).map(line => [(line.querySelector('h2, .row-title') ?? line).textContent, { side: at ? 'right' : 'left', top: line.offsetTop }])));
  const right = async () => (await places()).filter(([, { side }]) => side === 'right').map(([name]) => name);
  /** Whatever stands elsewhere now has to have gone there softly. */
  const nothingJumps = async (what, act, isDone) => {
    await page.waitForFunction(() => !document.getAnimations().some(one => one.id === 'settle'));
    const before = new Map(await places());
    await page.evaluate(() => { window.moves = []; });
    await act();
    await isDone.waitFor();
    const after = new Map(await places());
    const moves = await page.evaluate(() => window.moves);
    for (const name of new Set([...before.keys(), ...after.keys()])) {
      const was = before.get(name), is = after.get(name);
      const how = moves.filter(([one]) => one === name).map(([, way]) => way).sort().join(' and ');
      const soft = !was ? ['appears'] : !is ? ['leaves'] : was.side !== is.side ? ['appears and leaves'] : was.top !== is.top ? ['slides', 'appears and leaves'] : [how];
      assert(soft.includes(how), `${what}: “${name}” ${how || 'jumps'}, but ${soft.join(' or ')} would be soft`);
    }
  };
  const heading = name => page.locator('.reminders > .rows > .grp:not(.ghost)').getByText(name, { exact: true });
  const fold = () => page.locator('.reminders').evaluate(one => getComputedStyle(one, '::after').opacity);

  assert.deepEqual(await right(), [], 'Nothing comes later yet');
  assert.equal(await fold(), '0', 'There is no fold next to an empty page');
  await field.fill('Book the train friday');
  await nothingJumps('The first one for later', () => press('Add for Friday'), heading('You can forget these for now'));
  assert.deepEqual(await right(), ['You can forget these for now', 'Book the train']);

  await press('Sort');
  await nothingJumps('By category', () => press('All, by category'), heading('Work'));
  assert((await right()).includes('Call mom'), 'One without a category goes from the left page to the right one');
  await press('Sort: By category');
  await nothingJumps('By day again', () => page.locator('.menu').getByRole('button', { name: /^All, by day/ }).click(), heading('Today'));
  const search = page.getByLabel('Search reminders');
  await nothingJumps('A search that finds nothing', () => search.fill('zebra'), page.getByText('No reminder with “zebra” yet.', { exact: true }));
  await nothingJumps('The search is over', () => search.fill(''), heading('Today'));
  await nothingJumps('The last one for later is done', () => page.getByLabel('Toggle reminder: Book the train').click(), page.locator('.reminders > .rows.on-right:not(:has(> :not(.ghost)))'));
  await done();
}

async function lateOnes(browser, origin) {
  for (const width of [320, 375, 1280]) {
    const isPhone = width < 700;
    const screen = { viewport: { width, height: 800 }, ...(isPhone && { hasTouch: true, isMobile: true }) };
    const { page, row, done } = await openGuest(browser, origin, screen, LATE);
    const when = title => row(title).locator('button.row-when');
    const says = Object.fromEntries(await Promise.all(LATE.map(async ({ title }) => [title, await when(title).innerText()])));
    assert.deepEqual(says, {
      'Send the invoice': 'since yesterday, 5:00 PM',
      [LONG]: 'since Dec 1, 8:00 AM',
      'Water the plants': 'since yesterday, 8:00 AM, every Mon, Tue, Thu, Fri',
      'Send the parcel': 'since Dec 31, 2025, 10:30 PM',
      'Take the pills': 'since 8:00 AM',
      'Go for a run': '3:00 PM, every Mon, Tue, Wed, Thu, Fri, Sat'
    }, `${width}: a late one says since when`);

    // Nothing is cut, runs over the edge or lies over something else in its row.
    assert.deepEqual(await page.locator('.reminder-card:not(.ghost)').evaluateAll(cards => cards.flatMap(card => {
      const name = card.querySelector('.row-title').textContent;
      const line = card.querySelector('.row-line').getBoundingClientRect();
      const boxes = [...card.querySelectorAll('.row-title, .row-when, .tag, .row-more .icon-btn')].flatMap(part =>
        [...part.getClientRects()].map(box => ({ part, box, says: part.textContent || 'the three dots' })));
      return [
        ...boxes.filter(({ part, box }) => part.closest('.row-info > :not(.row-more)') && (box.left < line.left || box.right > line.right + 0.5))
          .map(one => `${name}: “${one.says}” runs over the edge`),
        ...boxes.flatMap((one, i) => boxes.slice(i + 1).filter(other => other.part !== one.part &&
          Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left) > 1 &&
          Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top) > 2)
          .map(other => `${name}: “${one.says}” lies over “${other.says}”`))
      ];
    })), [], `${width}: everything in a row has its room`);

    // A thin line says that a press shows more: under a late one always for a finger, for a mouse when it is on the row.
    const line = title => when(title).evaluate(words => getComputedStyle(words).textDecorationColor);
    const isSeen = async title => !/^(transparent|rgba\(.*, 0\))$/.test(await line(title));
    assert.equal(await isSeen('Send the invoice'), isPhone, `${width}: the line under the words at rest`);
    assert.equal(await isSeen('Go for a run'), false, `${width}: one that is not late has no line at rest, so the list stays calm`);
    if (!isPhone) {
      await when('Send the invoice').hover();
      assert.equal(await isSeen('Send the invoice'), true, 'The mouse on the row brings the line');
    }

    // How often it was moved is not in the list. It is one press away, and a screen reader hears it with the words.
    assert.equal(await page.locator('.reminders').getByText(/moved \d/).count(), 0, `${width}: nothing is counted in the list`);
    const words = page.getByRole('button', { name: 'since yesterday, 5:00 PM', exact: true, description: 'Moved 2 times so far. Press to change', expanded: false });
    await words.click();
    await row('Send the invoice').getByText('moved 2 times so far', { exact: true }).waitFor();
    assert.equal(await when('Send the invoice').getAttribute('aria-expanded'), 'true');
    await done();
  }
}

/** An iPhone zooms the whole page in when somebody writes in letters below 16 px. */
async function wordsToChange(browser, origin) {
  const { page, done } = await openGuest(browser, origin, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    [open('Pack for the trip', '2026-12-23', { subReminders: [{ id: 'step', title: 'Find the passport', completed: false }] })]);
  for (const words of ['Pack for the trip', 'Find the passport']) {
    await page.locator('.row-title').getByText(words, { exact: true }).tap();
    const size = await page.locator('.row-title.is-edited').evaluate(one => parseFloat(getComputedStyle(one).fontSize));
    assert.ok(size >= 16, `${words}: letters of ${size} px`);
    await page.keyboard.press('Escape');
    await page.locator('.row-title.is-edited').waitFor({ state: 'detached' });
  }
  await done();
}

/**
 * What opens in place gets the keyboard at once, also with reduced motion, and gives it back when it closes.
 * Nobody comes into a closed part with it.
 */
async function keyboardGoesAlong(browser, origin) {
  for (const reducedMotion of ['reduce', 'no-preference']) {
    const { page, done } = await openGuest(browser, origin, { viewport: { width: 1280, height: 720 }, reducedMotion }, FEW);
    const button = name => page.getByRole('button', { name, exact: true });
    const hasKeyboard = async (part, what) => {
      const has = () => part.evaluate(one => one === document.activeElement);
      for (let i = 0; i < 40 && !(await has()); i += 1) await page.waitForTimeout(50);
      assert.ok(await has(), `${reducedMotion}: the keyboard is on ${what}`);
    };
    const closes = async (opener, what) => {
      await page.keyboard.press('Escape');
      await hasKeyboard(opener, `the button again after ${what}`);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('.unfold:not(.is-on)'))), false,
        `${reducedMotion}: the next key goes past ${what}`);
    };

    const category = button('Choose a category for: Finish the slides');
    await category.press('Enter');
    await hasKeyboard(page.getByRole('group', { name: 'Category for: Finish the slides' }).getByRole('button', { name: 'Work', exact: true }), 'its category');
    await closes(category, 'the categories');

    // "Choose a date" goes when it is pressed. Without the day the keyboard would be nowhere.
    const when = button('Schedule reminder: Finish the slides');
    await when.press('Enter');
    await button('Choose a date').press('Enter');
    await hasKeyboard(page.locator('.reminder-card [data-date][tabindex="0"]'), 'a day of the calendar');
    await closes(when, 'the calendar');
    await done();
  }
}

/** Whatever takes somebody out of the field for a step, the words in it are added. Only Escape throws them away. */
async function typedSteps(browser, origin) {
  for (const screen of [{ viewport: { width: 1280, height: 720 } }, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]) {
    const width = screen.viewport.width;
    const { page, field, press, row, done } = await openGuest(browser, origin, screen, FEW);
    const step = page.getByLabel('New step');
    const tool = async (title, name, short) => {
      if (screen.hasTouch) await press('More for: ' + title);
      else await row(title).hover();
      await press(screen.hasTouch ? short : `${name}: ${title}`);
    };
    const type = async (title, words) => {
      await tool(title, 'Add a step to', 'Add a step');
      // Nobody presses into the field first. The keyboard has to be there by itself.
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'New step');
      await page.keyboard.type(words);
    };
    const has = async (title, steps, what) => {
      const now = () => page.evaluate(([key, wanted]) =>
        JSON.parse(localStorage.getItem(key)).find(one => one.title === wanted)?.subReminders.map(one => one.title), [REMINDERS, title]);
      for (let i = 0; i < 40 && JSON.stringify(await now()) !== JSON.stringify(steps); i += 1) await page.waitForTimeout(50);
      assert.deepEqual(await now(), steps, `${width}: ${what}`);
    };

    await type('Finish the slides', 'Find the charger');
    await field.click();
    await step.waitFor({ state: 'detached' });
    await has('Finish the slides', ['Find the charger'], 'a press beside it adds the step');

    // It goes along with its reminder, and comes back with it.
    await type('Buy milk', 'Take a bag');
    await tool('Buy milk', 'Delete reminder', 'Delete');
    await has('Buy milk', undefined, 'the reminder is deleted');
    await page.locator('.said').getByRole('button', { name: 'Undo' }).click();
    await has('Buy milk', ['Take a bag'], '“Undo” brings the step back too');

    await type('Water the plants', 'Fill the can');
    await page.evaluate(() => { location.hash = '#home'; });
    await field.waitFor({ state: 'detached' });
    await has('Water the plants', ['Fill the can'], 'going to another page adds the step');
    await page.evaluate(() => { location.hash = '#reminder'; });
    await field.waitFor();

    await type('Water the plants', 'No, not this');
    await page.keyboard.press('Escape');
    await step.waitFor({ state: 'detached' });
    await field.click();
    await has('Water the plants', ['Fill the can'], 'Escape throws the words away');
    await done();
  }
}
