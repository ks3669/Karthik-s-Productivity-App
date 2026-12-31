import assert from 'node:assert/strict';
import { toWeek } from './calendar.mjs';
import { pictureStaysStill, waitsWithChosenColours } from './stillPicture.mjs';
import { contrast } from './style.mjs';

// The list of reminders for somebody with few, some and many. What fits in the window stands open, the rest is
// one line for each group, and some of those without a day are always in sight. Two pages side by side are there
// for whoever asks for them. In the calendar every reminder lies in a soft box, to be seen in all looks, and the
// arrows beside the days turn it. The workspace is a guest with made-up reminders and its own clock.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = new Date(Date.UTC(2026, 11, 23, 9, 40));
const DAY = '2026-12-23';
const open = (title, date = null, time = null) => ({
  id: `part-${title}`, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [],
  schedule: date && { date, time, repeat: 'none' }
});
const several = (count, name, ...when) => Array.from({ length: count }, (_, i) => open(`${name} ${i + 1}`, ...when));
const FEW = [open('Buy milk', DAY), open('Call the dentist', DAY, '15:00'), { ...open('Fix the lamp'), category: 'home' }, open('Wrap the gifts', '2026-12-24')];
const MANY = [
  ...several(5, 'Morning', DAY), ...several(4, 'Afternoon', DAY, '15:00'), ...several(3, 'Evening', DAY, '19:00'),
  ...several(20, 'Some day'), ...several(28, 'Next week', '2026-12-29')
];

const LAPTOP = { viewport: { width: 1440, height: 900 } };
const WIDE = { viewport: { width: 1920, height: 1080 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const PALETTES = ['velvet', 'monochrome', 'classic', 'matcha', 'sandstone', 'lavender'];

export async function checkPartsOfDay(browser, origin) {
  await Promise.all([fewStandOpen, manyAreFolded, oneArrowOpensAndCloses, twoPagesOnlyWhenAsked, softBoxes, arrowsBeside].map(walk => walk(browser, origin)));
  console.log('Parts of the day: few stand open, many fold, two pages only when asked, soft boxes in every look and arrows beside the days passed');
}

async function openGuest(browser, origin, screen, reminders, settings = {}) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  await context.addInitScript(([reminders, settings]) => {
    try {
      if (localStorage.getItem('karthik_playground_seed10_v1')) return;
      localStorage.setItem('karthik_playground_reminders_v1', JSON.stringify(reminders));
      localStorage.setItem('karthik_playground_settings_v1', JSON.stringify(settings));
      localStorage.setItem('karthik_playground_notes_v1', '[]');
      localStorage.setItem('karthik_playground_seed10_v1', 'done');
    } catch {
      // A blank page has no storage to save to.
    }
  }, [reminders, settings]);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    errors.push(`Left the page: ${url.href}`);
    return route.abort();
  });
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(origin + '/#reminder');
  await page.getByLabel('New primary reminder').waitFor();
  return {
    page,
    button: name => page.getByRole('button', { name, exact: true }),
    /** The names of the groups, and which of them are only one line. */
    groups: () => page.locator('.reminders > .rows > .grp').evaluateAll(all => all
      .map(one => one.querySelector('h2').textContent + (one.matches('.rem-fold:not(.is-open)') ? ' (folded)' : ''))),
    titles: () => page.locator('.reminder-card .row-title').allInnerTexts(),
    async done() {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Nothing hangs out at the side');
      assert.deepEqual(errors, [], 'No page error, and no request left the test server');
      await context.close();
    }
  };
}

async function fewStandOpen(browser, origin) {
  for (const screen of [LAPTOP, WIDE, PHONE]) {
    const { page, groups, titles, done } = await openGuest(browser, origin, screen, FEW);
    assert.deepEqual(await groups(), ['This morning', 'This afternoon', 'Any day', 'You can forget these for now']);
    assert.deepEqual(await titles(), ['Buy milk', 'Call the dentist', 'Fix the lamp', 'Wrap the gifts']);
    assert.equal(await page.getByRole('tab', { name: 'Urgent' }).count(), 0, 'Nothing to filter stands above a short list');
    if (screen !== PHONE) await pictureStaysStill(page);
    if (screen !== PHONE) {
      assert.equal(await page.locator('.rem-cat-clear-btn').count(), 1, 'One has a category that can be taken off');
      await waitsWithChosenColours(page);
    }
    await done();
  }
}

/** The arrow is a sign on the line and not a part that takes the press. The mouse stays where it is, and each press turns it. */
async function oneArrowOpensAndCloses(browser, origin) {
  for (const screen of [LAPTOP, PHONE]) {
    const { page, done } = await openGuest(browser, origin, screen, MANY);
    const fold = page.locator('.rem-fold').last();
    const isOpen = () => fold.getByRole('button').getAttribute('aria-expanded');
    await fold.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await fold.locator('svg').boundingBox();
    const middle = [x + width / 2, y + height / 2];
    for (const expected of ['true', 'false', 'true', 'false']) {
      await (screen.hasTouch ? page.touchscreen.tap(...middle) : page.mouse.click(...middle));
      await page.waitForTimeout(400);
      assert.equal(await isOpen(), expected, 'The same place opens a group and closes it again');
    }
    await done();
  }
}

async function manyAreFolded(browser, origin) {
  for (const screen of [LAPTOP, PHONE]) {
    const { page, button, groups, titles, done } = await openGuest(browser, origin, screen, MANY);
    const folded = ['This morning', 'This afternoon (folded)', 'This evening (folded)', 'Any day', 'You can forget these for now (folded)'];
    assert.deepEqual(await groups(), folded);
    const inSight = (await titles()).filter(title => title.startsWith('Some day')).length;
    assert(inSight >= 3 && inSight < 20, `${inSight} without a day are in sight, never none`);
    await page.getByText(`${20 - inSight} more without a day`, { exact: true }).waitFor();
    const pages = await page.locator('.ws-stage-body').evaluate(body => body.scrollHeight / body.clientHeight);
    assert(pages < 1.5, `60 reminders are not much more than one window: ${pages.toFixed(2)}`);

    // One press opens a line, and another one closes it. It is a button for the keyboard too.
    const afternoon = button('This afternoon');
    assert.equal(await afternoon.getAttribute('aria-expanded'), 'false');
    await afternoon.click();
    await page.locator('.row-title').getByText('Afternoon 4', { exact: true }).waitFor();
    assert.equal(await afternoon.getAttribute('aria-expanded'), 'true');
    await afternoon.press('Enter');
    await page.locator('.row-title').getByText('Afternoon 4', { exact: true }).waitFor({ state: 'detached' });

    // To finish one opens and closes nothing by itself.
    await page.getByLabel('Toggle reminder: Morning 1', { exact: true }).click();
    // The row stays for six seconds, to be taken back. On a busy machine the clock of the page needs longer for them than
    // a walk waits, so it is turned.
    await page.getByTitle('Press again to take it back').waitFor();
    await page.clock.runFor(6100);
    await page.getByLabel('Toggle reminder: Morning 1', { exact: true }).and(page.locator('.rows *')).waitFor({ state: 'detached' });
    assert.deepEqual(await groups(), folded, 'The list stays as it was');
    await page.getByText(`${20 - inSight} more without a day`, { exact: true }).click();
    await page.locator('.row-title').getByText('Some day 20', { exact: true }).waitFor();
    await done();
  }
}

/** The sign for it is only there where two pages have room. What was chosen stays chosen. */
async function twoPagesOnlyWhenAsked(browser, origin) {
  const small = await openGuest(browser, origin, LAPTOP, FEW);
  assert.equal(await small.button('Split screen').count(), 0, 'A laptop has no room for two pages');
  await small.done();

  const { page, button, groups, done } = await openGuest(browser, origin, WIDE, FEW);
  const across = () => page.locator('.reminders > .rows').evaluateAll(lists => new Set(lists.map(list => list.getBoundingClientRect().left)).size);
  assert.equal(await across(), 1, 'One page is what everybody gets');
  await button('Split screen').click();
  await page.locator('.reminders.spread').waitFor();
  assert.equal(await across(), 2);
  assert.deepEqual(await groups(), ['Today', 'Any day', 'You can forget these for now']);
  await page.reload();
  await page.locator('.reminders.spread').waitFor();
  assert.equal(await across(), 2, 'It is still there the next time');
  await page.setViewportSize(LAPTOP.viewport);
  await page.locator('.reminders.fills').waitFor();
  assert.equal(await across(), 1, 'In a smaller window it is one list');
  await page.setViewportSize(WIDE.viewport);
  await page.locator('.reminders.spread').waitFor();
  await button('List').click();
  await page.locator('.reminders.fills').waitFor();
  await done();
}

/** Compared as they are on the screen. The names of the colours alone are measured in style.mjs. */
async function softBoxes(browser, origin) {
  const { page, done } = await openGuest(browser, origin, LAPTOP, MANY);
  await toWeek(page);
  await page.locator('.cal-day:not(.is-past) .cal-ev').first().waitFor();
  const looks = await page.evaluate(palettes => {
    const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const seen = (...layers) => {
      for (const layer of layers) {
        pen.fillStyle = layer;
        pen.fillRect(0, 0, 1, 1);
      }
      return '#' + [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map(part => part.toString(16).padStart(2, '0')).join('');
    };
    document.head.append(Object.assign(document.createElement('style'), { textContent: '* { transition: none !important; }' }));
    return palettes.flatMap(palette => ['light', 'dark'].map(mode => {
      Object.assign(document.body.dataset, { themePalette: palette, activeMode: mode });
      const ground = getComputedStyle(document.body).getPropertyValue('--pal-bg').trim();
      const boxes = ['.cal-any .cal-ev', '.cal-day:not(.is-past) .cal-ev'].map(where => getComputedStyle(document.querySelector(where)));
      return { name: `${palette} ${mode}`, ground: seen(ground), boxes: boxes.map(box => seen(ground, box.backgroundColor)), lines: boxes.map(box => seen(ground, box.backgroundColor, box.boxShadow.match(/^(rgba?|color)\([^)]*\)/)[0])),
        round: boxes.map(box => parseFloat(box.borderRadius)) };
    }));
  }, PALETTES);
  assert.equal(new Set(looks.map(({ ground }) => ground)).size, 12, 'All looks were really looked at');
  // A box is as light as a card. Where that is almost as light as the page, the line around it is what the eye sees.
  for (const { name, ground, boxes, lines, round } of looks) {
    boxes.forEach((box, at) => {
      const seen = Math.max(contrast(box, ground), contrast(lines[at], ground));
      assert(seen >= 1.15, `${name}: the box can be seen, ${seen.toFixed(2)}`);
    });
    assert(round.every(size => size >= 6), `${name}: its corners are soft`);
  }
  // Each stands by itself.
  const gaps = await page.locator('.cal-day:not(.is-past) .cal-items').first().evaluate(list => [...list.children].slice(1)
    .map((one, at) => one.getBoundingClientRect().top - list.children[at].getBoundingClientRect().bottom));
  assert(gaps.length > 3 && gaps.every(gap => gap >= 3), `There is air between them: ${gaps}`);
  await done();

  // On a phone a box is as wide as its words and one line high, never a block across the page.
  const phone = await openGuest(browser, origin, PHONE, MANY);
  await toWeek(phone.page);
  await phone.page.locator('.cal-day .cal-ev').first().waitFor();
  const snug = await phone.page.locator('.cal-any .cal-ev, .cal-day .cal-ev').evaluateAll(all => all.map(box => {
    const words = document.createRange();
    words.selectNodeContents(box.querySelector('.cal-words'));
    const [{ right, height }, inside] = [box.getBoundingClientRect(), words.getBoundingClientRect()];
    return { title: box.textContent, spare: right - inside.right, height, isOneLine: inside.height < 30 };
  }));
  assert(snug.length > 10, 'There are boxes to look at');
  for (const { title, spare, height, isOneLine } of snug.filter(one => one.isOneLine)) {
    assert(spare <= 12, `"${title}": the box ends where its words end, not ${spare}px later`);
    assert(height <= 30, `"${title}": the box is low, not ${height}px high`);
  }
  assert(snug.filter(one => one.isOneLine).length > 10, 'Most of them have one line');
  await phone.done();
}

async function arrowsBeside(browser, origin) {
  const { page, button, done } = await openGuest(browser, origin, LAPTOP, FEW);
  await toWeek(page);
  const days = page.locator('.cal-day');
  await days.nth(6).waitFor();
  const heading = () => page.locator('.page-title').innerText();
  const strength = side => page.locator(`.cal-edge.is-${side}`).evaluate(one => Number(getComputedStyle(one).opacity));
  const shows = async (side, isThere) => {
    for (let i = 0; i < 40 && (await strength(side) > 0.5) !== isThere; i += 1) await page.waitForTimeout(50);
    assert.equal(await strength(side) > 0.5, isThere, `The arrow on the ${side} is ${isThere ? 'there' : 'away'}`);
  };
  const press = async side => {
    const box = await page.locator('.cal-in').boundingBox();
    await page.mouse.move(side === 'right' ? box.x + box.width + 14 : box.x - 14, box.y + 100);
    await shows(side, true);
    await page.mouse.down();
    await page.mouse.up();
  };
  const turned = words => page.waitForFunction(words => document.querySelector('.page-title').innerText === words, words);

  const first = await heading();
  await days.nth(3).hover();
  await shows('left', false);
  await shows('right', false);
  await days.nth(6).hover();
  await shows('right', true);
  await shows('left', false);
  await days.nth(0).hover();
  await shows('left', true);
  await shows('right', false);

  await press('right');
  await turned('Dec 27 to Jan 2 2027');
  await press('left');
  await turned(first);
  // The same two are at the top. For the keyboard and for a screen reader they are there only once.
  assert.equal(await button('Next week').count(), 1);
  assert.equal(await page.locator('.cal-edge:not([tabindex="-1"][aria-hidden="true"])').count(), 0);
  await done();

  // A finger never meets them by accident.
  const phone = await openGuest(browser, origin, PHONE, FEW);
  await toWeek(phone.page);
  assert.deepEqual(await phone.page.locator('.cal-edge').evaluateAll(all => all.map(one => [getComputedStyle(one).opacity, getComputedStyle(one).pointerEvents])), [['0', 'none'], ['0', 'none']]);
  await phone.done();
}
