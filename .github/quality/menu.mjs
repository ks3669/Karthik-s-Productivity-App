import assert from 'node:assert/strict';
import { NOTES, REMINDERS, note, open, until } from './account.mjs';
import { settled } from './leaves.mjs';

// The menu below the page, on a phone and a tablet. Its six places lie side by side: the light slides from the old one
// to the new one, and the pages slide with it. And on Home one press makes everything dark or light, in the look
// somebody has chosen. This presses all of it with a finger, also in a hurry, and with "reduce motion".

const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SMALL = { name: 'small phone', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true };
const TABLET = { name: 'tablet', viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true };
const SETTINGS = 'karthik_playground_settings_v1';
const saved = {
  [REMINDERS]: [{ id: 'bread', title: 'Buy bread', tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: null }],
  [NOTES]: [note('garden', 'Garden plan')]
};

export async function checkMenu(browser, origin) {
  await Promise.all([PHONE, SMALL, TABLET].map(screen => oneTapToDark(browser, origin, screen)));
  await Promise.all([PHONE, TABLET].map(screen => sideBySide(browser, origin, screen)));
  await Promise.all([slowly(browser, origin), withoutMovement(browser, origin)]);
  console.log('The menu of a phone slides to the open place with its pages, and one tap on Home makes every look dark or light');
}

const start = async (browser, origin, { name, ...how }, more = {}) => {
  const app = await open(browser, origin, { colorScheme: 'light', ...how }, false, '/#home', { saved: { ...saved, ...more } });
  const { page } = app;
  const place = id => page.locator(`.ws-mobile-dock [data-place="${id}"]`);
  return {
    ...app, name, place,
    isOn: view => page.locator(`body[data-view="${view}"] .ws-stage-body > .page`).waitFor(),
    /** The light lies behind the sign of this place, and has the same middle. */
    isLit: id => until(() => page.evaluate(id => {
      const middle = (part, pseudo) => {
        const { left, width, top } = part.getBoundingClientRect();
        return { x: left + width / 2, y: top + (pseudo ? parseFloat(getComputedStyle(part).paddingTop) + parseFloat(getComputedStyle(part, '::before').height) / 2 : part.getBoundingClientRect().height / 2) };
      };
      const light = document.querySelector('.ws-dock-light');
      const [a, b] = [middle(light, true), middle(document.querySelector(`[data-place="${id}"] .ws-mobile-tab-icon`))];
      return getComputedStyle(light).opacity === '1' && Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;
    }, id), `${name}: the light is behind ${id}`)
  };
};

/** On Home, in the top line, whatever look somebody has. The look stays, also after loading the page again. */
async function oneTapToDark(browser, origin, screen) {
  for (const [palette, backdrop] of [['velvet', 'picture'], ['classic', 'colors'], ['matcha', 'plain']]) {
    const { page, name, place, isOn, button, done } = await start(browser, origin, { ...screen, reducedMotion: 'reduce' }, { [SETTINGS]: { palette, backdrop, homeMode: 'system' } });
    const look = () => page.evaluate(() => [document.body.dataset.activeMode, document.body.dataset.themePalette]);
    const worn = backdrop === 'plain' ? 'monochrome' : palette;
    const becomes = (mode, when) => until(async () => (await look()).join() === [mode, worn].join(), `${name}: ${palette} is ${mode} ${when}`);
    await isOn('home');
    await becomes('light', 'like the device');
    const sign = await button('Dark mode').boundingBox();
    assert(sign.width >= 36 && sign.height >= 40 && sign.x >= 0 && sign.x + sign.width <= screen.viewport.width && sign.y < 60, `${name}: it stands in the top line: ${JSON.stringify(sign)}`);
    await button('Dark mode').tap();
    await becomes('dark', 'after one tap');
    await page.reload();
    await isOn('home');
    await becomes('dark', 'after loading the page again');
    // The other pages keep their top line for themselves.
    for (const view of ['calendar', 'reminder', 'notes', 'pomodoro', 'finance']) {
      await place(view).tap();
      await isOn(view);
      assert.equal(await button('Light mode').count(), 0, `${name}: ${view} has no sign for it`);
    }
    await place('home').tap();
    await button('Light mode').tap();
    await becomes('light', 'after another one');
    await done();
  }
}

/** Writes down each time pages slide: to which side, and what moves. */
const watchTurns = page => page.evaluate(() => {
  window.turns = [];
  if (!document.startViewTransition) return false;
  const slide = document.startViewTransition.bind(document);
  /** Where the light can be seen right now. */
  const light = () => Math.round(document.querySelector('.ws-dock-light').getBoundingClientRect().left);
  document.startViewTransition = change => {
    const seen = { way: document.documentElement.dataset.turns, moves: [], from: light() };
    const turn = slide(change);
    window.turns.push(seen);
    turn.ready.then(() => {
      seen.at = light();
      seen.isEmpty = !document.querySelector('.ws-stage-body > .page');
      seen.moves = document.getAnimations().filter(({ animationName }) => /^turn-/.test(animationName ?? ''))
        .map(({ animationName, effect }) => `${animationName} ${effect.pseudoElement}`).sort();
    }, () => { seen.isCutShort = true; });
    turn.finished.then(() => {
      seen.isOver = true;
      seen.to = light();
    });
    return turn;
  };
  return true;
});

async function sideBySide(browser, origin, screen) {
  const { page, name, place, isOn, isLit, button, done } = await start(browser, origin, screen);
  await isOn('home');
  await settled(page);
  await isLit('home');
  const slides = await watchTurns(page);
  // A finger is on each button before it is lifted again, and the page loads meanwhile. Here it has the time to do so.
  for (const view of ['calendar', 'reminder', 'notes', 'pomodoro', 'finance']) await place(view).dispatchEvent('pointerdown');
  await until(() => page.evaluate(async () => {
    const files = performance.getEntriesByType('resource').map(({ name }) => name).filter(name => /\/assets\/(finance|notes|pomodoro|reminders)-[^/]+\.js$/.test(name));
    await Promise.all(files.map(file => import(file)));
    return ['finance', 'notes', 'pomodoro', 'reminders'].every(page => files.some(file => file.includes(`/${page}-`)));
  }), `${name}: the other pages are loaded`);
  await page.waitForTimeout(500);
  const isOver = count => until(() => page.evaluate(count => window.turns.length === count && window.turns.every(({ isOver }) => isOver) &&
    !document.documentElement.dataset.turns, count), `${name}: ${count} times the pages have slid and come to rest`);
  let count = 0;
  for (const [view, way] of [['notes', 'after'], ['calendar', 'before'], ['pomodoro', 'after'], ['finance', 'after'], ['home', 'before']]) {
    await place(view).tap();
    await isOn(view);
    await isLit(view);
    assert.equal(await place(view).getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('.ws-stage-body > .page').count(), 1, `${name}: only ${view} is there`);
    if (!slides) continue;
    count += 1;
    await isOver(count);
    const { moves, way: side, from, at, to, isEmpty } = (await page.evaluate(() => window.turns)).at(-1);
    assert.equal(isEmpty, false, `${name}: ${view} slides in with its words, also the first time`);
    assert(Math.abs(at - from) < Math.abs(to - from) / 3, `${name}: the light sets out together with ${view}: ${JSON.stringify({ from, at, to })}`);
    const [out, into] = way === 'after' ? ['to-left', 'from-right'] : ['to-right', 'from-left'];
    assert.deepEqual([side, moves], [way, [`turn-${out} ::view-transition-old(page)`, `turn-${into} ::view-transition-new(page)`].sort()], `${name}: to ${view}`);
  }

  // Pressed in a hurry, the last one counts. Nobody has seen the others, so the step back is to where they were.
  await page.evaluate(() => {
    for (const id of ['calendar', 'reminder', 'notes']) document.querySelector(`.ws-mobile-dock [data-place="${id}"]`).click();
  });
  await isOn('notes');
  await isLit('notes');
  if (slides) await isOver(count + 3);
  await settled(page);
  await page.goBack();
  await isOn('home');
  await isLit('home');
  if (slides) await isOver(count + 3);

  // Settings is none of the six. The light goes out, and on the way back it is where it was.
  await button('Guest settings').tap();
  await isOn('settings');
  await until(() => page.evaluate(() => getComputedStyle(document.querySelector('.ws-dock-light')).opacity === '0'), `${name}: the light is out on Settings`);
  await place('home').tap();
  await isOn('home');
  await isLit('home');
  if (slides) await isOver(count + 3);
  await done();
}

/** A page that takes long to load does not slide in empty. It comes as from everywhere else, and the last press counts. */
async function slowly(browser, origin) {
  const { page, name, place, isOn, isLit, done } = await start(browser, origin, PHONE);
  await isOn('home');
  await settled(page);
  const slides = await watchTurns(page);
  let letThrough;
  const isLetThrough = new Promise(goOn => { letThrough = goOn; });
  await page.route('**/assets/*', async route => {
    await isLetThrough;
    await route.continue();
  });
  // Home again, before the other one is there: nothing happens.
  await page.evaluate(() => {
    for (const id of ['notes', 'home']) document.querySelector(`.ws-mobile-dock [data-place="${id}"]`).click();
  });
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.body.dataset.view), 'home');
  await place('notes').tap();
  await page.locator('body[data-view="notes"] .ws-waiting').waitFor();
  await isLit('notes');
  letThrough();
  await isOn('notes');
  if (slides) {
    const turns = await page.evaluate(() => window.turns);
    assert(turns.length && turns.every(({ isCutShort, isOver }) => isCutShort && isOver), `${name}: no empty page slides: ${JSON.stringify(turns)}`);
  }
  assert.equal(await page.evaluate(() => document.documentElement.dataset.turns), undefined);
  await done();
}

async function withoutMovement(browser, origin) {
  const { page, place, isOn, isLit, done } = await start(browser, origin, { ...PHONE, reducedMotion: 'reduce' });
  await isOn('home');
  await watchTurns(page);
  for (const view of ['notes', 'home']) {
    await place(view).tap();
    await isOn(view);
    await isLit(view);
  }
  assert.deepEqual(await page.evaluate(() => window.turns), [], 'With "reduce motion" the pages simply change');
  await done();
}
