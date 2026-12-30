import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openGuest, unfoldAll, untilSettled } from './notes.mjs';

// One open note. It is one sheet to read and to write: pressing "Edit" moves no word, only the tools
// come. On phones they stand at the bottom, above the keyboard. The workspace is a guest with made-up
// notes.

const NOTES = 'karthik_playground_notes_v1';
const REMINDERS = 'karthik_playground_reminders_v1';
const lastWeek = Date.UTC(2026, 0, 5);
const note = (title, html) => ({ id: title, title, html, createdAt: lastWeek, updatedAt: lastWeek });
const box = (words, isDone = false) =>
  `<li data-checked="${isDone}" data-type="taskItem"><label><input type="checkbox"${isDone ? ' checked' : ''}><span></span></label><div><p>${words}</p></div></li>`;
const lines = count => Array.from({ length: count }, (_, at) => `<p>Line ${at} of a long note about the garden</p>`).join('');

/** Everything a note can contain. It ends with a list: behind that the editor needs an empty line of its own. */
export const saved = () => [
  note('Weekend at the lake, with everything that has to be packed and done before', '<h1>Where we go</h1><p>Two nights by the lake, leaving on Friday after work. The drive takes about <strong>three hours</strong>, so we should stop once for food.</p>'
    + `<ul data-type="taskList">${box('Warm jackets', true)}${box('Phone chargers and the small speaker for the evening')}</ul>`
    + '<h2>Food</h2><ul><li><p>Bread</p><ul><li><p>With seeds</p></li></ul></li><li><p>Tea</p></li></ul>'
    + '<blockquote><p>Bring something warm.</p></blockquote><pre><code>B 27, exit 4</code></pre><ol><li><p>Pack</p></li><li><p>Go</p></li></ol>'),
  note('Long', lines(60)),
  note('Garden', '<p>Call the bank on Monday</p><ul><li><p>Buy soil tomorrow</p></li><li><p>Water the tomatoes</p></li></ul>'),
  note('Tomatoes', '<p>Water the tomatoes every evening, never at noon</p>')
];
const [WEEKEND] = saved().map(({ title }) => title);

/** One change is saved. When several come at once, this can be true while older ones are still being written. */
const isSaved = page => page.waitForFunction(() => !localStorage.getItem('karthik_pg_pending_idb_v1'));

const COMPUTER = { viewport: { width: 1440, height: 900 } };
const TABLET = { viewport: { width: 834, height: 1112 }, hasTouch: true, isMobile: true };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SMALL_PHONE = { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true };

export async function checkOpenNote(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([
    ...[COMPUTER, { viewport: { width: 1000, height: 700 } }, TABLET, PHONE].map(screen => oneSheet(browser, origin, screen)),
    ...[{ viewport: { width: 1280, height: 900 } }, SMALL_PHONE].map(screen => emptyPaper(browser, origin, screen)),
    inTheTopLine(browser, origin),
    aboveTheKeyboard(browser, origin),
    withTheTools(browser, origin),
    withStars(browser, origin),
    changedElsewhere(browser, origin),
    withKeys(browser, origin),
    fromTheMenu(browser, origin)
  ]);
  console.log('One open note: one sheet to read and to write, the tools, stars that stay, only keys, the keyboard of a phone, changes from another tab and its menu passed');
}

/** Opens Notes for a guest, with the tools to read a note and to write in it. */
export async function openNotes(browser, origin, screen, notes = saved()) {
  const guest = await openGuest(browser, origin, screen, notes);
  const { page } = guest;
  const press = (name, options) => page.getByRole('button', { name, exact: true, ...options }).click();
  return {
    ...guest,
    press,
    sheet: page.locator('.ProseMirror'),
    async read(title) {
      await page.locator('.note-library-title').getByText(title, { exact: true }).click();
      await page.locator('.note-reader-body').waitFor();
      // The title has arrived, and what belongs to the note is there.
      await page.waitForTimeout(600);
    },
    async write() {
      await press('Edit note');
      await page.locator('.ProseMirror[contenteditable=true]').waitFor();
      await page.waitForTimeout(350);
    },
    /** Puts the cursor in front of these words or behind them. The keys for that differ between computers. */
    async putCursor(words, behind = true) {
      const line = page.locator('.ProseMirror p').filter({ hasText: words }).last();
      const { width } = await line.boundingBox();
      await line.click({ position: { x: behind ? width - 2 : 1, y: 10 } });
    },
    scrolled: () => page.locator('.ws-stage-body').evaluate(body => Math.round(body.scrollTop)),
    /** Where the cursor stands on the screen. */
    cursor: () => page.evaluate(() => {
      const { top, bottom } = getSelection().getRangeAt(0).getBoundingClientRect();
      if (top === bottom) throw new Error('The cursor is not in a line with words');
      return { top, bottom };
    }),
    reminders: () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]'), REMINDERS),
    stored: title => page.evaluate(([key, title]) => JSON.parse(localStorage.getItem(key)).find(one => one.id === title), [NOTES, title])
  };
}

/** The place of every word on the page, and the letters of the title. */
export const places = page => page.evaluate(() => {
  const at = part => Object.values(part.getBoundingClientRect().toJSON()).slice(0, 4).map(Math.round).join();
  const words = [...document.querySelectorAll('.ProseMirror :is(h1, h2, p, pre, input)')]
    .filter(part => part.textContent || part.matches('input'))
    .map(part => {
      const range = document.createRange();
      range.selectNodeContents(part);
      // The bell behind a line is not a word. On phones it goes while somebody writes.
      const bell = part.querySelector(':scope > .line-remind');
      if (bell) range.setEndBefore(bell);
      return `${range.toString().slice(0, 12) || 'box'} ${at(part.matches('input') ? part : range)}`;
    });
  const title = document.querySelector('.note-title');
  const { fontFamily, fontSize, fontWeight, letterSpacing, lineHeight, color } = getComputedStyle(title.querySelector('textarea') ?? title);
  return [
    `title ${at(title)} ${[fontFamily, fontSize, fontWeight, letterSpacing, lineHeight, color]}`,
    ...['.note-meta', '.note-after', '.note-edit', '.page-back'].map(part => `${part} ${at(document.querySelector(part))}`.replace(/,[^,]+$/, '')),
    ...words
  ];
});

/** Runs in the page. The browser of these tests cannot listen, so this hears whatever a test gives to `hear`. */
function listen() {
  window.SpeechRecognition = class {
    get processLocally() { return true; }
    set processLocally(_on) { /* It never leaves the device. */ }
    start() {
      const results = [];
      window.hear = (transcript, isFinal) => {
        if (!results.length || results.at(-1).isFinal) results.push({});
        results[results.length - 1] = { isFinal, length: 1, 0: { transcript } };
        this.onresult({ resultIndex: results.length - 1, results });
      };
      this.onstart();
    }
    stop() { window.hear = null; }
    abort() { window.hear = null; }
  };
}

/** Pressing "Edit" and "Done" moves no word and does not scroll. */
async function oneSheet(browser, origin, screen) {
  const { page, read, write, press, scrolled, cursor, done } = await openNotes(browser, origin, screen);
  const width = screen.viewport.width;
  const back = () => press('Back to Notes');
  await read(WEEKEND);
  const reading = await places(page);
  await write();
  assert.deepEqual(await places(page), reading, `Pressing "Edit" moves no word at ${width}`);
  await press('Done');
  await page.waitForTimeout(350);
  assert.deepEqual(await places(page), reading, `Pressing "Done" moves no word at ${width}`);
  await back();

  // Somewhere in the middle of a long note, the first line in sight is where the cursor goes.
  await read('Long');
  await page.locator('.ws-stage-body').evaluate(body => { body.scrollTop = 700; });
  await write();
  assert.equal(await scrolled(), 700, 'The page stays where it was read');
  const { top, bottom } = await cursor();
  const { y, height } = await page.locator('.ws-stage-body').boundingBox();
  assert(top >= y - 1 && bottom <= y + height, `The cursor is in sight at ${width}`);
  await page.keyboard.type('Here. ');
  assert.equal(await scrolled(), 700, 'Writing there does not scroll');
  await press('Done');
  assert.equal(await scrolled(), 700);
  await back();
  await done();
}

/** Runs in the page. Remembers how far the paper reached while somebody writes, and what can be pressed on it. */
function watchThePaper() {
  window.onThePaper = [];
  let end = 0;
  const look = () => {
    const paper = document.querySelector('.ProseMirror[contenteditable=true]');
    if (!paper) end = 0;
    else {
      const { bottom, right } = paper.getBoundingClientRect();
      end = Math.max(end, bottom);
      for (const part of document.querySelectorAll('.note-after :is(button, input, [role=button])')) {
        const { top, left, height } = part.getBoundingClientRect();
        // In a wide window it stands beside the paper, like in the margin of a book.
        if (height && top < end && left < right) window.onThePaper.push(`${part.textContent || part.ariaLabel}: ${Math.round(top)} of ${Math.round(end)}`);
      }
    }
    requestAnimationFrame(look);
  };
  look();
}

/** What is found while somebody writes comes below the empty paper. Whoever presses there writes on, and opens no other note. */
async function emptyPaper(browser, origin, screen) {
  const { page, press, read, write, sheet, stored, done } = await openNotes(browser, origin, screen, [
    note('Garden', '<p>Water the tomatoes</p>'),
    note('Tomatoes', '<p>Water the tomatoes every evening, never at noon</p>'),
    note('Alone', '<p>Something else</p>')
  ]);
  const width = screen.viewport.width;
  const related = page.locator('.related-note').first();
  const nothingOnIt = async when => assert.deepEqual(await page.evaluate(() => [...new Set(window.onThePaper)]), [], `${when} at ${width}`);
  const pressThePaper = async () => {
    const { x, y, height } = await sheet.boundingBox();
    assert(height > screen.viewport.height * 0.4, `There is paper to press on at ${width}`);
    await page.mouse.click(x + 120, y + height - 12);
  };
  await page.evaluate(watchThePaper);

  // Whoever is quick presses "Edit" before the related notes are there.
  await page.evaluate(() => {
    const opening = new MutationObserver(() => {
      const edit = document.querySelector('[aria-label="Edit note"]');
      if (!edit) return;
      opening.disconnect();
      edit.click();
    });
    opening.observe(document.body, { childList: true, subtree: true });
    [...document.querySelectorAll('.note-library-title')].find(({ textContent }) => textContent === 'Garden').click();
  });
  await page.locator('.ProseMirror[contenteditable=true]').waitFor();
  await related.waitFor();
  await nothingOnIt('Related notes that come right after "Edit"');
  await pressThePaper();
  await page.keyboard.type(' and more');
  assert.match(await sheet.innerText(), /Water the tomatoes and more/);
  // To read, it stands right below the words again.
  await press('Done');
  await page.waitForTimeout(500);
  const [text, first] = await Promise.all([sheet.boundingBox(), related.boundingBox()]);
  assert(first.y - text.y - text.height < 80, `No room is left empty at ${width}`);
  await press('Back to Notes');

  // They can also come in the middle of writing, and so can the offer below a checklist.
  await read('Alone');
  await write();
  await press('Checklist');
  await page.keyboard.type(' for the tomatoes', { delay: 30 });
  await page.getByRole('button', { name: 'Make a reminder from the checklist' }).waitFor();
  await related.waitFor();
  await nothingOnIt('What is found while somebody writes');

  // With a mouse one points at a related note to see the words it shares. A finger cannot do that. There they
  // are marked until "Done", also after a finger was on a note. Writing goes on where the cursor is.
  const marked = async (words, when) =>
    assert.deepEqual(await page.locator('.note-live-match-word').allInnerTexts(), words, `Shared words ${when} at ${width}`);
  const byThemselves = screen.hasTouch ? ['tomatoes'] : [];
  await marked(byThemselves, 'while somebody writes');
  await related.dispatchEvent('pointerover');
  await marked(['tomatoes'], 'of the note one points at');
  await related.dispatchEvent('pointerout');
  await marked(byThemselves, 'when nobody points any more');
  await page.keyboard.type(' and more');
  await isSaved(page);
  assert.match((await stored('Alone')).html, /Something else for the tomatoes and more</);
  await press('Done');
  await marked([], 'after "Done"');
  await done();
}

/** The title of an open note has the keyboard. On the way back its line in the list has it again. */
async function withKeys(browser, origin) {
  const notes = Array.from({ length: 30 }, (_, at) => note(`Note ${at}`, lines(30)));
  const { page, row, press, scrolled, done } = await openNotes(browser, origin, { viewport: { width: 1280, height: 800 } }, notes);
  const line = row('Note 20').locator('.note-library-title');
  const title = page.getByRole('heading', { name: 'Note 20', level: 1 });
  const holds = async (part, hasRing, when) => {
    await part.waitFor();
    assert.deepEqual(await part.evaluate(el => [document.activeElement === el, el.matches(':focus-visible')]), [true, hasRing], when);
  };
  const walkTo = async (name, most) => {
    const button = page.getByRole('button', { name, exact: true });
    for (let step = 0; step < most; step++) {
      await page.keyboard.press('Shift+Tab');
      if (await button.evaluate(el => document.activeElement === el)) return;
    }
    assert.fail(`${name} is more than ${most} steps away from the title`);
  };
  await unfoldAll(page);
  await line.scrollIntoViewIfNeeded();
  const place = await scrolled();
  assert(place > 0, 'The list is scrolled');

  // Whoever uses the mouse sees no ring.
  await line.click();
  await holds(title, false, 'A click opens a note, and its title has the keyboard');
  assert.equal(await scrolled(), 0, 'The note begins at its top');
  await press('Back to Notes');
  await holds(line, false, 'On the way back its line has the keyboard');
  assert.equal(await scrolled(), place, 'The list is where it was');

  // With keys the ring shows where one is, and the buttons of the note are near.
  await page.keyboard.press('Enter');
  await holds(title, true, 'Enter opens a note, and the ring is around its title');
  await walkTo('Edit note', 3);
  await walkTo('Back to Notes', 3);
  await page.keyboard.press('Enter');
  await holds(line, true, 'On the way back the ring is around its line');
  assert.equal(await scrolled(), place, 'The list is where it was, also with keys');
  await done();
}

/** On a computer the tools stand in the top line, in every width and with every menu. */
async function inTheTopLine(browser, origin) {
  const { page, read, write, press, done } = await openNotes(browser, origin, COMPUTER);
  for (const menu of ['pinned', 'auto', 'hidden']) {
    await page.evaluate(menu => localStorage.setItem('workspace.sidebar.mode', menu), menu);
    await page.reload();
    await read('Garden');
    assert.equal(await page.getByRole('group', { name: 'Formatting' }).count(), 0, 'No tools while somebody reads');
    await write();
    for (const width of [960, 1040, 1180, 1280, 1440, 1710]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(120);
      const { over, hidden, end } = await page.evaluate(() => {
        const seen = [...document.querySelectorAll('.page-back, .doc-toolbar > button, .page-actions > :not(.doc-toolbar)')]
          .map(part => part.getBoundingClientRect()).filter(({ width }) => width);
        const tools = document.querySelector('.doc-toolbar');
        return {
          over: seen.slice(1).filter(({ left }, before) => left < seen[before].right - 0.5).length,
          hidden: tools.scrollWidth - tools.clientWidth, end: seen.at(-1).right - innerWidth
        };
      });
      assert.deepEqual([over, Math.max(0, hidden), Math.max(0, end)], [0, 0, 0], `All tools have their place at ${width} with the menu "${menu}"`);
      // What belongs to the note stands beside the words where there is room, and below them otherwise.
      const [text, after] = await Promise.all(['.ProseMirror', '.note-after'].map(part => page.locator(part).boundingBox()));
      const isBeside = await page.locator('.ws-stage').evaluate(stage => stage.clientWidth >= 1160);
      assert(isBeside ? after.x > text.x + text.width && after.y < text.y + 40 : after.y >= text.y + text.height, `The margin of the note at ${width}`);
    }
    await page.setViewportSize(COMPUTER.viewport);
    await press('Done');
    await press('Back to Notes');
  }
  await done();
}

/** The keyboard of a phone lies over the page. The tools stand right above it, and so does the cursor. */
async function aboveTheKeyboard(browser, origin) {
  const { page, read, write, press, cursor, said, done } = await openNotes(browser, origin, PHONE);
  const { height } = PHONE.viewport;
  /** There is no real one here, so the page is told how much of it can be seen. */
  const keyboard = async covers => {
    await page.evaluate(seen => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => seen });
      visualViewport.dispatchEvent(new Event('resize'));
    }, height - covers);
    await page.waitForTimeout(80);
  };
  const place = async part => {
    const { y, height } = await page.locator(part).boundingBox();
    return { top: Math.round(y), bottom: Math.round(y + height) };
  };
  const dock = page.locator('.ws-mobile-dock');
  const [{ top: dockTop }, page0] = [await place('.ws-mobile-dock'), await place('.ws-stage-body')];
  await read('Long');
  await write();
  assert.equal(await dock.isVisible(), false, 'The tools take the place of the five buttons');
  assert.deepEqual([await place('.doc-toolbar'), await place('.ws-stage-body')], [{ top: dockTop, bottom: height }, page0]);

  await page.locator('.ProseMirror p').nth(18).tap();
  for (const covers of [336, 291]) {
    await keyboard(covers);
    const tools = await place('.doc-toolbar');
    assert.equal(tools.bottom, height - covers, 'The tools stand right above the keyboard');
    assert.equal((await place('.ws-stage-body')).bottom, tools.top, 'The page ends above the tools');
    await page.keyboard.type('and more ');
    assert((await cursor()).bottom <= tools.top, 'The words that are written stay in sight');
  }
  // Swiping leads to the tools that do not fit, and what is said stands above them.
  const remind = page.getByRole('button', { name: 'Remind', exact: true });
  await remind.scrollIntoViewIfNeeded();
  await remind.tap();
  await said.getByText('Added to Reminders').waitFor();
  assert((await place('.said')).bottom <= (await place('.doc-toolbar')).top, 'What is said does not cover the tools');
  assert.equal(await page.evaluate(() => document.activeElement.className.includes('ProseMirror')), true, 'A tool leaves the cursor in the text');

  await page.evaluate(listen);
  await page.getByRole('button', { name: 'Dictate', exact: true }).tap();
  await page.locator('.note-voice').getByText('Listening…').waitFor();
  const [voice, tools] = [await place('.note-voice'), await place('.doc-toolbar')];
  assert(voice.bottom <= tools.top && voice.top > tools.top - 80, 'What is heard shows right above the tools');
  for (const words of ['new line and', 'new line then', 'new line home']) await page.evaluate(words => window.hear(words, true), words);
  await page.waitForTimeout(150);
  assert((await cursor()).bottom <= (await place('.note-voice .notice')).top, 'And the words are written above it');

  await keyboard(0);
  assert.equal((await place('.doc-toolbar')).bottom, height);
  await press('Done');
  await dock.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--keyboard')), '');
  await done();
}

/** Marked words, lists, Undo, and speaking. */
async function withTheTools(browser, origin) {
  const { page, read, write, press, sheet, putCursor, said, reminders, stored, done } = await openNotes(browser, origin, COMPUTER);
  await read('Garden');
  await write();
  await putCursor('Call the bank on Monday');
  for (const _letter of ' on Monday') await page.keyboard.press('ArrowLeft');
  for (const _letter of 'the bank') await page.keyboard.press('Shift+ArrowLeft');
  await press('Remind');
  await said.getByText('Added to Reminders').waitFor();
  await putCursor('Buy soil tomorrow');
  await press('Remind');
  await page.locator('.note-linked').nth(1).waitFor();
  const made = (await reminders()).map(({ title, schedule, sourceNoteId }) => [title, Boolean(schedule?.date), sourceNoteId]).sort();
  assert.deepEqual(made, [['Buy soil', true, 'Garden'], ['The bank', false, 'Garden']], 'The marked words and the line, with its day');
  // Their tick is the one of the reminder itself.
  await page.getByRole('checkbox', { name: 'Toggle linked reminder: Buy soil' }).click();
  await page.locator('.note-linked.is-done').getByText('Buy soil').waitFor();
  assert.equal((await reminders()).find(({ title }) => title === 'Buy soil').completed, true);

  // Undo belongs to the words while somebody writes, also when something else could be taken back.
  await press('More');
  await press('Pin to top');
  await said.getByRole('button', { name: 'Undo' }).waitFor();
  await putCursor('Water the tomatoes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Harvest', { delay: 30 });
  await isSaved(page);
  await press('Move in');
  assert.match((await stored('Garden')).html, /Water the tomatoes<\/p><ul><li><p>Harvest/);
  for (let steps = 0; steps < 6 && (await sheet.innerText()).includes('Harvest'); steps++) await page.keyboard.press('ControlOrMeta+z');
  assert(!(await stored('Garden')).html.includes('Harvest'));
  assert.equal((await stored('Garden')).pinned, true, 'The pin is still there');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await sheet.getByText('Harvest').waitFor();
  // Escape does not leave the text.
  await page.keyboard.press('Escape');
  await page.keyboard.type('!');
  assert(await page.locator('.ProseMirror[contenteditable=true]:focus').count());

  // What the app hears stands in the empty space below the text, so no word moves until it is written.
  const before = await places(page);
  await page.evaluate(listen);
  await press('Dictate');
  await page.locator('.note-voice').getByText('Listening…').waitFor();
  await page.evaluate(() => window.hear('and then we take the long way home '.repeat(6) + 'past the harbour', false));
  await page.locator('.note-voice').getByText('past the harbour').waitFor();
  assert.deepEqual(await places(page), before, 'Listening moves nothing');
  const [line, words] = await Promise.all(['.notice-text', '.note-heard'].map(part => page.locator('.note-voice ' + part).boundingBox()));
  assert(words.x < line.x && Math.abs(words.x + words.width - line.x - line.width) <= 1 && words.height < 30, 'Of a long sentence the last words show, on one line');
  await page.evaluate(() => window.hear('and then home', true));
  await sheet.getByText('And then home').waitFor();
  await press('Done');
  await page.locator('.note-voice').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.hear), null, 'Nobody listens any more');
  await done();
}

/** Stars make words slanted or bold when they touch them. Everywhere else they are what somebody wrote. */
async function withStars(browser, origin) {
  const { page, read, write, sheet, stored, done } = await openNotes(browser, origin, COMPUTER, [note('Sums', '<p>Sums</p>')]);
  const paste = (kind, words) => sheet.evaluate((paper, [kind, words]) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(kind, words);
    paper.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, [kind, words]);
  await read('Sums');
  await write();
  await page.keyboard.press('Enter');
  await page.keyboard.type('5 * 3 * 2 = 30, *slanted* and **bold**', { delay: 15 });
  await page.keyboard.press('Enter');
  await paste('text/plain', 'Beds: 2 * 4 m and 3 * 5 m, *really*');
  await page.keyboard.press('Enter');
  await paste('text/html', '<p>Delete *.txt and *.doc</p>');
  await page.keyboard.press('Enter');
  await page.keyboard.type('* milk', { delay: 15 });
  await isSaved(page);
  assert.equal((await stored('Sums')).html, '<p>Sums</p><p>5 * 3 * 2 = 30, <em>slanted</em> and <strong>bold</strong></p>'
    + '<p>Beds: 2 * 4 m and 3 * 5 m, <em>really</em></p><p>Delete *.txt and *.doc</p><ul><li><p>milk</p></li></ul>');
  await done();
}

/** Another tab changes the note that is open here. */
async function changedElsewhere(browser, origin) {
  const { page, read, write, sheet, putCursor, cursor, stored, done } = await openNotes(browser, origin, COMPUTER);
  await read('Long');
  await page.locator('.ws-stage-body').evaluate(body => { body.scrollTop = 500; });
  await write();
  await putCursor('Line 25 ');
  const before = await cursor();

  const other = await page.context().newPage();
  await other.goto(origin + '/#notes');
  await other.locator('.note-library-title').getByText('Long', { exact: true }).click();
  await other.getByRole('button', { name: 'Edit note' }).click();
  await untilSettled(other);
  await other.locator('.ProseMirror p').first().click({ position: { x: 1, y: 10 } });
  for (const words of ['One', 'Two', 'Three']) {
    await other.keyboard.insertText(words);
    await other.keyboard.press('Enter');
  }
  await isSaved(other);
  await other.close();
  await sheet.getByText('Three', { exact: true }).waitFor({ state: 'attached' });
  assert(Math.abs((await cursor()).top - before.top) <= 1, 'The line somebody writes in stays where it is');
  await page.keyboard.type(', still here', { delay: 30 });
  await isSaved(page);
  assert.match((await stored('Long')).html, /^<p>One<\/p><p>Two<\/p><p>Three<\/p><p>Line 0 .*<p>Line 25 of a long note about the garden, still here<\/p>/);
  await done();
}

/** Downloading only this note, the Recycle Bin, deleting with Undo, and a title that leaves nothing behind when it travelled. */
async function fromTheMenu(browser, origin) {
  const { page, row, read, write, press, sheet, stored, said, found, done } = await openNotes(browser, origin, COMPUTER);
  await read('Garden');
  const styles = () => page.locator('.note-title, .note-library-title').evaluateAll(all => all.map(title => title.getAttribute('style')).filter(Boolean));
  assert.deepEqual(await styles(), [], 'The title has arrived');
  await press('More');
  const [download] = await Promise.all([page.waitForEvent('download'), press('Markdown')]);
  const file = await readFile(await download.path(), 'utf8');
  assert(file.includes('Buy soil tomorrow') && !file.includes('Line 0') && !file.includes('Two nights'), 'Only this note is downloaded');

  // To the Recycle Bin and back: whoever was writing goes on.
  await write();
  await press('More');
  await page.locator('.menu-item').getByText('Recycle Bin').click();
  await page.getByText('The Recycle Bin is empty').waitFor();
  await press('Back to Notes');
  await sheet.waitFor();
  await page.keyboard.type(' twice', { delay: 30 });
  await isSaved(page);
  assert.match((await stored('Garden')).html, /<p>Water the tomatoes twice<\/p>/);
  await press('Done');

  await press('Back to Notes');
  await found('Garden');
  await page.waitForTimeout(400);
  assert.deepEqual(await styles(), [], 'And it has gone back');

  await read('Garden');
  await press('More');
  await press('Delete note: Garden');
  await row('Garden').waitFor({ state: 'detached' });
  await said.getByText('Moved to the Recycle Bin: Garden').waitFor();
  await page.keyboard.press('ControlOrMeta+z');
  await found('Garden');
  await done();
}
