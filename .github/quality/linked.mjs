import assert from 'node:assert/strict';
import { NOTES, REMINDERS, doubleTap, open, until } from './account.mjs';
import { onTop, openToday, settled } from './leaves.mjs';

// Everything belongs together: a day leads to its reminder, a reminder to the note it came from, and the note back to
// its reminders. Each opens on top of the one before, out of what was pressed, and shrinks back into it. The arrow in
// the top corner leads to the full page of what is open. So nobody has to look for their place. This walks along all of
// these ways, with a mouse and with a finger, and looks at every frame of the way.

const DESKTOP = { name: 'desktop', viewport: { width: 1280, height: 800 } };
const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
/** Wednesday December 23, 2026, a quarter past nine. */
const NOW = new Date(2026, 11, 23, 9, 15);
const reminder = (id, title, schedule, more = {}) => ({ id, title, tag: 'General', completed: false, createdAt: NOW.getTime() - 300_000, subReminders: [], schedule, ...more });
const saved = {
  [REMINDERS]: [
    reminder('print', 'Print the worksheets', { date: '2026-12-24', time: '10:00', repeat: 'none' },
      { category: 'work', sourceNoteId: 'lesson', sourceNoteTitle: 'Kyber lesson', subReminders: [{ id: 'check', title: 'Check the last page', completed: false }] }),
    reminder('bread', 'Buy bread', { date: '2026-12-23', time: '17:00', repeat: 'none' }),
    reminder('quiz', 'Write the quiz', null, { sourceNoteId: 'lesson', sourceNoteTitle: 'Kyber lesson' })
  ],
  [NOTES]: [
    { id: 'lesson', title: 'Kyber lesson', html: '<h2>Plan</h2><p>Print the worksheets and write the quiz.</p>', createdAt: 1, updatedAt: 2 },
    { id: 'garden', title: 'Garden', html: '<p>Plant the bulbs.</p>', createdAt: 1, updatedAt: 3 }
  ]
};

export async function checkLinked(browser, origin) {
  for (const screen of [DESKTOP, PHONE]) {
    await Promise.all([insideEachOther, toTheFullPage, fromHome, fromANote, toItsDay, outAndBack, whatIsTyped].map(walk => walk(browser, origin, screen)));
  }
  await Promise.all([withKeys(browser, origin), withoutMovement(browser, origin), aPictureOfEachFrame(browser, origin, PHONE), aPictureOfEachFrame(browser, origin, DESKTOP)]);
  console.log('What belongs together opens on top of each other, goes back to where it came from, and leads to its full page, with a mouse, a finger, the keyboard and the back button passed');
}

async function start(browser, origin, screen, address) {
  const { name, ...how } = screen;
  const app = await open(browser, origin, { timezoneId: 'UTC', locale: 'en-US', ...how }, false, address, { saved, now: NOW });
  const { page } = app;
  const top = onTop(page);
  const press = async part => {
    await settled(page);
    await (how.hasTouch ? part.tap() : part.click());
  };
  return {
    ...app, name, top, press,
    isPhone: Boolean(how.hasTouch),
    title: () => top.locator('.leaf-title, .cal-page h1').innerText().then(words => words.replace(/\s+/g, ' ').trim()),
    isOpen: words => top.locator('.leaf-title, .cal-page h1').filter({ hasText: words }).waitFor(),
    /** What the way back says, and a press on it. */
    back: async words => {
      const button = top.locator('.leaf-back');
      assert.equal(await button.getAttribute('aria-label'), `Back to ${words}`, `${name}: it says where it leads`);
      await press(button);
    },
    nothingOpen: () => page.locator('.leaf-place').first().waitFor({ state: 'detached' }),
    corner: words => top.locator('.leaf-ends').getByRole('button', { name: words, exact: true }),
    view: () => page.evaluate(() => document.body.dataset.view),
    /** So many lie on top of each other, and each is one step in the history of the browser. */
    areOpen: count => page.waitForFunction(count =>
      document.querySelectorAll('.leaf-place').length === count && (history.state?.leaves ?? []).length === count, count)
  };
}

/** From the calendar to a day, its reminder, the note of that, and all the way back, on the same buttons. */
async function insideEachOther(browser, origin, screen) {
  const { page, name, top, isPhone, press, title, isOpen, back, nothingOpen, view, done } = await start(browser, origin, screen, '/#calendar');
  const month = page.getByLabel('Month Calendar');
  const month0 = await month.boundingBox();
  if (isPhone) {
    await press(page.locator('.cal-day[data-day="2026-12-24"]'));
    await isOpen('Thursday');
    assert.equal(await title(), '24 Thursday');
    await press(top.locator('.row-title').getByText('Print the worksheets', { exact: true }));
  } else await press(page.locator('.cal-day[data-day="2026-12-24"] .cal-ev'));
  await isOpen('Print the worksheets');
  await top.getByText('Tomorrow, 10:00 AM', { exact: true }).waitFor();
  await press(top.getByRole('button', { name: 'Kyber lesson' }));
  await isOpen('Kyber lesson');
  await top.getByText('Print the worksheets and write the quiz.').waitFor();
  // The note knows both of its reminders. One that lies open below already is not opened twice: it is what one goes back to.
  assert.deepEqual(await top.getByRole('region', { name: 'Reminders from this note' }).locator('.row-title').allInnerTexts(), ['Print the worksheets', 'Write the quiz']);
  await press(top.locator('.row-title').getByText('Write the quiz', { exact: true }));
  await isOpen('Write the quiz');
  await back('Kyber lesson');
  await isOpen('Kyber lesson');
  await press(top.locator('.row-title').getByText('Print the worksheets', { exact: true }));
  await isOpen('Print the worksheets');
  if (isPhone) {
    await back('Thursday');
    await isOpen('Thursday');
  }
  await back('December');
  await nothingOpen();
  assert.equal(await view(), 'calendar');
  assert.deepEqual(await month.boundingBox(), month0, `${name}: the calendar is where it was`);
  await done();
}

/** The arrow in the top corner leads from what is open to its full page, and the way back leads to the same place again. */
async function toTheFullPage(browser, origin, screen) {
  const { page, name, top, isPhone, press, isOpen, nothingOpen, corner, view, done } = await start(browser, origin, screen, '/#calendar');
  if (isPhone) await press(page.locator('.cal-day[data-day="2026-12-24"]'));
  await press(isPhone ? top.locator('.row-title').getByText('Print the worksheets') : page.locator('.cal-day[data-day="2026-12-24"] .cal-ev'));
  await isOpen('Print the worksheets');

  // In the corner, easy to hit, and nothing else lies there.
  await settled(page);
  const [arrow, sheet] = [await corner('Open in Reminders').boundingBox(), await top.locator('.leaf').boundingBox()];
  assert(arrow.y - sheet.y < 40 && sheet.x + sheet.width - arrow.x - arrow.width < 90 && arrow.width >= 36, `${name}: the arrow is in the top corner: ${JSON.stringify([arrow, sheet])}`);
  await press(corner('Open in Reminders'));
  await nothingOpen();
  assert.equal(await view(), 'reminder');
  await page.locator('.just-found').filter({ hasText: 'Print the worksheets' }).waitFor();
  await page.goBack();
  await isOpen('Print the worksheets');
  assert.equal(await view(), 'calendar', `${name}: back is where one was, with the reminder still open`);

  await press(top.getByRole('button', { name: 'Kyber lesson' }));
  await isOpen('Kyber lesson');
  await press(corner('Open in Notes'));
  await page.getByRole('button', { name: 'Edit note', exact: true }).waitFor();
  assert.equal(await view(), 'notes');
  assert.equal(await page.locator('.note-reader-body, .note-body').first().innerText().then(words => words.includes('write the quiz')), true, `${name}: this note is open, ready to be changed`);
  await page.goBack();
  await isOpen('Kyber lesson');
  await page.goBack();
  await isOpen('Print the worksheets');
  if (isPhone) await page.goBack();
  await page.goBack();
  await nothingOpen();
  assert.equal(await view(), 'calendar', `${name}: one step for each`);
  await done();
}

/** From the number on Home to today, a reminder and its two minutes. */
async function fromHome(browser, origin, screen) {
  const { page, name, top, press, title, isOpen, back, nothingOpen, stored, done } = await start(browser, origin, screen, '/#home');
  await press(page.locator('.home-count'));
  await top.locator('.days').waitFor();
  assert.equal(await title(), '1 task today', `${name}: the words that were pressed are the title now`);
  await press(top.locator('.days .row-title').getByText('Buy bread', { exact: true }));
  await isOpen('Buy bread');
  await press(top.getByRole('button', { name: 'Start now', exact: true }));
  const begin = page.getByRole('dialog', { name: 'A good place to start' });
  await begin.getByRole('heading', { name: 'Buy bread' }).waitFor();
  await settled(page);
  await page.waitForTimeout(400);
  await doubleTap(page, begin.getByRole('button', { name: 'Done', exact: true }));
  await begin.waitFor({ state: 'detached' });
  assert.equal((await stored(REMINDERS)).find(({ id }) => id === 'bread').completed, true);
  // It is back on the reminder it was started from, and that one says that it is done.
  await isOpen('Buy bread');
  assert.equal(await top.getByRole('button', { name: 'Start now' }).count(), 0);
  await back('All done today');
  await back('Home');
  await nothingOpen();
  assert.equal(await page.locator('.home-count').innerText(), 'All done today');
  await done();
}

/** From a note in Notes to its reminder and to the others of that note. */
async function fromANote(browser, origin, screen) {
  const { page, name, top, press, isOpen, back, nothingOpen, view, done } = await start(browser, origin, screen, '/#notes');
  await page.locator('.note-library-title').getByText('Kyber lesson', { exact: true }).click();
  const linked = page.locator('.ws-stage-body').getByRole('button', { name: 'Open reminder: Print the worksheets', exact: true });
  await linked.waitFor();
  await press(linked);
  await isOpen('Print the worksheets');
  assert.equal(await view(), 'notes', `${name}: the note stays below it`);
  await press(top.getByRole('button', { name: 'Kyber lesson' }));
  await isOpen('Kyber lesson');
  await back('Print the worksheets');
  await isOpen('Print the worksheets');
  await back('Notes');
  await nothingOpen();
  await page.locator('.note-reader-body, .note-body').first().waitFor();
  await done();
}

/** From a reminder to its day in the calendar. It has a light there for a moment, where one can see it, and back leads to the reminder. */
async function toItsDay(browser, origin, screen) {
  const { page, name, isPhone, top, press, isOpen, nothingOpen, view, done } = await start(browser, origin, screen, '/#notes');
  await page.locator('.note-library-title').getByText('Kyber lesson', { exact: true }).click();
  await press(page.locator('.ws-stage-body').getByRole('button', { name: 'Open reminder: Print the worksheets', exact: true }));
  await isOpen('Print the worksheets');
  await settled(page);
  const sign = top.getByRole('button', { name: 'Show in Calendar', exact: true });
  const [day, place] = [await top.locator('.opened-when').boundingBox(), await sign.boundingBox()];
  assert(place.x >= day.x + day.width && place.x - day.x - day.width < 12 && Math.abs(place.y + place.height / 2 - day.y - day.height / 2) < 3,
    `${name}: the sign stands right behind the day: ${JSON.stringify([day, place])}`);
  const seen = page.waitForFunction(line => {
    const lit = [...document.querySelectorAll(line)].find(one => one.textContent.includes('Print the worksheets'))?.getBoundingClientRect();
    return lit && lit.top >= 0 && lit.bottom <= innerHeight && !document.querySelector('.leaf-place');
  }, isPhone ? '.cal-line.cal-lit' : '.cal-day[data-day="2026-12-24"] > .cal-items > .cal-lit');
  await press(sign);
  await seen;
  assert.equal(await view(), 'calendar');
  // On a computer the whole day lies beside it, and on a phone it stands below the month.
  await (isPhone ? page.locator('.cal-below').getByText('1 task', { exact: true }) : page.getByRole('region', { name: 'Reminders for Thursday, December 24' })).waitFor();
  await page.goBack();
  await isOpen('Print the worksheets');
  assert.equal(await view(), 'notes', `${name}: back leads to the reminder, still open`);
  await page.goBack();
  await nothingOpen();
  await done();
}

/** The back button of the browser and of a phone closes one after the other. A press beside a card does so too. */
async function outAndBack(browser, origin, screen) {
  const { page, name, isPhone, top, press, isOpen, nothingOpen, view, areOpen, done } = await start(browser, origin, screen, '/#home');
  await press(page.locator('.home-count'));
  await press(top.locator('.days .row-title').getByText('Buy bread', { exact: true }));
  await isOpen('Buy bread');
  await areOpen(2);
  await page.goBack();
  await top.locator('.days').waitFor();
  await page.goBack();
  await nothingOpen();
  assert.equal(await view(), 'home');
  if (!isPhone) {
    await press(page.locator('.home-count'));
    await press(top.locator('.days .row-title').getByText('Buy bread', { exact: true }));
    await isOpen('Buy bread');
    await settled(page);
    await page.mouse.click(1200, 700);
    await top.locator('.days').waitFor();
    // A press beside the card closes the card.
    await areOpen(1);
  }
  // The menu leads away from all of it at once.
  if (isPhone) await press(page.locator('.home-count'));
  await page.locator('.ws-nav, .ws-mobile-dock').getByRole('button', { name: 'Notes', exact: true }).click();
  await nothingOpen();
  assert.equal(await view(), 'notes');
  await page.goBack();
  await top.locator('.days').waitFor();
  assert.equal(await view(), 'home', `${name}: on the way back the list of today is there again`);
  await done();
}

/** Everything about a reminder can be changed where it opens, and half a word is never lost on the way out. */
async function whatIsTyped(browser, origin, screen) {
  const { page, name, top, isPhone, press, isOpen, back, nothingOpen, stored, done } = await start(browser, origin, screen, '/#calendar');
  const print = async () => (await stored(REMINDERS)).find(({ id }) => id === 'print');
  const openIt = async () => {
    if (isPhone) await press(page.locator('.cal-day[data-day="2026-12-24"]'));
    await press(isPhone ? top.locator('.row-title').first() : page.locator('.cal-day[data-day="2026-12-24"] .cal-ev'));
    await isOpen('Print');
  };
  await openIt();
  await press(top.getByRole('button', { name: 'Add a step' }));
  await page.waitForFunction(() => document.activeElement.getAttribute('aria-label') === 'New step');
  await page.keyboard.type('Fill in the paper');
  // Out, with the words still in the field.
  if (isPhone) await back('Thursday');
  await back('December');
  await nothingOpen();
  await until(async () => (await print()).subReminders.length === 2, `${name}: the step is there although nobody pressed Enter`);

  await openIt();
  await press(top.getByRole('checkbox', { name: /Check the last page/ }));
  await until(async () => (await print()).subReminders[0].completed, `${name}: a step is ticked`);
  await press(top.getByText('Tomorrow, 10:00 AM', { exact: true }));
  await press(top.getByRole('button', { name: 'Choose a date', exact: true }));
  await press(top.locator('[data-date="2026-12-26"]'));
  await until(async () => (await print()).schedule.date === '2026-12-26', `${name}: another day`);
  assert.equal((await print()).schedule.time, '10:00', `${name}: at the same time`);
  await done();
}

/** With the keyboard only. It goes in with what opens, stays there, and comes back to where it was. */
async function withKeys(browser, origin) {
  const { page, top, isOpen, nothingOpen, done } = await start(browser, origin, DESKTOP, '/#home');
  const at = () => page.evaluate(() => {
    const one = document.activeElement;
    return { words: (one.getAttribute('aria-label') || one.textContent).trim(), isIn: Boolean(one.closest('.leaf-place.is-top, .ws-sidebar')) };
  });
  await page.locator('.home-count').focus();
  await page.keyboard.press('Enter');
  await top.locator('.days').waitFor();
  assert.equal((await at()).words, '1 task today', 'the name of what has opened is read out');
  await top.locator('.days .row-title').first().focus();
  await page.keyboard.press('Enter');
  await isOpen('Buy bread');
  await settled(page);
  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press('Tab');
    const { words, isIn } = await at();
    // The browser has buttons of its own after the last one of the page.
    if (words && words.length < 200) assert(isIn, `Tab does not lead to what lies below: ${words}`);
  }
  // Escape closes what is open in it first, then the reminder, and then the list.
  await top.locator('.opened-when').focus();
  await page.keyboard.press('Enter');
  await top.locator('.opened-calendar.is-on').waitFor();
  await page.keyboard.press('Escape');
  await top.locator('.opened-calendar.is-on').waitFor({ state: 'detached' });
  await isOpen('Buy bread');
  await page.keyboard.press('Escape');
  await top.locator('.days').waitFor();
  await until(async () => (await at()).words === 'Buy bread', 'the keyboard is back on the line it came from');
  await page.keyboard.press('Escape');
  await nothingOpen();
  await until(async () => (await at()).words === '1 task today', 'and then on the number');
  await done();
}

/** Somebody asked their device for less movement. Then everything is simply there. */
async function withoutMovement(browser, origin) {
  const { page, top, nothingOpen, done } = await start(browser, origin, { ...PHONE, name: 'without movement', reducedMotion: 'reduce' }, '/#home');
  const moves = selector => page.evaluate(async selector => {
    [...document.querySelectorAll(selector)].at(-1).click();
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    return document.querySelector('.ws-shell').getAnimations({ subtree: true }).filter(({ effect }) => effect.getTiming().duration > 20 && effect.getComputedTiming().endTime < Infinity).length;
  }, selector);
  assert.equal(await moves('.home-count'), 0);
  await top.locator('.days').waitFor();
  assert.equal(await moves('.days .row-title'), 0);
  await top.locator('.opened').waitFor();
  assert.equal(await moves('.leaf-place.is-top .leaf-back'), 0);
  assert.equal(await moves('.leaf-place.is-top .leaf-back'), 0);
  await nothingOpen();
  await done();
}

/**
 * On every frame of the way in and out: it begins at the size of what was pressed and ends as the page, always growing
 * or always shrinking, and what lies below never moves. Only what a graphics chip does alone is moved, so it stays
 * smooth on a slow phone.
 */
async function aPictureOfEachFrame(browser, origin, screen) {
  const { page, name, top, nothingOpen, done } = await start(browser, origin, screen, '/#home');
  await settled(page);
  const watch = selector => page.evaluate(selector => new Promise(done => {
    const button = [...document.querySelectorAll(selector)].at(-1);
    const from = button.getBoundingClientRect().toJSON();
    const [frames, moving, kinds] = [[], [], new Set()];
    const home = document.querySelector('.home').getBoundingClientRect().toJSON();
    let isStill = 0;
    const skinNow = () => document.querySelector('.leaf-place .leaf-skin');
    /** How large the sheet is at the first and at the last moment. A slow machine never draws exactly those. */
    const [first, last] = [[], []];
    const measureEnds = () => {
      const moves = skinNow()?.getAnimations() ?? [];
      for (const [size, at] of [[first, () => 0], [last, one => one.effect.getComputedTiming().endTime - 0.01]]) {
        for (const one of moves) {
          one.pause();
          one.currentTime = at(one);
        }
        const { width, height } = skinNow().getBoundingClientRect();
        size.push(width, height);
      }
      for (const one of moves) {
        one.currentTime = 0;
        one.play();
      }
    };
    const look = () => {
      const skin = skinNow();
      for (const one of document.querySelector('.ws-stage').getAnimations({ subtree: true })) {
        if (one.effect.getComputedTiming().endTime > 5000) continue;
        const { target } = one.effect;
        for (const frame of one.effect.getKeyframes()) for (const what of Object.keys(frame)) {
          // A button may answer with its colour in the meantime. That is small, and not a part of the way.
          if (!(target.matches('button') && /color$/i.test(what))) kinds.add(`${what} ${target.className}`);
        }
      }
      const box = skin?.getBoundingClientRect();
      frames.push(box ? [box.left, box.top, box.width, box.height].map(Math.round) : null);
      // A slow machine may need many frames before it begins to move.
      const isOnItsWay = skin?.getAnimations().some(({ pending, playState }) => pending || playState === 'running');
      if (box && isOnItsWay) moving.push(box.width * box.height);
      isStill = !isOnItsWay && String(frames.at(-1)) === String(frames.at(-2)) ? isStill + 1 : 0;
      if (isStill > 12 || frames.length > 400) {
        const now = document.querySelector('.home').getBoundingClientRect().toJSON();
        done({ from, first, last, moving, frames, kinds: [...kinds], isInPlace: JSON.stringify(now) === JSON.stringify(home) });
      } else requestAnimationFrame(look);
    };
    button.click();
    // What a press opens or closes is drawn right after it, before the next frame.
    setTimeout(() => {
      measureEnds();
      requestAnimationFrame(look);
    });
  }), selector);
  const SAFE = ['transform', 'opacity', 'borderRadius', 'transformOrigin', 'offset', 'computedOffset', 'easing', 'composite'];
  const isCostly = kind => !SAFE.includes(kind.split(' ')[0]);
  /**
   * Every frame on the way is at least as large as the one before, but for a pixel or two of rounding. Right after the
   * end Safari's engine tells an older size for a moment. It still shows the last one then, so only the way itself counts.
   */
  const grows = areas => areas.every((area, i) => i === 0 || area >= areas[i - 1] * 0.995);
  /** As large as what was pressed, but for a pixel or two. */
  const isLike = ({ width, height }, [wide, high]) => Math.abs(width - wide) <= 2 && Math.abs(height - high) <= 2;

  const opening = await watch('.home-count');
  await top.locator('.days').waitFor();
  const seen = opening.frames.filter(Boolean);
  assert(isLike(opening.from, opening.first), `${name}: it begins at what was pressed: ${JSON.stringify([opening.from, opening.first])}`);
  const [wide, high] = opening.last;
  assert(wide * high > 100 * opening.from.width, `${name}: and ends as the page: ${JSON.stringify(opening.last)}`);
  await until(async () => isLike(await page.locator('.leaf-place .leaf-skin').boundingBox() ?? {}, opening.last), `${name}: and stays as large as that`);
  assert(grows(opening.moving), `${name}: it only grows: ${JSON.stringify([opening.moving, seen])}`);
  assert(opening.isInPlace, `${name}: Home does not move below it`);
  assert.deepEqual(opening.kinds.filter(isCostly), [], `${name}: nothing has to be laid out again on the way in`);

  const closing = await watch('.leaf-place.is-top .leaf-back');
  await nothingOpen();
  const left = closing.frames.filter(Boolean);
  assert(grows(closing.moving.reverse()), `${name}: it only shrinks: ${JSON.stringify([closing.moving, left])}`);
  assert(isLike(opening.from, closing.last), `${name}: back to what it came from: ${JSON.stringify([opening.from, closing.last])}`);
  assert.deepEqual(closing.kinds.filter(isCostly), [], `${name}: nor on the way out`);
  await done();
}
