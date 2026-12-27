import assert from 'node:assert/strict';

// Somebody without an account has the app open in two tabs. Work saved in one of them has to
// survive whatever the other one does next, and the other one has to show it without a reload.
// Nobody may be interrupted while typing. Everything is made up and stays in this browser.
const REMINDERS = 'karthik_playground_reminders_v1';
const NOTES = 'karthik_playground_notes_v1';
const TIMER = 'karthik_playground_pomodoro_v1';
const HISTORY = 'karthik_playground_pomo_history_v1';
const BIN = { [REMINDERS]: 'karthik_playground_reminders_trash_v1', [NOTES]: 'karthik_playground_notes_trash_v1' };
const reminder = (id, title) => ({ id, title, tag: 'General', completed: false, createdAt: 1, updatedAt: 1,
  subReminders: [], schedule: null });
const note = (id, title, text) => ({ id, title, html: `<p>${text}</p>`, createdAt: 1, updatedAt: 1 });

/** Runs in the page before the app starts. Saves the made-up lists once, as a guest's own. */
function saveAsGuest(lists) {
  try {
    if (localStorage.getItem('two-tabs-saved')) return;
    for (const [key, list] of Object.entries(lists)) localStorage.setItem(key, JSON.stringify(list));
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    localStorage.setItem('two-tabs-saved', '1');
  } catch {
    // A blank page has no storage to save to.
  }
}

/** Reads what the database of this browser has. That is what the app shows after a reload. */
const saved = (tab, key) => tab.evaluate(key => new Promise((resolve, reject) => {
  const open = indexedDB.open('karthik-playground-db');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const get = open.result.transaction('kv').objectStore('kv').get(key);
    get.onerror = () => reject(get.error);
    get.onsuccess = () => {
      open.result.close();
      resolve(get.result ?? []);
    };
  };
}), key);
const titles = async (tab, key) => (await saved(tab, key)).map(({ title }) => title).sort();

async function until(check, what) {
  let seen;
  for (let i = 0; i < 60; i++) {
    if ((seen = await check()) === true) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.fail(`${what}. Seen instead: ${JSON.stringify(seen)}`);
}
/** Waits until the list and the bin have exactly these titles. */
const untilSaved = (tab, key, list, bin, what) => until(async () => {
  const now = [await titles(tab, key), await titles(tab, BIN[key])];
  return JSON.stringify(now) === JSON.stringify([[...list].sort(), [...bin].sort()]) || now;
}, what);

async function openWorkspace(browser, origin, view, lists) {
  const problems = [];
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => problems.push(error.error().message));
  await context.addInitScript(saveAsGuest, lists);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.origin !== origin) problems.push('Sent away: ' + url.href);
    return route.fulfill({ status: 401, json: {} });
  });
  const openTab = async () => {
    const tab = await context.newPage();
    await tab.goto(`${origin}/#${view}`);
    await tab.locator('.ws-shell').waitFor();
    return tab;
  };
  return { context, openTab, problems };
}

async function checkReminders(browser, origin) {
  const { context, openTab, problems } = await openWorkspace(browser, origin, 'reminder', {
    [REMINDERS]: ['Water the plants', 'Renew library card', 'Buy stamps', 'Pay rent'].map((title, i) => reminder('r' + i, title))
  });
  const composer = tab => tab.getByLabel('New primary reminder');
  const box = (tab, title) => tab.getByLabel('Toggle reminder: ' + title, { exact: true });
  /** The finished ones wait behind "Completed", which is closed at first. */
  const showDone = async tab => {
    const closed = tab.getByRole('button', { name: /^Completed/, expanded: false });
    if (await closed.count()) await closed.click();
  };
  // While a ticked line moves to the finished ones, it is there twice.
  const ticked = async (tab, title) => {
    await showDone(tab);
    return box(tab, title).evaluateAll(boxes => boxes.length === 1 && boxes[0].checked);
  };
  const add = async (tab, title) => {
    await composer(tab).fill(title);
    await composer(tab).press('Enter');
  };
  const [a, b] = [await openTab(), await openTab()];
  await box(a, 'Pay rent').waitFor();
  await box(b, 'Pay rent').waitFor();

  await add(b, 'Call the plumber');
  await until(async () => (await titles(b, REMINDERS)).includes('Call the plumber'), 'A new reminder is saved');
  await box(a, 'Renew library card').click();
  await until(async () => (await saved(a, REMINDERS)).some(({ title, completed }) => title === 'Renew library card' && completed), 'A tick is saved');
  assert.deepEqual(await titles(a, REMINDERS), ['Buy stamps', 'Call the plumber', 'Pay rent', 'Renew library card', 'Water the plants'],
    'A reminder added in one tab is still there after a tick in the other tab');
  await box(a, 'Call the plumber').waitFor();
  await until(() => ticked(b, 'Renew library card'), 'The other tab shows the tick without a reload');

  // Both tabs change something before either can hear of the other.
  await composer(a).fill('From the left');
  await composer(b).fill('From the right');
  await Promise.all([composer(a).press('Enter'), composer(b).press('Enter')]);
  for (const tab of [a, b]) for (const title of ['From the left', 'From the right']) await box(tab, title).waitFor();
  await Promise.all([box(a, 'From the left').click(), add(b, 'While the other one ticks')]);
  for (const tab of [a, b]) {
    await box(tab, 'While the other one ticks').waitFor();
    await until(() => ticked(tab, 'From the left'), 'Both tabs show the tick');
  }

  // The Recycle Bin: two tabs delete at the same moment, one puts back what the other deleted.
  const openBin = async tab => {
    await tab.getByRole('button', { name: 'More', exact: true }).click();
    await tab.locator('.menu').getByRole('button', { name: /^Recycle Bin/ }).click();
  };
  const inBin = (tab, title) => tab.locator('.recycle-item').filter({ hasText: title });
  // Not with the mouse: the row slides up while the other tab deletes, and then the press ends on another row.
  await Promise.all([[a, 'Water the plants'], [b, 'Buy stamps']].map(([tab, title]) =>
    tab.getByLabel(`Delete reminder: ${title}`).evaluate(button => button.click())));
  const rest = ['Call the plumber', 'From the left', 'From the right', 'Pay rent', 'Renew library card', 'While the other one ticks'];
  await untilSaved(a, REMINDERS, rest, ['Buy stamps', 'Water the plants'], 'Both deleted reminders are in the bin');
  await openBin(b);
  await inBin(b, 'Water the plants').getByRole('button', { name: 'Put it back' }).click();
  await box(a, 'Water the plants').waitFor();
  await openBin(a);
  await inBin(a, 'Buy stamps').getByRole('button', { name: 'Delete permanently: Buy stamps' }).click();
  await inBin(a, 'Buy stamps').getByRole('button', { name: 'Delete permanently', exact: true }).click();
  await inBin(b, 'Buy stamps').waitFor({ state: 'detached' });
  await untilSaved(a, REMINDERS, [...rest, 'Water the plants'], [], 'One is back in the list, the other one is gone for good');

  // A tab that is closed straight after a change.
  await b.getByRole('button', { name: 'Back to Reminders' }).click();
  await add(b, 'Added last');
  await b.close();
  await a.getByRole('button', { name: 'Back to Reminders' }).click();
  await add(a, 'And one more');
  const all = [...rest, 'Water the plants', 'Added last', 'And one more'];
  const showsAll = async () => {
    await box(a, 'Pay rent').waitFor();
    await showDone(a);
    for (const title of all) await box(a, title).waitFor({ state: 'attached' });
  };
  // Sometimes the browser still calls the closed tab open. Then its last change waits beside the database until
  // the next change, and the other tab has to show it all the same, at once and after a reload.
  await showsAll();
  await a.reload();
  await showsAll();
  await add(a, 'A little later');
  await untilSaved(a, REMINDERS, [...all, 'A little later'], [], 'A tab closed straight after a change loses nothing');
  assert.deepEqual(problems, []);
  await context.close();
}

async function checkNotes(browser, origin) {
  const { context, openTab, problems } = await openWorkspace(browser, origin, 'notes', {
    [NOTES]: [note('n1', 'Garden', 'Plant the bulbs before the frost.'), note('n2', 'Books', 'A history of tea.'), note('n3', 'Recipes', 'Soup.')],
    [REMINDERS]: []
  });
  const editor = tab => tab.locator('.ProseMirror[contenteditable=true]');
  const card = (tab, title) => tab.getByText(title, { exact: true }).first();
  const pin = (tab, title) => tab.getByLabel(new RegExp(`^(Unpin|Pin) note: ${title}$`));
  const html = async (tab, title) => (await saved(tab, NOTES)).find(one => one.title === title)?.html;
  const write = async (tab, title) => {
    await card(tab, title).click();
    await tab.getByRole('button', { name: 'Edit note' }).click();
    await editor(tab).waitFor();
  };
  /** Clicks behind these words, or behind the last one. Keys that jump there differ between computers. */
  const clickBehind = async (tab, words) => {
    const { x, y } = await editor(tab).evaluate((field, words) => {
      const text = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
      let rest = words ? field.textContent.indexOf(words) + words.length : field.textContent.length;
      while (text.nextNode() && rest > text.currentNode.length) rest -= text.currentNode.length;
      const range = document.createRange();
      range.setStart(text.currentNode, rest);
      const box = range.getBoundingClientRect();
      return { x: box.x, y: box.y + box.height / 2 };
    }, words);
    await tab.mouse.click(x, y);
  };
  const [a, b] = [await openTab(), await openTab()];
  await card(a, 'Garden').waitFor();
  await card(b, 'Garden').waitFor();

  await b.getByRole('button', { name: 'New note' }).click();
  await b.getByLabel('Note title').fill('Doctor questions');
  await editor(b).click();
  await b.keyboard.type('Ask about the results.');
  await until(async () => (await html(b, 'Doctor questions'))?.includes('Ask about the results.'), 'A new note is saved');
  await pin(a, 'Garden').click();
  await until(async () => (await saved(a, NOTES)).some(({ title, pinned }) => title === 'Garden' && pinned), 'A pin is saved');
  assert.deepEqual(await titles(a, NOTES), ['Books', 'Doctor questions', 'Garden', 'Recipes'],
    'A note written in one tab is still there after a pin in the other tab');
  await card(a, 'Doctor questions').waitFor();
  await b.getByRole('button', { name: 'Back to Notes' }).click();

  // Somebody writes in the middle of a note while the other tab changes that note and others.
  // Setting the content of the editor again would move the cursor to the end or lose letters.
  await write(a, 'Garden');
  await clickBehind(a, 'Plant the bulbs');
  const words = ' and the tulips and also all of the other flowers from the shop';
  const others = (async () => {
    for (const title of ['Books', 'Garden', 'Recipes', 'Garden', 'Books']) {
      await pin(b, title).click();
      await b.waitForTimeout(250);
    }
  })();
  await a.keyboard.type(words, { delay: 30 });
  await others;
  const text = `Plant the bulbs${words} before the frost.`;
  assert.equal(await editor(a).innerText(), text, 'The words are where they were typed');
  await until(async () => (await html(a, 'Garden')) === `<p>${text}</p>`, 'The words are saved');
  assert.equal((await saved(a, NOTES)).find(({ title }) => title === 'Recipes').pinned, true, 'So is what the other tab did meanwhile');

  // The same note is open in both tabs. What one writes appears in the other.
  await write(b, 'Garden');
  await editor(b).getByText('Plant the bulbs and the tulips').waitFor();
  await a.keyboard.type(', soon,');
  await editor(b).getByText('from the shop, soon, before').waitFor();

  // Both write in it at the same moment, and in the same place. The note has the words of both.
  await b.waitForTimeout(2200);
  await clickBehind(a);
  await clickBehind(b);
  const both = [' Ask Anna first.', ' Buy compost too.'];
  await Promise.all([a.keyboard.type(both[0], { delay: 20 }), b.keyboard.type(both[1], { delay: 20 })]);
  await until(async () => {
    const { html } = (await saved(a, NOTES)).find(({ title }) => title === 'Garden');
    return both.every(words => html.includes(words)) || html;
  }, 'Both texts are saved');
  assert.deepEqual(await titles(a, NOTES), ['Books', 'Doctor questions', 'Garden', 'Recipes']);
  assert.deepEqual(problems, []);
  await context.close();
}

/** Two tabs without an account, both with the same round. It ends in ten minutes, and the clock stands five seconds before that. */
async function openRound(browser, origin) {
  const { context, openTab, problems } = await openWorkspace(browser, origin, 'pomodoro', {});
  // One clock for both tabs, so that it does not matter how long a machine takes to open them.
  const begin = Date.now();
  await context.clock.install({ time: begin });
  await context.addInitScript(([timer, end]) => {
    window.rings = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...when) {
      window.rings += 1;
      return start.apply(this, when);
    };
    try {
      if (localStorage.getItem('round-saved')) return;
      localStorage.setItem('round-saved', '1');
      localStorage.setItem(timer, JSON.stringify({ currentMode: 'focus', selectedPreset: 25, remainingSeconds: 600, isRunning: true,
        endTime: end, soundEnabled: true, taskLabel: 'Paint the shed', completedFocusSessions: 0, totalSeconds: 1500 }));
    } catch {
      // A blank page has no storage to save to.
    }
  }, [TIMER, begin + 600_000]);
  const tabs = [await openTab(), await openTab()];
  const shows = words => Promise.all(tabs.map(tab => until(async () => {
    const title = await tab.title();
    return title.startsWith(words) || title;
  }, `The tab shows ${words}`)));
  // A page that still loads needs the clock for it.
  await Promise.all(tabs.map(tab => tab.waitForFunction(() => document.title.includes('| Focus'))));
  await context.clock.pauseAt(begin + 595_000);
  await shows('00:05 | Focus');
  const saved = key => tabs[0].evaluate(name => JSON.parse(localStorage.getItem(name)), key);
  return { context, tabs, saved, problems };
}

/** Both tabs reach the end of a round in the same moment. It counts once, rings once, and both show the break. */
async function checkTimer(browser, origin) {
  const { context, tabs, saved, problems } = await openRound(browser, origin);
  await context.clock.runFor(5000);
  // Whoever did not end the round looks once a second what the other one has saved.
  await until(async () => {
    await context.clock.runFor(1000);
    const titles = await Promise.all(tabs.map(tab => tab.title()));
    return titles.every(title => title.startsWith('05:00 | Short break')) || titles;
  }, 'Both tabs show the break');
  // Whoever counts late would do it now.
  await context.clock.runFor(3000);
  await tabs[0].waitForTimeout(500);
  const [timer, history, ...rings] = await Promise.all([
    saved(TIMER), saved(HISTORY),
    ...tabs.map(tab => tab.evaluate(() => window.rings))
  ]);
  assert.equal(timer.completedFocusSessions, 1, 'The round counts once');
  assert.deepEqual(Object.values(history).map(({ sessions }) => sessions), [1], 'The day has one round');
  assert.equal(rings.filter(Boolean).length, 1, 'Only one tab rings');
  assert.deepEqual(problems, []);
  await context.close();
}

/** Paused in one tab, the round does not end in the other one. That one shows the pause when its time would have been up. */
async function checkPausedElsewhere(browser, origin) {
  const { context, tabs, saved, problems } = await openRound(browser, origin);
  await tabs[0].getByRole('button', { name: 'Pause', exact: true }).first().click();
  await until(async () => (await saved(TIMER)).isRunning === false, 'The pause is saved');
  await until(async () => {
    await context.clock.runFor(1000);
    return tabs[1].getByRole('button', { name: 'Resume', exact: true }).first().isVisible();
  }, 'The other tab shows the pause');
  await context.clock.runFor(3000);
  assert.deepEqual([await saved(HISTORY), (await saved(TIMER)).remainingSeconds], [null, 5], 'Nothing is counted, and the five seconds are still there');
  assert.deepEqual(await Promise.all(tabs.map(tab => tab.evaluate(() => window.rings))), [0, 0], 'No tab rings');
  assert.deepEqual(problems, []);
  await context.close();
}

/**
 * A tab behind another one. Browsers hold back its clocks there, but not in a test. So here every clock of the page
 * comes half a minute late, as it was measured in Chrome. The time in its title has to go on all the same.
 */
async function checkTabBehind(browser, origin) {
  const { context, openTab, problems } = await openWorkspace(browser, origin, 'pomodoro', {});
  await context.addInitScript(() => {
    const later = window.setTimeout;
    window.setTimeout = (run, ms = 0, ...rest) => later(run, window.isBehind ? ms + 30_000 : ms, ...rest);
    Object.defineProperty(document, 'hidden', { get: () => Boolean(window.isBehind) });
  });
  const tab = await openTab();
  await tab.getByRole('button', { name: 'Start', exact: true }).first().click();
  await until(async () => (await tab.title()).startsWith('24:5') || await tab.title(), 'The round has started');
  await tab.evaluate(() => {
    window.isBehind = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const seconds = async () => {
    const [minutes, rest] = (await tab.title()).slice(0, 5).split(':').map(Number);
    return minutes * 60 + rest;
  };
  const before = await seconds();
  await new Promise(resolve => setTimeout(resolve, 4000));
  const gone = before - await seconds();
  assert.ok(gone >= 3, `The timer goes on in a tab behind another one, but in 4 seconds it moved ${gone}`);
  assert.deepEqual(problems, []);
  await context.close();
}

export async function checkTwoTabs(browser, origin) {
  await Promise.all([checkReminders, checkNotes, checkTimer, checkPausedElsewhere, checkTabBehind].map(check => check(browser, origin)));
  console.log('Two tabs without an account keep and show each other\'s work, and the timer goes on in both and counts once');
}
