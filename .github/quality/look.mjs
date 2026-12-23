import assert from 'node:assert/strict';

// What people notice before they do anything: colours that change under them, boxes that are not
// next to their words, a page that slides sideways, and letters that land in the wrong place.
const NOTES = 'karthik_playground_notes_v1';
const REMINDERS = 'karthik_playground_reminders_v1';
const SETTINGS = 'karthik_playground_settings_v1';
const PAGES = ['home', 'reminder', 'notes', 'pomodoro', 'settings', 'about'];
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
    // The app's own code arrives late, as on a slow connection.
    let deliver;
    const held = new Promise(resolve => { deliver = resolve; });
    await page.route('**/assets/*.js', async route => { await held; await route.continue(); });
    await page.goto(origin + '/#notes', { waitUntil: 'commit' });
    await page.waitForFunction(() => document.body?.dataset.activeMode && document.styleSheets.length &&
      getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)');
    const before = await page.evaluate(colours);
    assert.equal(await page.locator('.ws-shell').count(), 0, 'The app has not started yet');
    deliver();
    await page.locator('.ws-shell').waitFor();
    assert.deepEqual(await page.evaluate(colours), before, `No change of colours at the start: ${device}, ${look?.palette ?? 'nothing chosen'}`);
    seen.add(before.backgroundColor);
    await context.close();
  }
  assert.equal(seen.size, 4, 'Four different looks were compared');
  console.log('The right colours from the first moment passed');
}

/** Every page keeps to the width of the screen, from a small phone to a wide window. */
async function staysInside(browser, origin, errors) {
  const context = await openContext(browser, origin, errors, { saved: { [NOTES]: notes } });
  const page = await context.newPage();
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const view of PAGES) {
      await page.goto(`${origin}/#${view}`);
      await page.locator(`body[data-view="${view}"] .ws-shell`).waitFor();
      await page.locator('.ws-stage-body > *').first().waitFor();
      const wide = await page.evaluate(() => {
        const body = document.querySelector('.ws-stage-body');
        return Math.max(document.documentElement.scrollWidth - innerWidth, body.scrollWidth - body.clientWidth);
      });
      assert(wide <= 1, `${view} is ${wide}px too wide at ${width}`);
    }
  }
  await context.close();
  console.log('Every page keeps to the width of the screen passed');
}

/** What people press often reacts over at least 40 pixels, also where it looks smaller. */
async function roomForFingers(browser, origin, errors) {
  const step = (id, completed = false) => ({ id, title: 'Step ' + id, completed, createdAt: lastWeek });
  const reminder = (id, subReminders = []) => ({
    id, title: 'Reminder ' + id, tag: 'Home', completed: false, createdAt: lastWeek, subReminders,
    schedule: { frequency: 'daily', date: '2026-01-05', time: '08:00' }
  });
  const context = await openContext(browser, origin, errors, {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    saved: { [NOTES]: notes, [REMINDERS]: [reminder('one', [step('a', true), step('b'), step('c')]), reminder('two')] }
  });
  const page = await context.newPage();
  const tooSmall = async place => {
    const small = await page.evaluate(async () => {
      const found = [];
      for (const part of document.querySelectorAll('.btn, .icon-btn, .chip, .seg > button, .menu-item, .tick, .switch, .field, .field-box > input, .note-editor li > label > input, .briefing-point-btn, .ws-mobile-dock button')) {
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
    });
    assert.deepEqual(small, [], 'Easy to press: ' + place);
  };
  for (const view of PAGES) {
    await page.goto(`${origin}/#${view}`);
    await page.locator(`body[data-view="${view}"] .ws-shell`).waitFor();
    await page.locator('.ws-stage-body > *').first().waitFor();
    if (view === 'reminder') await page.getByText('Step b').waitFor();
    if (view === 'notes') await page.locator('.note-library-card').first().waitFor();
    await tooSmall(view);
  }
  await page.goto(origin + '/#notes');
  await page.locator('.note-library-title').getByText('Packing', { exact: true }).click();
  await page.locator('.note-reader-body').getByText('First line').waitFor();
  await tooSmall('reading a note');
  await page.getByRole('button', { name: 'Edit note' }).click();
  await page.locator('.ProseMirror[contenteditable=true]').waitFor();
  await tooSmall('writing a note');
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
    await line.click({ position: { x: 1, y: 8 } });
    await page.keyboard.type('Oh, ', { delay: 25 });
    await page.keyboard.type('see https://example.com now. ', { delay: 5 });
    assert.equal(await line.innerText(), 'Oh, see https://example.com now. First line', title);
    await leave();
    assert.match((await stored(title)).html, /^<p>Oh, see https:\/\/example\.com now\. First line<\/p>/, title + ' is saved');
  }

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
  assert.deepEqual(await ticks('Packing'), [true, true, false, false, false]);
  await boxes.nth(3).focus();
  await page.keyboard.press('Space');
  assert.deepEqual(await ticks('Packing'), [true, true, false, true, false]);
  assert(await boxes.nth(3).evaluate(box => box === document.activeElement), 'The keyboard stays on the box');
  await page.locator('.note-reader-body p').first().click();
  await page.keyboard.type('nothing');
  assert(!(await stored('Packing')).html.includes('nothing'));
  await page.reload();
  await read('Packing');
  assert.deepEqual(await boxes.evaluateAll(all => all.map(box => box.checked)), [true, true, false, true, false]);
  await context.close();
  console.log('Writing in place, unchanged when only opened, checklists and ticking while reading passed');
}

export async function checkLook(browser, origin) {
  const errors = [];
  await Promise.all([noFlash, staysInside, roomForFingers, writing].map(check => check(browser, origin, errors)));
  assert.deepEqual(errors, []);
}
