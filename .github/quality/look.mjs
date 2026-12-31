import assert from 'node:assert/strict';
import { openToday } from './leaves.mjs';
import { openFilters } from './reminders.mjs';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { unfoldAll, untilSettled } from './notes.mjs';

// What people notice before they do anything: colours that change under them, boxes that are not
// next to their words, a page that slides sideways, and letters that land in the wrong place.
const NOTES = 'karthik_playground_notes_v1';
const REMINDERS = 'karthik_playground_reminders_v1';
const BIN = 'karthik_playground_reminders_trash_v1';
const SETTINGS = 'karthik_playground_settings_v1';
const PAGES = ['home', 'calendar', 'reminder', 'notes', 'pomodoro', 'finance', 'settings', 'about'];
const lastWeek = Date.UTC(2026, 0, 5);

const task = (text, done = false, inside = '') =>
  `<li data-type="taskItem" data-checked="${done}"><p>${text}</p>${inside}</li>`;
const tasks = (...rows) => `<ul data-type="taskList">${rows.join('')}</ul>`;
const note = (title, html) => ({ id: title, title, html, createdAt: lastWeek, updatedAt: lastWeek });
const notes = [
  note('Plain', '<p>First line</p><p>Second line</p>'),
  note('Packing', `<p>First line</p>${tasks(task('Jackets'), task('Charger', true), task('Food', false, tasks(task('Apples'), task('Bread'))))}<p>Last line</p>`),
  note('Ends in a list', '<p>First line</p><ul><li><p>One</p></li></ul>'),
  note('Ends in a checklist', `<p>First line</p>${tasks(task('One'))}`),
  note('Old checklist', '<p>First line</p><div class="note-check-row"><input type="checkbox" checked><span class="note-check-text">Old task</span></div>')
];

async function openContext(browser, origin, errors, { saved = {}, ...options } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...options });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  // Only once, so that what the page saves itself is still there after a reload.
  await context.addInitScript(values => {
    if (location.origin === 'null' || localStorage.getItem('test-is-set-up')) return;
    localStorage.setItem('test-is-set-up', '1');
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, JSON.stringify(value));
  }, saved);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
  });
  return context;
}

// GitHub's machine is busy and slow. So a check never counts on a moment being long enough: it waits
// for what it needs, and only then it looks.

/** Waits until something is so. */
const until = (page, what, isSo, arg) => page.waitForFunction(isSo, arg).catch(() => assert.fail(what));

/** Asks again until the answer is the right one. If that never comes, it says what the answer was. */
const becomes = async (ask, right, what) => {
  const end = Date.now() + 8000;
  while (!isDeepStrictEqual(await ask(), right) && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(await ask(), right, what);
};

/** Waits until the letters are there, and brings everything that moves or fades to its end, if it has one. */
const still = page => until(page, 'The page comes to rest', () => {
  const moving = document.getAnimations().filter(({ playState, effect }) => playState === 'running' && effect.getComputedTiming().endTime < Infinity);
  for (const movement of moving) movement.finish();
  return document.fonts.status === 'loaded' && !moving.length;
});

/** Waits until a page is there. Before that there may be a "Loading…" in its place. */
const arrive = async (page, view) => {
  await page.locator(`body[data-view="${view}"] .ws-stage-body > .page`).waitFor();
  await still(page);
};

/** Keeps files back, as a slow connection does. What it returns lets them through. */
const holdBack = async (page, files) => {
  let letThrough;
  const held = new Promise(resolve => { letThrough = resolve; });
  await page.route(files, async route => { await held; await route.continue(); });
  return letThrough;
};

/** The colours before the app has started are the colours it starts with. */
async function noFlash(browser, origin, errors) {
  const colours = () => {
    const { backgroundColor, color, colorScheme } = getComputedStyle(document.body);
    return { backgroundColor, color, colorScheme };
  };
  const seen = new Set();
  for (const [device, look] of [
    ['light', null], ['dark', null],
    ['light', { palette: 'classic', homeMode: 'dark' }], ['dark', { palette: 'sandstone', homeMode: 'light' }]
  ]) {
    const context = await openContext(browser, origin, errors, { colorScheme: device, saved: look ? { [SETTINGS]: look } : {} });
    const page = await context.newPage();
    const startApp = await holdBack(page, '**/assets/*.js');
    await page.goto(origin + '/#notes', { waitUntil: 'commit' });
    await page.waitForFunction(() => document.body?.dataset.activeMode && document.styleSheets.length &&
      getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)');
    const before = await page.evaluate(colours);
    assert.equal(await page.locator('.ws-shell').count(), 0, 'The app has not started yet');
    startApp();
    await page.locator('.ws-shell').waitFor();
    assert.deepEqual(await page.evaluate(colours), before, `No change of colours at the start: ${device}, ${look?.palette ?? 'nothing chosen'}`);
    seen.add(before.backgroundColor);
    await context.close();
  }
  assert.equal(seen.size, 4, 'Four different looks were compared');

  // An installed app shows these two before there is a page.
  const app = JSON.parse(await readFile('dist/manifest.webmanifest', 'utf8'));
  const [firstLook] = seen;
  for (const name of ['theme_color', 'background_color']) {
    const colour = `rgb(${app[name].match(/[0-9a-f]{2}/gi).map(part => parseInt(part, 16)).join(', ')})`;
    assert.equal(colour, firstLook, `The installed app opens in the colour of the page: ${name}`);
  }

  // The small script that chooses the colours may be slow. Until it has run there is nothing to see.
  const chosen = { palette: 'classic', homeMode: 'dark' };
  const slow = await openContext(browser, origin, errors, { saved: { [SETTINGS]: chosen } });
  const page = await slow.newPage();
  const runScript = await holdBack(page, '**/theme-init.js');
  await page.goto(origin, { waitUntil: 'commit' });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.body), null, 'No page is there before its colours are known');
  runScript();
  await page.locator('.ws-shell').waitFor();
  // On a busy machine the app is there a moment before the browser paints it.
  await page.waitForFunction(() => performance.getEntriesByName('first-paint').length);
  const [painted, ran] = await page.evaluate(() => [
    performance.getEntriesByName('first-paint')[0].startTime,
    performance.getEntriesByType('resource').find(entry => entry.name.endsWith('/theme-init.js')).responseEnd
  ]);
  assert(painted > ran, `Nothing is painted before the script has run: ${painted}, ${ran}`);
  assert.equal(await page.locator('body').getAttribute('data-theme-palette'), 'classic');
  await slow.close();

  // It may also not arrive at all. Then the page starts in the look everybody begins with, and the
  // app puts on the chosen one.
  const without = await openContext(browser, origin, errors, { saved: { [SETTINGS]: chosen } });
  const plain = await without.newPage();
  await plain.route('**/theme-init.js', route => route.abort());
  const startApp = await holdBack(plain, '**/assets/*.js');
  await plain.goto(origin, { waitUntil: 'commit' });
  const look = () => plain.evaluate(() => [document.body.dataset.themePalette, document.body.dataset.activeMode]);
  await plain.waitForFunction(() => document.body);
  assert.deepEqual(await look(), ['velvet', 'light']);
  startApp();
  await plain.locator('.ws-shell').waitFor();
  assert.deepEqual(await look(), ['classic', 'dark']);
  await without.close();
  console.log('The right colours from the first moment passed');
}

/** How far a page reaches, and what stands in its top line. */
const measure = () => {
  const body = document.querySelector('.ws-stage-body');
  const title = document.querySelector('.ws-bar-page .page-title');
  const place = element => element?.getBoundingClientRect() ?? {};
  const all = selector => [...document.querySelectorAll(selector)].map(place).filter(({ width }) => width);
  // Somebody signed in has the bell in this line too. Here an empty button takes its room.
  const end = document.querySelector('.ws-bar-end');
  const bell = document.createElement('button');
  bell.className = 'icon-btn';
  if (document.querySelector('[data-sidebar="hidden"]') || innerWidth < 960 && !end.children.length) end.append(bell);
  // While somebody writes on a phone, the tools of the note stand at the bottom and not in this line.
  const bar = document.querySelector('.ws-bar').getBoundingClientRect();
  const line = all('.page-bar-start > *, .page-actions > *, .ws-bar-end > *').filter(({ top }) => top < bar.bottom);
  const seen = {
    wide: Math.max(document.documentElement.scrollWidth - innerWidth, body.scrollWidth - body.clientWidth, ...all('.ws-bar button').map(({ right }) => right - innerWidth)),
    cut: title ? title.scrollWidth - Math.ceil(place(title).width) : 0,
    over: Math.max(0, ...line.slice(1).map(({ left }, before) => Math.round(line[before].right - left))),
    name: place(title).left, first: place(document.querySelector('.ws-stage-body > .page')).left, edge: place(body).left
  };
  // Says what it is that sticks out, for whoever has to find it.
  seen.out = seen.wide > 1 ? [...body.querySelectorAll('*')].filter(part => part.getBoundingClientRect().right > innerWidth + 1)
    .map(part => part.getAttribute('class') || part.tagName).slice(0, 6) : [];
  bell.remove();
  return seen;
};

/** Every page keeps to the width of the screen, from a small phone to a wide window. */
async function staysInside(browser, origin, errors, phone = false) {
  const open = at => ({ id: 'open-' + at, title: 'Open ' + at, tag: 'Home', completed: false, createdAt: lastWeek, subReminders: [], schedule: null });
  const invoice = { ...open(0), title: 'Send the December invoice', schedule: { date: '2099-12-22', time: '17:00', repeat: 'none' } };
  const context = await openContext(browser, origin, errors, {
    isMobile: phone, hasTouch: phone, saved: { [NOTES]: notes, [REMINDERS]: [invoice, ...Array.from({ length: 11 }, (_, at) => open(at + 1))] }
  });
  const page = await context.newPage();
  // The fullest top line there is: how many there are, and the sign that alerts are muted.
  await page.goto(origin + '/#reminder');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Alerts on' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Turn alerts back on' }).waitFor();
  // With a finger the buttons are wider. One of the phones is held sideways, and the last one is a tablet.
  for (const [width, height, isHidden = false] of phone
    ? [[320, 568], [568, 320], [360, 740], [390, 844], [430, 932], [820, 1180]]
    : [[390, 844], [768, 1024], [1024, 768], [1440, 900], [1710, 1000], [960, 700, true], [1560, 900, true]]) {
    await page.setViewportSize({ width, height });
    // With the sidebar away, more stands in the top line.
    if (isHidden) {
      await page.evaluate(() => localStorage.setItem('workspace.sidebar.mode', 'hidden'));
      await page.reload();
    }
    const starts = new Set();
    for (const view of PAGES) {
      await page.goto(`${origin}/#${view}`);
      // A window that has just changed its size gets its menu a moment later.
      await page.locator(width < 960 ? '.ws-mobile-dock' : isHidden ? '.ws-stage' : '.ws-sidebar').waitFor();
      await arrive(page, view);
      const { wide, out, cut, over, name, first, edge } = await page.evaluate(measure);
      assert(wide <= 1, `${view} is ${wide}px too wide at ${width}: ${out.join(' | ')}`);
      assert.equal(over, 0, `Nothing in the top line of ${view} lies over its neighbour at ${width}`);
      assert(cut <= 0, `The name of ${view} can be read at ${width}, ${cut}px are missing`);
      // On a page as wide as two, the timer stands in the middle.
      if (view === 'pomodoro' && width >= 1560) continue;
      // The picture on Home reaches from edge to edge. Where its words stand is looked at in home.mjs.
      if (view === 'home') {
        assert.equal(first, edge, `Home begins at the edge at ${width}`);
        continue;
      }
      // Notes, reminders and Finance are one column in the middle of a wide page. The calendar takes all there is, also where the
      // others have reached their full 760 points. On a narrow page they begin like all others.
      const isOwn = view === 'calendar' ? width >= 808 : ['notes', 'reminder', 'finance'].includes(view) && width >= 960;
      if (!isOwn) starts.add(Math.round(first));
      if (view !== 'about') assert(Math.abs(name - first) <= 1, `The name of ${view} stands above its first word at ${width}: ${name}, ${first}`);
    }
    assert(starts.size <= 1, `Every page starts at the same place at ${width}: ${[...starts]}`);

    // Cmd+K names the places to go to. Where there is little room, what they are about gives way.
    await page.keyboard.press('Control+k');
    await page.locator('.is-place').nth(4).waitFor();
    assert.deepEqual(await page.locator('.is-place .cmd-label').evaluateAll(names =>
      names.filter(name => name.scrollWidth > name.clientWidth).map(name => name.textContent)), [], `The name of a place is whole at ${width}`);

    // With more lines than fit, the panel stays on the screen, and on a phone above its keyboard.
    await page.locator('.cmd-input').fill('the');
    await page.locator('.cmd-item').nth(4).waitFor();
    await still(page);
    const { line, panel } = await page.evaluate(() => {
      const place = selector => { const { left, right, top, bottom } = document.querySelector(selector).getBoundingClientRect(); return { left, right, top, bottom }; };
      return { line: place('.cmd-line'), panel: place('.cmd-panel') };
    });
    assert(line.left >= 8 && line.right <= width - 8 && line.top >= 8, `Cmd+K is on the screen at ${width}: ${JSON.stringify(line)}`);
    assert(panel.top >= line.bottom && panel.bottom <= height * (width <= 700 ? 0.61 : 1) - (width <= 700 ? 0 : 20), `What it finds stays above the keyboard at ${width}: ${JSON.stringify(panel)}`);
    // The words somebody looks for are whole, and so is the time. On a phone it stands right below them, or beside
    // them where the letters are narrow enough for that.
    const found = await page.locator('.cmd-item', { hasText: invoice.title }).locator('.cmd-label, small').evaluateAll(parts => parts.map(part => {
      const { left, right, top, bottom } = part.getBoundingClientRect();
      return { words: part.textContent, isWhole: part.scrollWidth <= part.clientWidth, left, right, top, bottom };
    }));
    const [title, time] = found;
    assert(found.length === 2 && title.isWhole && time.isWhole &&
      ((width < 500 && time.left === title.left && Math.abs(time.top - title.bottom) < 4) || time.left >= title.right), `What it found at ${width}: ${JSON.stringify(found)}`);
    await page.keyboard.press('Escape');
    await page.locator('.cmd-card').waitFor({ state: 'detached' });

    // On a phone a window fills the width at the bottom, also one that is narrower on a computer.
    if (!phone || width > 700) continue;
    await page.goto(origin + '/#reminder');
    await page.getByRole('button', { name: /^More for: Open \d+$/ }).first().tap();
    await page.getByRole('button', { name: '2 minutes' }).tap();
    await page.locator('.dialog').waitFor();
    await still(page);
    const sheet = await page.locator('.dialog').evaluate(window => {
      const { left, right, bottom } = window.getBoundingClientRect();
      return [left, right, bottom].map(Math.round);
    });
    assert.deepEqual(sheet, [0, width, height], `A window fills the width at the bottom at ${width}`);
    await page.keyboard.press('Escape');
    await page.locator('.dialog').waitFor({ state: 'detached' });
  }

  // On a computer a window stands in the middle. A tall one leaves the quiet line its place below.
  if (!phone) {
    await page.goto(origin + '/#notes');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Import', exact: false }).click();
    await page.locator('.dialog').waitFor();
    for (const height of [900, 640]) {
      await page.setViewportSize({ width: 1280, height });
      await still(page);
      const { top, bottom } = await page.locator('.dialog').evaluate(window => window.getBoundingClientRect().toJSON());
      const below = height - bottom;
      if (height === 900) assert(Math.abs(top - below) <= 1, `A window stands in the middle: ${top}, ${below}`);
      else assert(top >= 20 && below >= 76, `A tall window leaves the quiet line its place: ${top}, ${below}`);
    }
  }

  // What is said while somebody writes stands above the tools, and nothing lies over the way back.
  if (phone) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(origin + '/#notes');
    await page.locator('.note-library-title').getByText('Plain', { exact: true }).tap();
    await page.getByRole('button', { name: 'Edit note' }).tap();
    await page.getByRole('button', { name: 'Remind', exact: true }).tap();
    await page.locator('.said').getByText('Added to Reminders').waitFor();
    await still(page);
    assert.equal((await page.evaluate(measure)).over, 0, 'Nothing lies over the way back from a note');
    const [words, tools] = await Promise.all(['.said', '.doc-toolbar'].map(part => page.locator(part).boundingBox()));
    assert(words.x >= 0 && words.x + words.width <= 320 && words.y + words.height <= tools.y, 'What is said can be read whole above the tools');
  }
  await context.close();
  console.log(`Every page keeps to the width of the screen passed${phone ? ' on phones' : ''}`);
}
const staysInsideOnPhones = (browser, origin, errors) => staysInside(browser, origin, errors, true);

/** What people press often reacts over at least 40 pixels, also where it looks smaller. */
async function roomForFingers(browser, origin, errors) {
  const step = (id, completed = false) => ({ id, title: 'Step ' + id, completed, createdAt: lastWeek });
  const reminder = (id, subReminders = []) => ({
    id, title: 'Reminder ' + id, tag: 'Home', completed: false, createdAt: lastWeek, subReminders,
    schedule: { frequency: 'daily', date: '2026-01-05', time: '08:00' }
  });
  const context = await openContext(browser, origin, errors, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    saved: {
      [NOTES]: notes, [REMINDERS]: [reminder('one', [step('a', true), step('b'), step('c')]), reminder('two')],
      [BIN]: [{ ...reminder('three'), deletedAt: lastWeek }]
    }
  });
  const page = await context.newPage();
  const tooSmall = async (place, within = 'body') => {
    // What is still opening is not as tall yet, and what is still coming cannot be seen yet.
    await still(page);
    const small = await page.evaluate(within => {
      const found = [];
      for (const part of document.querySelector(within).querySelectorAll('.btn, .icon-btn, .chip, .seg > button, .menu-item, .tick, .switch, .field, .field-box > input, .note-editor li > label > input, .days .row-words, .grp > h2 > button, .ws-mobile-dock button, .home-count, .next-day, .cal-line, .cal-any-line, .cal-below h2 > button, .opened-when, .opened-note')) {
        if (part.disabled || !part.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        part.scrollIntoView({ block: 'center', behavior: 'instant' });
        const { left, top, width, height } = part.getBoundingClientRect();
        const reacts = y => {
          const hit = document.elementFromPoint(left + width / 2, y);
          return Boolean(hit) && (hit === part || part.contains(hit) || part.contains(hit.closest('label')?.control ?? null));
        };
        let from = top + height / 2;
        let to = from;
        while (to - from < 40 && reacts(from - 1)) from--;
        while (to - from < 40 && reacts(to + 1)) to++;
        if (to - from < 39) found.push(`${part.getAttribute('aria-label') ?? part.textContent.trim()} (${part.className}): ${to - from}`);
      }
      return found;
    }, within);
    assert.deepEqual(small, [], 'Easy to press: ' + place);
  };
  for (const view of PAGES) {
    await page.goto(`${origin}/#${view}`);
    await arrive(page, view);
    if (view === 'reminder') await page.getByText('Step b').waitFor();
    if (view === 'notes') await page.locator('.note-library-card').first().waitFor();
    await tooSmall(view);
  }
  // What opens on top of a page.
  await page.goto(origin + '/#home');
  await openToday(page);
  await tooSmall('today', '.leaf-place.is-top');
  await page.locator('.days .row-title').getByText('Reminder one', { exact: true }).tap();
  await page.locator('.opened').waitFor();
  await tooSmall('a reminder that is open', '.leaf-place.is-top');
  await page.locator('.opened-start .btn').tap();
  await page.locator('.start-page').waitFor();
  await tooSmall('the page to start with', '.start-page');
  await page.keyboard.press('Escape');
  await page.locator('.start-page').waitFor({ state: 'detached' });
  await page.goto(origin + '/#calendar');
  await arrive(page, 'calendar');
  await page.locator('.cal-day.is-today').tap();
  await page.locator('.cal-page').waitFor();
  await tooSmall('a day of the calendar', '.leaf-place.is-top');
  await page.goto(origin + '/#reminder');
  await openFilters(page);
  await tooSmall('the filters of the reminders');
  await page.getByRole('button', { name: 'Sort', exact: true }).tap();
  await page.getByRole('button', { name: 'All, by category' }).tap();
  await page.locator('.grp > h2 > button').first().waitFor();
  await tooSmall('reminders by category');
  await page.goto(origin + '/#notes');
  await page.locator('.note-library-card').first().waitFor();
  const inList = await page.locator('.note-library-card').count();
  await page.getByRole('button', { name: 'More for: Packing' }).tap();
  await page.getByRole('group', { name: 'More for: Packing' }).getByRole('button', { name: 'Pin to top' }).waitFor();
  await tooSmall('what can be done with a note');
  assert.equal(await page.locator('.note-library-card').count(), inList, 'Asking for more does not open the note');
  await page.keyboard.press('Escape');
  await page.locator('.note-library-title').getByText('Packing', { exact: true }).click();
  await page.locator('.note-reader-body').getByText('First line').waitFor();
  await tooSmall('reading a note');
  await page.getByRole('button', { name: 'Edit note' }).click();
  await page.locator('.ProseMirror[contenteditable=true]').waitFor();
  await tooSmall('writing a note');

  // The bin: one press puts back, and only what cannot be undone is asked first.
  await page.goto(origin + '/#reminder');
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.locator('.menu-item').getByText('Recycle Bin').tap();
  const gone = page.locator('.recycle-item').filter({ hasText: 'Reminder three' });
  await gone.getByRole('button', { name: 'Delete permanently: Reminder three' }).tap();
  await gone.getByText('This cannot be undone.').waitFor();
  await tooSmall('the Recycle Bin');
  await gone.getByRole('button', { name: 'Keep it' }).tap();
  await gone.getByRole('button', { name: 'Put it back' }).tap();
  await gone.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Back to Reminders' }).tap();
  await page.locator('.row-title').getByText('Reminder three', { exact: true }).waitFor();

  // A menu opens inside the screen, also next to its left edge.
  const field = page.getByLabel('New primary reminder');
  await field.fill('Call Sam tomorrow 6pm');
  await page.getByRole('button', { name: 'Priority: General' }).tap();
  const menu = await page.locator('.menu').boundingBox();
  assert(menu.x >= 0 && menu.x + menu.width <= 390, `The menu is on the screen: ${JSON.stringify(menu)}`);
  await tooSmall('a menu', '.menu');
  await page.locator('.menu').getByRole('button', { name: 'Urgent' }).tap();

  // The button inside a chip is the one that reacts. Such a chip only comes from the model on the
  // device, so this puts one in its place.
  assert(await page.evaluate(() => {
    const chip = document.createElement('span');
    chip.className = 'chip chip-fill';
    chip.innerHTML = 'Bills <button class="rem-picked-clear">x</button>';
    document.querySelector('.reminder-composer').after(chip);
    // The tool that taps for us sometimes scrolls the page first. Nothing can be pressed off the screen.
    chip.scrollIntoView({ block: 'center', behavior: 'instant' });
    const { left, top, width, height } = chip.lastChild.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    const reached = hit === chip.lastChild;
    chip.remove();
    return reached;
  }), 'A button inside a chip can be pressed');

  // A question that is answered does not take a second answer.
  await page.getByRole('button', { name: 'Add for tomorrow, 6 PM', exact: true }).tap();
  await field.fill('Call Sam tomorrow 8pm');
  await page.getByRole('button', { name: 'Add for tomorrow, 8 PM', exact: true }).tap();
  await page.getByRole('button', { name: 'Keep both' }).dblclick();
  const both = page.locator('.reminders .row-title').getByText('Call Sam', { exact: true });
  await both.nth(1).waitFor();
  // A second answer would come a moment later.
  await page.waitForTimeout(400);
  assert.equal(await both.count(), 2, 'Keep both adds it once');

  // A phone held sideways has little room. There the menu of the page lies over the buttons at the bottom.
  await page.setViewportSize({ width: 568, height: 320 });
  await page.getByRole('button', { name: 'More', exact: true }).tap();
  await page.locator('.menu').waitFor();
  await still(page);
  assert.deepEqual(await page.locator('.menu').evaluate(menu => {
    const { left, right, bottom } = menu.getBoundingClientRect();
    const covered = bottom > document.querySelector('.ws-mobile-dock').getBoundingClientRect().top ? [] : ['The menu ends above them'];
    for (let x = left + 24; x < right - 24; x += 6) {
      const seen = document.elementFromPoint(x, bottom - 6);
      if (!menu.contains(seen)) covered.push(seen?.className);
    }
    return covered;
  }), [], 'Nothing covers the menu of the page');
  await context.close();
  console.log('Room for a finger passed');
}

/** In a checklist the box stands in front of its words, not above them. */
const boxesBesideWords = page => page.locator('.note-editor li[data-checked]').evaluateAll(rows => rows.map(row => {
  const box = row.querySelector('input').getBoundingClientRect();
  const words = row.querySelector('p').getBoundingClientRect();
  return box.right <= words.left && Math.abs((box.top + box.bottom) / 2 - (words.top + 13)) <= 5;
}));

async function writing(browser, origin, errors) {
  const context = await openContext(browser, origin, errors, { saved: { [NOTES]: notes } });
  const page = await context.newPage();
  const stored = title => page.evaluate(([key, title]) => JSON.parse(localStorage.getItem(key)).find(item => item.id === title), [NOTES, title]);
  const ticks = async title => [...(await stored(title)).html.matchAll(/data-checked="(\w+)"/g)].map(match => match[1] === 'true');
  const editor = page.locator('.ProseMirror[contenteditable=true]');
  const back = () => page.getByRole('button', { name: 'Back to Notes' }).click();
  const read = async title => {
    await page.locator('.note-library-title').getByText(title, { exact: true }).click();
    await page.locator('.note-reader-body').getByText('First line').waitFor();
  };
  const edit = async title => {
    await read(title);
    await page.getByRole('button', { name: 'Edit note' }).click();
    await editor.waitFor();
  };
  const leave = async () => {
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.locator('.note-reader-body').waitFor();
    await back();
  };
  await page.goto(origin + '/#notes');
  await page.locator('.note-library-card').first().waitFor();
  await unfoldAll(page);

  // Looking at a note, or opening it to write and leaving again, does not count as changing it.
  for (const { title } of notes) {
    await edit(title);
    await page.waitForTimeout(250);
    await leave();
    assert.deepEqual(await stored(title), notes.find(item => item.title === title), title + ' was only opened');
  }

  // Every letter lands where the cursor is, also when the note has a checklist.
  for (const { title } of notes) {
    await edit(title);
    const line = editor.locator('p').first();
    await untilSettled(page);
    await line.click({ position: { x: 1, y: 8 } });
    await page.keyboard.type('Oh, ', { delay: 25 });
    await page.keyboard.type('see https://example.com now. ', { delay: 5 });
    assert.equal(await line.innerText(), 'Oh, see https://example.com now. First line', title);
    await leave();
    await becomes(async () => (await stored(title)).html.split('</p>')[0], '<p>Oh, see https://example.com now. First line', title + ' is saved');
  }

  // A title of several lines is seen whole, and in the same place, while reading and while writing.
  const longTitle = 'A title that is much too long for one line of a phone, or of a computer, because it says everything';
  await edit('Old checklist');
  await page.getByLabel('Note title').fill(longTitle);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    const height = () => page.locator('.note-title').evaluate(title => Math.round(title.getBoundingClientRect().height));
    const field = await page.getByLabel('Note title').evaluate(title => [title.clientHeight, title.scrollHeight]);
    const writing = await height();
    assert(field[0] >= field[1] && field[0] > 60, `The whole title shows while writing at ${width}: ${field}`);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.locator('.note-reader-body').waitFor();
    assert.equal(await height(), writing, 'The title is as tall while reading at ' + width);
    await page.getByRole('button', { name: 'Edit note' }).click();
    await editor.waitFor();
  }
  await leave();

  for (const [width, height] of [[1280, 850], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await read('Packing');
    assert.deepEqual(await boxesBesideWords(page), [true, true, true, true, true], 'Boxes beside their words while reading at ' + width);
    await page.getByRole('button', { name: 'Edit note' }).click();
    await editor.waitFor();
    assert.deepEqual(await boxesBesideWords(page), [true, true, true, true, true], 'Boxes beside their words while writing at ' + width);
    await leave();
  }

  // A box can be ticked while reading, with the mouse or the keyboard. Nothing else can change.
  await read('Packing');
  const boxes = page.locator('.note-reader-body input[type=checkbox]');
  await boxes.nth(0).click();
  await becomes(() => ticks('Packing'), [true, true, false, false, false], 'A press with the mouse ticks a box');
  await boxes.nth(3).focus();
  await page.keyboard.press('Space');
  await becomes(() => ticks('Packing'), [true, true, false, true, false], 'Space ticks a box');
  assert(await boxes.nth(3).evaluate(box => box === document.activeElement), 'The keyboard stays on the box');
  await page.locator('.note-reader-body p').first().click();
  await page.keyboard.type('nothing');
  assert(!(await stored('Packing')).html.includes('nothing'));
  await page.reload();
  await read('Packing');
  await becomes(() => boxes.evaluateAll(all => all.map(box => box.checked)), [true, true, false, true, false], 'They are ticked after loading the page again');
  await context.close();
  console.log('Writing in place, unchanged when only opened, checklists and ticking while reading passed');
}

/** On a phone the editor brings up the keyboard in the middle of its own step. That must not stop it. */
async function writingOnPhones(browser, origin, errors) {
  for (const device of ['iPhone; CPU iPhone OS 26_1 like Mac OS X', 'Linux; Android 16; Pixel 9']) {
    const context = await openContext(browser, origin, errors, {
      userAgent: `Mozilla/5.0 (${device})`, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, saved: { [NOTES]: notes }
    });
    const page = await context.newPage();
    await page.goto(origin + '/#notes');
    await unfoldAll(page);
    for (const { title } of notes) {
      await page.locator('.note-library-title').getByText(title, { exact: true }).tap();
      await page.getByRole('button', { name: 'Edit note' }).tap();
      await untilSettled(page);
      await page.locator('.ProseMirror[contenteditable=true] p').first().tap({ position: { x: 1, y: 8 } });
      await page.keyboard.type('Oh, ');
      await page.getByRole('button', { name: 'Done', exact: true }).tap();
      await page.locator('.note-reader-body').getByText('Oh, First line').waitFor();
      await page.getByRole('button', { name: 'Back to Notes' }).tap();
    }
    await context.close();
  }
  console.log('Writing on phones passed');
}

/** One press does one thing, and nothing else moves. */
async function pressing(browser, origin, errors) {
  const many = Array.from({ length: 30 }, (_, index) => note('Note ' + index, '<p>First line</p>'.repeat(60)));
  const context = await openContext(browser, origin, errors, { viewport: { width: 1280, height: 800 }, saved: { [NOTES]: many } });
  const page = await context.newPage();
  const button = (name, within = page) => within.getByRole('button', { name, exact: true });
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  const scrolled = () => page.locator('.ws-stage-body').evaluate(body => Math.round(body.scrollTop));
  await page.goto(origin + '/#notes');

  // The buttons of a row are not the row. A row that is on its way out is not in the list any more.
  const rows = page.locator('.note-library-card:not(.ghost)');
  const row = title => rows.filter({ has: page.getByText(title, { exact: true }) });
  await unfoldAll(page);
  await row('Note 3').hover();
  const inList = await rows.count();
  await button('Pin note: Note 3').click();
  await row('Note 3').getByLabel('Pinned').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await rows.count(), inList, 'Pinning a note does not open it');

  // F6 takes the keyboard into the quiet line, past all the rows between, and back to where it was.
  await button('Delete note: Note 4').press('Enter');
  await page.locator('.said').getByText('Moved to the Recycle Bin: Note 4').waitFor();
  const before = await page.evaluateHandle(() => document.activeElement);
  const onUndo = () => button('Undo', page.locator('.said')).evaluate(undo => undo === document.activeElement && undo.matches(':focus-visible'));
  await page.keyboard.press('F6');
  assert(await onUndo(), 'F6 goes into the quiet line, and one can see it');
  await page.keyboard.press('F6');
  assert(await before.evaluate(part => part === document.activeElement), 'A second F6 goes back');
  await page.keyboard.press('F6');
  await page.keyboard.press('Enter');
  await row('Note 4').waitFor();
  assert(await before.evaluate(part => part === document.activeElement), 'The keyboard is back where it was after Undo');
  // The list goes to the note that is back, and lights it. Nobody opens another one before that.
  await page.locator('.note-library-card.just-found').getByText('Note 4', { exact: true }).waitFor();

  // A note opens at its top, and the list is found again where it was left.
  await row('Note 25').scrollIntoViewIfNeeded();
  const place = await scrolled();
  assert(place > 200, 'The list is long enough to scroll');
  await page.getByText('Note 25', { exact: true }).click();
  await page.locator('.note-reader-body').waitFor();
  assert.equal(await scrolled(), 0, 'A note opens at its top');
  await page.locator('.ws-stage-body').evaluate(body => { body.scrollTop = 600; });
  await button('Back to Notes').click();
  await row('Note 25').waitFor();
  assert.equal(await scrolled(), place, 'The list is where it was left');
  // Every other page starts at its top, however far down the last one was left. The first time a page
  // has to be loaded, and that alone goes to the top. So each of them is opened twice.
  for (const name of ['Settings', 'Notes', 'Settings', 'Notes']) {
    await page.locator('.ws-stage-body').evaluate(body => { body.scrollTop = 600; });
    assert(await scrolled() > 200, 'There is something to scroll');
    await button(name).click();
    await page.locator(`.page[aria-label="${name}"]`).waitFor();
    assert.equal(await scrolled(), 0, `${name} starts at its top`);
  }

  // The keys of the timer also work right after a press with the mouse. Only when the keyboard
  // went to a button, Space presses that one.
  const timer = async () => {
    const { mode, running } = await page.locator('.timer').evaluate(timer => ({ ...timer.dataset }));
    return `${mode} ${running === 'true' ? 'runs' : 'waits'}`;
  };
  await button('Focus Timer').click();
  await page.locator('.timer').waitFor();
  assert.equal(await timer(), 'focus waits');
  await page.keyboard.press('Space');
  assert.equal(await timer(), 'focus runs', 'Space starts it, not the button in the sidebar');
  await page.keyboard.press('Control+r');
  assert.equal(await timer(), 'focus runs', 'Loading the page again is not a reset');
  await page.keyboard.press('r');
  assert.equal(await timer(), 'focus waits', 'R sets it back');
  await button('Skip').click();
  await page.keyboard.press('Space');
  assert.equal(await timer(), 'short runs', 'Space starts the break instead of skipping it too');
  await button('Reset').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  assert.equal(await timer(), 'focus waits', 'Space presses Skip when the keyboard went there');

  // A double press on "Clear data" asks, and the question stays. Another press takes it back. Only the answer deletes.
  await button('Settings').click();
  const kept = () => page.evaluate(key => (localStorage.getItem(key) ?? '').includes('Note 25'), NOTES);
  const answer = button('Delete all of it');
  await button('Clear data').dblclick();
  await page.waitForTimeout(300);
  await answer.click({ trial: true });
  assert(await kept(), 'A double press asks and deletes nothing');
  await button('Clear data').click();
  await answer.waitFor({ state: 'detached' });
  assert(await kept(), 'Taking the question back deletes nothing');
  await button('Clear data').click();
  await answer.click();
  await button('Clear data').waitFor();
  await becomes(kept, false, 'The answer deletes');

  // Pressing a theme moves nothing, also where only a part of the page fits on the screen.
  await page.setViewportSize({ width: 360, height: 480 });
  await page.locator('.look').last().click();
  await page.locator('.look').last().getByRole('radio', { checked: true }).waitFor({ state: 'attached' });
  assert.deepEqual(await page.locator('.ws-shell').evaluate(shell => [shell.scrollTop, shell.getBoundingClientRect().top]), [0, 0],
    'The bar and the buttons stay on the screen');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Day and night, and another look, change at once: no part of the page fades there in its own time.
  // The page has just moved below the mouse, and what the mouse leaves or enters may fade. So it first
  // goes to the empty edge, until all is still.
  await page.mouse.move(1270, 400);
  await until(page, 'Nothing fades under the mouse any more', () =>
    !document.querySelector('.look:hover') && !document.getAnimations().some(({ transitionProperty }) => transitionProperty));
  for (const choice of [button('Dark'), page.locator('.look').nth(2), button('Light')]) {
    const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const fading = await choice.evaluate(async button => {
      button.click();
      await new Promise(requestAnimationFrame);
      return document.getAnimations().filter(({ transitionProperty }) => /color|background|shadow|fill|stroke/.test(transitionProperty ?? '')).map(({ transitionProperty, effect }) => `${transitionProperty} of ${effect.target.className}`);
    });
    assert.deepEqual(fading, [], 'Another look comes at once');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), before, 'The look did change');
  }

  // One press does it too, on every page. The menu always shows its sign, also while it is narrow and nobody is near,
  // and the top line has it when the menu is away.
  // While the sidebar lies over the page, only what is in it can be reached.
  const sign = name => button(name, page.locator('.ws-shell[data-expanded="false"], .ws-shell[data-expanded="true"] .ws-sidebar'));
  const mode = async (now, name, where) => {
    await becomes(() => page.evaluate(() => document.body.dataset.activeMode), now, `Light or dark ${where}`);
    // It comes with the words of the menu, so on the very first frame it is not there yet.
    await becomes(() => sign(name).evaluate(sign => {
      const { x, y, width, height } = sign.querySelector('svg').getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return sign.checkVisibility({ opacityProperty: true }) && sign.contains(top);
    }), true, `"${name}" can be seen ${where}`);
  };
  const isNarrow = narrow => until(page, `The sidebar is ${narrow ? 'narrow' : 'open'}`, narrow =>
    document.querySelector('.ws-sidebar').getBoundingClientRect().width < 80 === narrow, narrow);
  await page.mouse.move(900, 300);
  await isNarrow(true);
  await until(page, 'The narrow menu is quiet', () => [...document.querySelectorAll('.ws-sidebar .ws-nav-text')].every(words => getComputedStyle(words).opacity === '0'));
  await mode('light', 'Dark mode', 'in the narrow menu');
  await page.locator('.ws-sidebar').hover();
  await isNarrow(false);
  await mode('light', 'Dark mode', 'in the menu under the mouse');
  await sign('Dark mode').click();
  await mode('dark', 'Light mode', 'in the menu under the mouse');
  await button('Keep sidebar open').click();
  await page.mouse.move(900, 300);
  await isNarrow(false);
  await mode('dark', 'Light mode', 'in the menu that stays open');
  await sign('Light mode').click();
  await mode('light', 'Dark mode', 'in the menu that stays open');
  await button('Collapse sidebar').click();
  await page.mouse.move(900, 300);
  await isNarrow(true);
  await button('Settings').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), 'Dark mode');
  await page.keyboard.press('Enter');
  await mode('dark', 'Light mode', 'with the keyboard');
  assert.equal(await focused(), 'Light mode', 'The keyboard stays on it');
  await page.keyboard.press('Space');
  await mode('light', 'Dark mode', 'with the keyboard');

  await page.locator('.ws-sidebar').hover();
  await isNarrow(false);
  await button('Hide sidebar').click();
  await becomes(focused, 'Open sidebar', 'The button that brings it back has the keyboard');
  await mode('light', 'Dark mode', 'in the top line');
  await sign('Dark mode').press('Enter');
  await mode('dark', 'Light mode', 'in the top line');
  assert.equal(await focused(), 'Light mode', 'The keyboard stays on it in the top line');
  // A sidebar that was opened for a moment stays open for it, and gives the keyboard back.
  await button('Open sidebar').press('Enter');
  await sign('Light mode').press('Enter');
  await mode('light', 'Dark mode', 'in the sidebar over the page');
  assert.equal(await focused(), 'Dark mode', 'The keyboard stays on it over the page');
  await button('Close sidebar').press('Enter');
  await becomes(focused, 'Open sidebar', 'The keyboard is back where it was');

  // Of two quick presses the second one counts. This asks for the second page in the very moment the
  // one before has left. On a slow device that happens by chance, and then an old page once stayed
  // on the screen until the app was loaded again.
  await page.evaluate(() => { location.hash = 'about'; });
  await arrive(page, 'about');
  await page.evaluate(() => new Promise(resolve => {
    const go = view => {
      history.replaceState(null, '', '#' + view);
      dispatchEvent(new HashChangeEvent('hashchange'));
    };
    const before = document.querySelector('.page.about');
    let leaving = false;
    const look = () => {
      const moving = before.isConnected && before.getAnimations().length > 0;
      if (!before.isConnected || (leaving && !moving)) {
        go('reminder');
        return resolve();
      }
      leaving = moving;
      requestAnimationFrame(look);
    };
    go('notes');
    requestAnimationFrame(look);
  }));
  await page.locator('.page[aria-label="Reminder"]').waitFor();
  assert.equal(await page.locator('.ws-stage-body .page').count(), 1, 'Only one page is on the screen');
  await context.close();
  console.log('One press does one thing passed');
}

/** Somebody has made the letters of their phone much bigger. Words side by side do not touch, and none is cut off. */
async function bigLetters(browser, origin, errors) {
  for (const [width, height, size] of [[390, 844, 200], [320, 640, 150], [320, 640, 100]]) {
    const context = await openContext(browser, origin, errors, { viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(`${origin}/#pomodoro`);
    await page.locator('.timer').waitFor();
    await page.evaluate(percent => { document.documentElement.style.fontSize = `${percent}%`; }, size);
    const wrong = () => page.evaluate(() => {
      const rows = ['.ws-mobile-tab > span:last-child', '[role=tablist] > [role=tab]'].map(row => [...document.querySelectorAll(row)]
        .filter(word => word.checkVisibility()).map(word => {
          const letters = document.createRange();
          letters.selectNodeContents(word);
          const { left, right } = letters.getBoundingClientRect();
          return { name: word.textContent, left, right };
        }));
      return [...rows.map((row, i) => (row.length < 3 ? `row ${i} is not there` : '')), ...rows.flatMap(row => row.map(({ name, left, right }, i) =>
        (left < (i ? row[i - 1].right + 2 : 0) || right > innerWidth ? name : '')))].filter(Boolean);
    });
    await becomes(wrong, [], `At ${width} pixels with letters of ${size} % the words side by side have room`);
    await context.close();
  }
}

export async function checkLook(browser, origin) {
  const errors = [];
  await Promise.all([noFlash, staysInside, staysInsideOnPhones, roomForFingers, writing, writingOnPhones, pressing, bigLetters].map(check => check(browser, origin, errors)));
  assert.deepEqual(errors, []);
}
