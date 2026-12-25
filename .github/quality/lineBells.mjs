import assert from 'node:assert/strict';
import { openNotes } from './openNote.mjs';

// The quiet bell behind each open line of a checklist. It makes a reminder of the line and asks when, right
// below it. Writing goes on as if it was not there, and what is saved or copied never knows of it.

const lastWeek = Date.UTC(2026, 0, 5);
const list = (...lines) => `<ul data-type="taskList">${lines.join('')}</ul>`;
const box = (words, { isDone = false, below = '' } = {}) =>
  `<li data-checked="${isDone}" data-type="taskItem"><label><input type="checkbox"${isDone ? ' checked="checked"' : ''}><span></span></label><div><p>${words}</p>${below}</div></li>`;
const LONG = 'Phone chargers, the small speaker for the kitchen and the long cable that we forgot the last time we went there';
const trip = () => [{
  id: 'Trip', title: 'Trip', createdAt: lastWeek, updatedAt: lastWeek,
  html: '<p>Two nights by the lake</p>'
    + list(box('Warm jackets', { isDone: true }), box('Buy soil'), box(LONG), box('Food', { below: list(box('Bread')) }), box('Board game'))
    + '<p>That is all.</p>'
}];

const COMPUTER = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SMALL_PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true };

export async function checkLineBells(browser, origin) {
  // Each walk has a workspace of its own, so all of them can go at the same time.
  await Promise.all([
    ...[COMPUTER, PHONE, SMALL_PHONE].map(screen => pressing(browser, origin, screen)),
    withTheMouse(browser, origin),
    writing(browser, origin),
    writingOnAPhone(browser, origin)
  ]);
  console.log('Bells behind the lines of a checklist: where they stand, asking when, and writing around them passed');
}

async function openTrip(browser, origin, screen) {
  const guest = await openNotes(browser, origin, screen, trip());
  const { page } = guest;
  await guest.read('Trip');
  return {
    ...guest,
    bell: words => page.getByRole('button', { name: new RegExp(`(Make a|Change the) reminder: ${words}`) }),
    question: page.getByRole('group', { name: 'When', exact: true }),
    /** Whose bell can be seen now. */
    seen: () => page.locator('.line-bell').evaluateAll(bells => bells
      .filter(bell => bell.getClientRects().length && Number(getComputedStyle(bell).opacity) > 0.3)
      .map(bell => bell.getAttribute('aria-label').replace(/^.*?: /, ''))),
    /** The place of every word in the text. */
    places: () => page.locator('.ProseMirror p').evaluateAll(lines => lines.map(line => {
      const words = document.createRange();
      words.selectNodeContents(line.firstChild);
      return [...words.getClientRects()].map(({ left, top, width }) => [left, top, width].map(Math.round).join()).join(' ');
    })),
    async fits() {
      const isInside = await page.evaluate(() => {
        const body = document.querySelector('.ws-stage-body');
        return body.scrollWidth <= body.clientWidth && document.documentElement.scrollWidth <= innerWidth;
      });
      assert(isInside, 'Nothing stands outside of the screen');
    }
  };
}

/** Making a reminder, choosing a day, taking it away. The words above never move, the ones below come back. */
async function pressing(browser, origin, screen) {
  const { page, bell, question, press, places, fits, stored, reminders, done, read, said } = await openTrip(browser, origin, screen);
  const [before, words] = [await stored('Trip'), await places()];

  for (const text of ['Buy soil', LONG, 'Bread']) {
    const stands = await bell(text).evaluate(el => {
      const line = document.createRange();
      line.selectNodeContents(el.closest('p').firstChild);
      const [last, own] = [[...line.getClientRects()].at(-1), el.getBoundingClientRect()];
      return { behind: own.left - last.right, lower: (own.top + own.bottom - last.top - last.bottom) / 2 };
    });
    assert(Math.abs(stands.behind - 8) < 2 && Math.abs(stands.lower) < 2, `The bell stands right behind "${text}": ${JSON.stringify(stands)}`);
  }

  await bell('Buy soil').click();
  await question.waitFor();
  await page.waitForTimeout(450);
  assert.deepEqual(await question.getByRole('button').allTextContents().then(all => [all[0], all[1], all.at(-1)]), ['Today', 'Tomorrow', 'Remove']);
  const asked = await places();
  assert.deepEqual(asked.slice(0, 3), words.slice(0, 3), 'The line and what is above it stay where they are');
  assert.notDeepEqual(asked.slice(3), words.slice(3), 'What is below makes room');
  await fits();

  await press('Tomorrow');
  await question.waitFor({ state: 'detached' });
  assert.deepEqual(await places(), words, 'Then every word is back at its place');
  const [made] = await reminders();
  assert.equal(made.title, 'Buy soil');
  assert.equal(made.sourceNoteId, 'Trip');
  assert.match(made.schedule.date, /^\d{4}-\d\d-\d\d$/);

  // A long line has little room behind it. What the bell says must not leave the screen.
  await bell(LONG.slice(0, 20)).click();
  await question.waitFor();
  await press('Tomorrow');
  await question.waitFor({ state: 'detached' });
  await fits();
  for (const text of ['Buy soil', LONG.slice(0, 20)]) {
    const stands = await bell(text).evaluate(el => {
      const [line, icon] = [document.createRange(), el.querySelector('svg').getBoundingClientRect()];
      line.selectNodeContents(el.closest('p').firstChild);
      const [first, last] = [[...line.getClientRects()][0], [...line.getClientRects()].at(-1)];
      return { isBelow: icon.top >= last.bottom - 2, behind: icon.left - last.right, in: icon.left - first.left };
    });
    assert(Math.abs(stands.isBelow ? stands.in : stands.behind - 14) < 2, `Behind the words or right below their start: ${JSON.stringify(stands)}`);
  }

  // What is saved is the same as before, and after a reload the bells are still set.
  assert.deepEqual(await stored('Trip'), before);
  await page.reload();
  await read('Trip');
  await page.locator('.line-day').getByText('Tomorrow', { exact: true }).nth(1).waitFor();
  const copied = page.evaluate(() => new Promise(tell => {
    window.addEventListener('copy', ({ clipboardData }) => tell(['text/plain', 'text/html'].map(kind => clipboardData.getData(kind))), { once: true });
  }));
  // The editor hears of what is selected a moment later. Before that it has nothing to copy, and nobody is that fast.
  await page.locator('.ProseMirror').evaluate(text => new Promise(heard => {
    document.addEventListener('selectionchange', () => setTimeout(heard), { once: true });
    getSelection().selectAllChildren(text);
  }));
  await page.keyboard.press('ControlOrMeta+C');
  assert.match((await copied).join(), /Buy soil/);
  assert.doesNotMatch((await copied).join(), /Tomorrow|line-/, 'What is copied is only the note');

  await bell('Buy soil').click();
  await press('Remove');
  await said.getByText('Moved to the Recycle Bin: Buy soil').waitFor();
  assert.equal((await reminders()).length, 1);
  await press('Undo');
  await page.getByRole('button', { name: 'Change the reminder: Buy soil' }).waitFor();
  assert.equal((await reminders()).length, 2);
  await done();
}

/** At rest there is nothing to see. The mouse finds the bell of the line it is on, and only that one. */
async function withTheMouse(browser, origin) {
  const { page, bell, question, press, seen, done } = await openTrip(browser, origin, COMPUTER);
  const over = async words => {
    await page.locator('.ProseMirror p').getByText(words, { exact: true }).hover();
    await page.waitForTimeout(500);
    return seen();
  };
  await page.mouse.move(700, 890);
  assert.deepEqual(await seen(), []);
  assert.deepEqual(await over('Bread'), ['Bread']);
  assert.deepEqual(await over('Food'), ['Food']);
  assert.deepEqual(await over('Warm jackets'), [], 'What is done needs no reminder');

  // With the keyboard: the bell, the question, and back to the bell.
  await bell('Bread').focus();
  await page.keyboard.press('Enter');
  await question.waitFor();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Tomorrow');
  await page.keyboard.press('Enter');
  await question.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Change the reminder: Bread');

  await press('Make 4 reminders from the checklist');
  await page.locator('.line-bell.is-set').nth(4).waitFor();
  await page.waitForTimeout(900);
  await page.mouse.move(700, 890);
  assert.deepEqual(await seen(), ['Buy soil', LONG, 'Food', 'Bread', 'Board game']);
  await done();
}

/** Letters, new lines, arrow keys, words that are put together: all as if there was no bell. */
async function writing(browser, origin) {
  const { page, bell, question, write, putCursor, stored, reminders, sheet, done } = await openTrip(browser, origin, COMPUTER);
  const type = text => page.keyboard.type(text);
  const press = key => page.keyboard.press(key);
  const pressBell = async words => {
    await sheet.locator('p').filter({ hasText: words }).last().hover();
    await bell(words).click();
  };
  /** The words of every line of the checklist, without what stands behind them. */
  const says = async expected => assert.deepEqual(await sheet.locator('li[data-checked] p').evaluateAll(lines => lines.map(line => {
    const words = document.createRange();
    words.selectNodeContents(line);
    const place = line.querySelector('.line-remind');
    if (place) words.setEndBefore(place);
    return words.toString();
  })), ['Warm jackets', ...expected]);

  await write();
  await putCursor('Buy soil');
  await type(' and pots');
  await press('Enter');
  await type('Rope');
  await says(['Buy soil and pots', 'Rope', LONG, 'Food', 'Bread', 'Board game']);
  // After a pause the new line has a bell of its own, and the cursor is where it was.
  await bell('Rope').waitFor({ state: 'attached' });
  await type('st');
  await press('Backspace');
  await says(['Buy soil and pots', 'Ropes', LONG, 'Food', 'Bread', 'Board game']);

  // One press of a key is enough to get past a bell, and past the question.
  await putCursor('Buy soil and pots');
  await press('ArrowRight');
  await type('Long ');
  await pressBell('Food');
  await question.waitFor();
  await page.waitForTimeout(400);
  await putCursor('Food', false);
  await press('ArrowDown');
  await type('Dark ');
  await says(['Buy soil and pots', 'Long Ropes', LONG, 'Food', 'Dark Bread', 'Board game']);

  // Pressing a bell or a day leaves the cursor in the text.
  await pressBell('Board game');
  await page.waitForTimeout(400);
  await type('brown ');
  await question.getByRole('button', { name: 'Tomorrow' }).click();
  await question.waitFor({ state: 'detached' });
  await type('or white ');
  await says(['Buy soil and pots', 'Long Ropes', LONG, 'Food', 'Dark brown or white Bread', 'Board game']);
  assert.deepEqual((await reminders()).map(({ title }) => title), ['Board game', 'Food']);

  // A word that is put together, as in Japanese or on a phone, also with a long pause in it.
  const keys = await page.context().newCDPSession(page);
  const together = text => keys.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await putCursor('Long Ropes');
  await together('に');
  await together('にほ');
  await page.waitForTimeout(900);
  await together('にほん');
  await keys.send('Input.insertText', { text: '日本' });
  await type('!');
  await says(['Buy soil and pots', 'Long Ropes日本!', LONG, 'Food', 'Dark brown or white Bread', 'Board game']);

  await page.waitForTimeout(700);
  const { html } = await stored('Trip');
  assert.match(html, /<p>Buy soil and pots<\/p>.*<p>Long Ropes日本!<\/p>.*<p>Dark brown or white Bread<\/p>/);
  assert.doesNotMatch(html, /line-|Tomorrow|<button|<svg/);
  await done();
}

/** Whoever writes on a phone taps behind a word to put the cursor there. So only the bells that are set are left. */
async function writingOnAPhone(browser, origin) {
  const { page, bell, question, press, write, places, seen, sheet, done } = await openTrip(browser, origin, PHONE);
  assert.deepEqual(await seen(), ['Buy soil', LONG, 'Food', 'Bread', 'Board game']);
  await bell('Food').tap();
  await question.waitFor();
  await press('Tomorrow');
  await question.waitFor({ state: 'detached' });
  const words = await places();
  await write();
  assert.deepEqual(await places(), words, '"Edit" moves no word');
  assert.deepEqual(await seen(), ['Food']);

  const { x, y, width, height } = await page.locator('.ProseMirror p').getByText('Bread', { exact: true }).evaluate(line => {
    const range = document.createRange();
    range.selectNodeContents(line.firstChild);
    return range.getBoundingClientRect().toJSON();
  });
  await page.touchscreen.tap(x + width + 20, y + height / 2);
  await page.keyboard.type('s');
  assert.match(await sheet.innerText(), /Breads/);
  await done();
}
