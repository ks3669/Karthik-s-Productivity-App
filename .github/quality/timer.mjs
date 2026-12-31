import assert from 'node:assert/strict';
import { readableOnThePicture } from './sky.mjs';

// The Focus Timer shows one clock, and keeps everything else out of the way. What is out of the way is
// easily lost, so this goes to all of it: every button and key of the clock, the breaks, own lengths,
// the chime, the background sound, the message at the end, the rounds, the focus log, and the reminders
// to choose from. On small screens the button to start has to be in sight, whatever else comes in.
// Each workspace is a guest with made-up reminders. Its clock stands still until the walk moves it.

/** Wednesday December 23, 2026, 9:40. The device is set to UTC. */
const NOW = Date.UTC(2026, 11, 23, 9, 40);
const REMINDERS = 'karthik_playground_reminders_v1';
const NOTES = 'karthik_playground_notes_v1';
const TIMER = 'karthik_playground_pomodoro_v1';
const HISTORY = 'karthik_playground_pomo_history_v1';
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const TOUCH = { hasTouch: true, isMobile: true };
const MINUTE = 60_000;

/** Written just before the page opens, so it rings no catch-up alert. */
const reminder = (title, date = null, time = null, more = {}) => ({
  id: `timer-${title}`, title, tag: 'General', completed: false, createdAt: NOW - 5 * MINUTE, subReminders: [],
  schedule: date && { date, time, repeat: 'none' }, ...more
});
const SAVED = [
  reminder('Sort the photos'),
  reminder('Call the dentist', '2026-12-23', '15:00'),
  reminder('Send the invoice', '2026-12-22'),
  reminder('Pay the rent', '2027-01-01', '09:00'),
  reminder('Bake bread', '2026-12-23', null, { completed: true, completedAt: NOW - 10 * MINUTE })
];

export async function checkTimer(browser, origin) {
  // Two at a time. More open pages would only make each other slow.
  await Promise.all([[smallScreens, theScene, allItsWords], [theClock, theRounds, theLine, moreTime, calmMotion]].map(async walks => {
    for (const walk of walks) await walk(browser, origin);
  }));
  console.log('Focus Timer: the clock, its keys, breaks, own lengths, sounds, rounds, focus log, reminders and the scene passed');
}

/** Asks again until the answer is yes. The clock of the page stands still, so it cannot do the waiting. */
async function until(isTrue, words) {
  for (let i = 0; i < 100; i += 1) {
    if (await isTrue()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail(words);
}

/** Runs in the page before the app starts: saves what the guest has, and writes down every sound and message. */
function prepare(saved) {
  try {
    if (!localStorage.getItem('timer-walk')) for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, value);
  } catch {
    // A blank page has no storage to save to.
  }
  const heard = (window.heard = { tones: 0, playing: 0, messages: [] });
  const wrap = (kind, name, more) => {
    const before = kind.prototype[name];
    kind.prototype[name] = function (...args) {
      more(this);
      return before.apply(this, args);
    };
  };
  wrap(AudioScheduledSourceNode, 'start', node => (heard.tones += node instanceof OscillatorNode ? 1 : 0));
  wrap(AudioBufferSourceNode, 'start', () => (heard.playing += 1));
  wrap(AudioScheduledSourceNode, 'stop', node => (heard.playing -= node instanceof AudioBufferSourceNode ? 1 : 0));
  window.Notification = class {
    static permission = 'granted';
    constructor(title, { body = '' } = {}) {
      heard.messages.push(`${title} ${body}`);
    }
    close() {}
  };
}

async function openGuest(browser, origin, screen, { reminders = SAVED, timer = null, history = null, view = 'pomodoro' } = {}) {
  const errors = [];
  const context = await browser.newContext({ serviceWorkers: 'block', timezoneId: 'UTC', reducedMotion: 'reduce', ...screen });
  context.setDefaultTimeout(8000);
  context.on('weberror', error => errors.push(error.error().message));
  const saved = { [REMINDERS]: reminders, [NOTES]: [], ...(timer && { [TIMER]: timer }), ...(history && { [HISTORY]: history }) };
  await context.addInitScript(prepare, {
    ...Object.fromEntries(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)])),
    karthik_playground_seed10_v1: 'done', 'timer-walk': 'saved'
  });
  // Keep all traffic on the local static server, and note anything that tries to leave it.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return url.pathname.startsWith('/api/') ? route.fulfill({ status: 401, json: {} }) : route.continue();
    errors.push(`Left the page: ${url.href}`);
    return route.abort();
  });
  const page = await context.newPage();
  await page.clock.install({ time: NOW });
  await page.goto(`${origin}/#${view}`);
  await page.locator(view === 'pomodoro' ? '.timer' : '.page').first().waitFor();
  await page.clock.pauseAt(NOW + 10_000);
  const button = name => page.getByRole('button', { name, exact: true });
  return {
    page, button,
    line: page.getByLabel('Current focus task'),
    press: name => button(name).click(),
    kind: name => page.getByRole('tab', { name, exact: true }).click(),
    /**
     * Time goes by, from the end of one round to the end of the next. There the page asks the browser whether another
     * tab does it. That answer takes a moment, in which the clock of this test stands still.
     */
    async later(ms) {
      const toTheEnd = () => page.evaluate(() => {
        if (document.querySelector('#startPauseBtn')?.textContent.trim() !== 'Pause') return Infinity;
        const [minutes, seconds] = document.querySelector('#timerDisplay').textContent.split(':').map(Number);
        return (minutes * 60 + seconds) * 1000;
      });
      for (let left = ms; left > 0;) {
        const step = Math.min(left, await toTheEnd());
        await page.clock.runFor(step);
        left -= step;
        await until(async () => await toTheEnd() > 0, 'A round that is over ends');
      }
    },
    /** The kind, the time, the word below it, the main button and how full the ring is. */
    shows: () => page.evaluate(() => {
      const words = selector => document.querySelector(selector).textContent;
      const kind = [...document.querySelectorAll('[role=tab][aria-selected=true]')].find(tab => tab.checkVisibility());
      const ring = 100 - document.querySelector('.timer .is-left').getAttribute('stroke-dashoffset');
      const state = document.querySelector('#timerStatus').firstChild.textContent;
      return `${kind.textContent} ${words('#timerDisplay')} ${state} ${words('#startPauseBtn')} ${Math.round(ring)}%`;
    }),
    rounds: () => page.locator('.timer-today').evaluate(line =>
      `${line.querySelectorAll('.is-done').length} of ${line.querySelectorAll('i').length}: ${line.textContent}`),
    heard: () => page.evaluate(() => window.heard),
    stored: key => page.evaluate(name => JSON.parse(localStorage.getItem(name)), key),
    /** Waits for a page that opens for the first time. For that the clock has to go on a little. */
    opens: part => until(async () => {
      await page.clock.runFor(100);
      return part.isVisible();
    }, `The page opens with ${part}`),
    said: words => page.locator('.said-words').getByText(words, { exact: true }).waitFor(),
    settings: async change => {
      await button('Timer settings').click();
      await change(page.locator('.menu'));
      await page.keyboard.press('Escape');
      await page.locator('.menu').waitFor({ state: 'detached' });
    },
    async done() {
      assert.deepEqual(errors, [], 'No page error, and no request left the test server');
      await context.close();
    }
  };
}

async function theClock(browser, origin) {
  const { page, line, press, kind, later, opens, shows, rounds, done } = await openGuest(browser, origin, DESKTOP);
  assert.equal(await shows(), 'Focus 25:00 Ready Start 100%');
  await press('Start');
  await later(MINUTE);
  assert.equal(await shows(), 'Focus 24:00 Focusing Pause 96%', 'The time and the ring run out together');
  assert.equal(await page.title(), '24:00 | Focus · Focus Timer');
  await kind('Focus');
  assert.equal(await shows(), 'Focus 24:00 Focusing Pause 96%', 'The kind that is chosen already changes nothing');
  await press('Pause');
  await later(MINUTE);
  assert.equal(await shows(), 'Focus 24:00 Paused Resume 96%', 'A pause keeps the time');
  await press('Resume');
  await later(10_000);
  assert.equal(await shows(), 'Focus 23:50 Focusing Pause 95%');
  await press('Reset');
  assert.equal(await shows(), 'Focus 25:00 Ready Start 100%');

  await press('Start');
  await kind('Long break');
  assert.equal(await shows(), 'Long break 15:00 Ready Start 100%', 'Another kind stops the clock');
  await press('Skip');
  assert.equal(await shows(), 'Focus 25:00 Ready Start 100%');
  await press('Start');
  await press('Skip');
  assert.equal(await shows(), 'Short break 05:00 Ready Start 100%', 'Skip goes on and waits');
  assert.equal(await rounds(), '0 of 4: No rounds yet today', 'A round that was skipped does not count');

  // Somebody who hears the page is told when something begins, and then only every five minutes.
  const told = () => page.locator('#timerStatus').textContent();
  assert.equal(await told(), 'Ready, 5 minutes');
  await kind('Focus');
  await page.keyboard.press('Space');
  await later(MINUTE);
  assert.equal(await told(), 'Focusing, less than 25 minutes left', 'Space starts it');
  await later(2 * MINUTE);
  assert.equal(await told(), 'Focusing, less than 25 minutes left');
  await later(2 * MINUTE);
  assert.equal(await told(), 'Focusing, less than 20 minutes left');

  await line.click();
  await page.keyboard.type('Read a report or two');
  assert.equal(await shows(), 'Focus 20:00 Focusing Pause 80%', 'No letter in the line reaches the clock');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  assert.equal(await told(), 'Paused, 20 minutes left', 'Enter leaves the line, and Space is for the clock again');
  await page.keyboard.press('r');
  assert.equal(await shows(), 'Focus 25:00 Ready Start 100%', 'R sets it back');
  assert.equal(await line.inputValue(), 'Read a report or two', 'and leaves the words alone');
  await page.locator('.timer-keys').getByText('Space').waitFor();

  // It goes on while another page is open, and after the page was loaded again.
  await page.keyboard.press('Space');
  const goesOn = async () => assert.match(await shows(), /^Focus 2[34]:\d\d Focusing Pause 9[56]%$/);
  await press('Notes');
  await opens(page.getByRole('heading', { name: 'Notes', exact: true }));
  await later(MINUTE);
  await page.getByRole('button', { name: /^Focus Timer/ }).click();
  await opens(page.locator('.timer'));
  await goesOn();
  await page.reload();
  await opens(page.locator('.timer'));
  await goesOn();
  assert.equal(await line.inputValue(), 'Read a report or two');
  await done();
}

async function theRounds(browser, origin) {
  const timer = { durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 1500, isRunning: false,
    endTime: null, completedFocusSessions: 37, soundEnabled: true, autoStart: false, taskLabel: '' };
  const { page, line, button, press, later, opens, shows, rounds, heard, stored, said, settings, done } =
    await openGuest(browser, origin, DESKTOP, { timer, history: { '2026-12-22': { minutes: 75, sessions: 3 } } });
  assert.equal(await rounds(), '1 of 4: No rounds yet today · 37 so far', 'All rounds are shown, also on a day without one');

  await settings(async menu => {
    // Typed like a person does it: the old number goes, and the field stays empty until the new one comes.
    const focus = menu.getByLabel('Focus minutes');
    await focus.click();
    for (const key of ['End', 'Backspace', 'Backspace', '3', '0']) await page.keyboard.press(key);
    assert.equal(await focus.inputValue(), '30');
    await focus.fill('2');
    await menu.getByLabel('Short break minutes').fill('3');
    await menu.getByLabel('Long break minutes').fill('4');
  });
  assert.equal(await shows(), 'Focus 02:00 Ready Start 100%', 'A new length is on the clock at once');
  await line.fill('Write the report');
  await line.press('Enter');
  await press('Start');
  await later(2 * MINUTE);
  assert.equal(await shows(), 'Short break 03:00 Ready Start 100%');
  assert.equal(await rounds(), '2 of 4: 1 round today · 2 min · 38 so far');
  assert.deepEqual(await heard(), { tones: 3, playing: 0,
    messages: ['🍅 Focus sprint complete! Finished: Write the report. Time for a break.'] }, 'The end is heard and told');

  await page.getByText('Round done. Keep it in your focus log?').waitFor();
  await press('Save to Notes');
  await said('Saved in your Daily Focus Log');
  assert.equal(await page.locator('.timer-done').count(), 0, 'The question is answered');
  const [log] = await stored(NOTES);
  assert.equal(log.title, 'Daily Focus Log');
  assert.match(log.html, /2m Focus<\/strong>: Write the report <em>\(Dec 23, 9:42/);
  await press('Open Notes');
  await opens(page.getByText('Daily Focus Log').first());
  await press('Focus Timer');

  // Without a chime, and one round after the other: focus, short break, focus, and the long break after four.
  await settings(async menu => {
    await menu.getByRole('switch', { name: 'Chime at the end' }).click();
    await menu.getByRole('switch', { name: 'Start the next round by itself' }).click();
  });
  await press('Start');
  await later(3 * MINUTE);
  assert.equal(await shows(), 'Focus 02:00 Focusing Pause 100%', 'After the break the next round begins by itself');
  await later(2 * MINUTE);
  assert.equal(await shows(), 'Short break 03:00 Resting Pause 100%');
  await press('Dismiss focus log prompt');
  assert.equal(await page.locator('.timer-done').count(), 0);
  await later(5 * MINUTE);
  assert.equal(await shows(), 'Long break 04:00 Resting Pause 100%', 'The long break comes after four rounds');
  assert.equal(await rounds(), '0 of 4: 3 rounds today · 6 min · 40 so far');
  assert.equal((await stored(NOTES)).length, 1, 'Nothing is written down without a yes');
  assert.equal((await heard()).tones, 3, 'No tone while the chime is off');
  assert.equal((await heard()).messages.filter(words => words === '⏱ Break complete! Ready for your next focus sprint.').length, 2);

  // The bar says that the chime is off, and only then.
  await press('Turn the chime back on');
  await said('The chime is back on');
  assert.equal(await button('Turn the chime back on').count(), 0);
  await later(4 * MINUTE);
  assert.equal((await heard()).tones, 6);

  const sound = button('Toggle ambient focus soundscape');
  for (const [words, hint, playing] of [
    ['In the background: rain', 'Rain', 1], ['In the background: brown noise', 'Brown noise', 1], ['Background sound is off', 'Off', 0]
  ]) {
    await sound.click();
    await said(words);
    await later(400);
    assert.deepEqual(await sound.evaluate(one => [one.ariaPressed, one.title || one.ariaDescription]),
      [String(playing > 0), `Background sound: ${hint}`], `${words}: the button says so too`);
    assert.equal((await heard()).playing, playing, words);
  }

  await page.reload();
  await opens(page.locator('.timer'));
  assert.equal(await rounds(), '0 of 4: 3 rounds today · 6 min · 40 so far');
  await settings(async menu => {
    assert.deepEqual(await menu.locator('input').evaluateAll(all => all.map(one => one.value)), ['2', '3', '4']);
    assert.deepEqual(await menu.getByRole('switch').evaluateAll(all => all.map(one => one.ariaChecked)), ['true', 'true']);
  });
  await done();
}

async function theLine(browser, origin) {
  const { page, line, press, opens, shows, stored, done } = await openGuest(browser, origin, DESKTOP, { view: 'reminder' });
  const offers = async () => {
    await page.locator('.timer .panel.is-on').waitFor();
    return page.locator('.timer .hit').evaluateAll(all => all.map(one => [...one.children].slice(1).map(part => part.textContent).join(', ')));
  };
  const isShut = () => page.locator('.timer .panel.is-on').waitFor({ state: 'detached' });

  // From the list of reminders it is the card, and from there the whole page. Nobody has to type.
  await page.getByText('Call the dentist', { exact: true }).hover();
  await press('Focus on reminder: Call the dentist');
  await press('Open the Focus Timer');
  await opens(line);
  assert.equal(await line.inputValue(), 'Call the dentist');
  assert.equal(await shows(), 'Focus 25:00 Ready Start 100%', 'It is ready, and the person starts it');

  // Here the open ones wait below the line. The one that stands in it is not offered again.
  await line.click();
  assert.deepEqual(await offers(), ['Send the invoice, since yesterday', 'Sort the photos, any day']);
  await page.getByRole('option', { name: 'Sort the photos' }).click();
  await isShut();
  assert.equal(await line.inputValue(), 'Sort the photos');
  await page.keyboard.press('Space');
  assert.equal(await shows(), 'Focus 25:00 Focusing Pause 100%', 'After choosing, Space starts the clock');

  // Typed words find a later one too, and the keyboard alone is enough.
  await line.click();
  await line.fill('rent');
  assert.deepEqual(await offers(), ['Pay the rent, Jan 1, 9:00 AM']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await isShut();
  assert.equal(await line.inputValue(), 'Pay the rent');
  assert.equal(await shows(), 'Focus 25:00 Focusing Pause 100%', 'Another task does not stop the clock');
  assert.deepEqual(await stored(REMINDERS), SAVED, 'The reminders are only looked at');
  await done();
}

/** Some things take longer. One button opens the five lengths, and the clock goes on with what was chosen. */
async function moreTime(browser, origin) {
  const { page, button, press, kind, later, said, shows, done } = await openGuest(browser, origin, DESKTOP);
  await page.locator('.timer .kind-line').getByText('Little by little, it gets done.').waitFor();
  await press('Start');
  await later(MINUTE);
  await press('Add time');
  assert.deepEqual(await page.locator('.add-times button').allInnerTexts(), ['5', '10', '15', '30', '60']);
  await later(400);
  await press('Add 10 minutes');
  assert.equal(await shows(), 'Focus 34:00 Focusing Pause 97%', 'Ten minutes more, and the clock goes on');
  await said('10 minutes added');
  await press('Undo');
  assert.equal(await shows(), 'Focus 24:00 Focusing Pause 96%', 'and they can be taken back');
  // Escape closes the lengths and leaves the clock alone.
  await later(400);
  await press('Add time');
  await page.keyboard.press('Escape');
  await button('Add time').waitFor();
  assert.equal(await shows(), 'Focus 24:00 Focusing Pause 96%');
  await kind('Short break');
  assert.equal(await button('Add time').count(), 0, 'A break is as long as it is');
  assert.equal(await page.locator('.timer .kind-line').count(), 0);
  await done();
}

/** However long the reminder is, all of its words are in sight in both views, and the clock and its button are in reach. */
async function allItsWords(browser, origin) {
  const sentence = 'Think about taking the context outside of the window, and what that means for the chapter on memory. ';
  for (const [width, height] of [[390, 844], [375, 667], [1280, 800], [1710, 970]]) for (const view of ['plain', 'scene']) {
    for (const words of [sentence.trim(), sentence.repeat(2).trim(), sentence.repeat(4).trim()]) {
      const at = `${width} × ${height}, ${view}, ${words.length} letters`;
      const timer = { durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 90, view, soundEnabled: false, taskLabel: words };
      const { page, line, button, later, opens, done } =
        await openGuest(browser, origin, { viewport: { width, height }, ...(width < 900 && TOUCH) }, { timer, reminders: [] });
      await opens(line);
      await button('Resume').waitFor();
      await later(500);
      const seen = () => line.evaluate(one => {
        const { fontSize, maxHeight } = getComputedStyle(one);
        return { hidden: one.scrollHeight - one.clientHeight, size: parseFloat(fontSize), fit: one.dataset.fit, height: one.style.height, maxHeight };
      });
      // The words are fitted anew in the next picture that is drawn. On a busy machine that takes a moment.
      let { hidden, size, ...how } = await seen();
      for (let i = 0; hidden > 1 && i < 40; i += 1) {
        await new Promise(resolve => setTimeout(resolve, 50));
        ({ hidden, size, ...how } = await seen());
      }
      // Only 400 letters and more on a phone are scrolled, in their own place.
      if (words.length < 400 || width > 900) assert(hidden <= 1, `${at}: all words are in sight, ${hidden} pixels are not: ${JSON.stringify(how)}`);
      assert(size >= 14, `${at}: and big enough to read`);
      if (words.length < 400) for (const part of [page.locator('#timerDisplay'), button('Resume')]) {
        assert.deepEqual(await part.evaluate(its => {
          const one = its.closest('.timer-dial') ?? its; // The ring is drawn over the time.
          const { left, right, top, bottom } = one.getBoundingClientRect();
          const above = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          return top >= 0 && bottom <= innerHeight && one.contains(above) ? [] : [one.className, top, bottom, above?.outerHTML.slice(0, 120)];
        }), [], `${at}: the clock and its button are in reach`);
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}: no sideways scroll`);
      await done();
    }
  }
}

/** Small screens, also a phone in the browser with its bars, one on its side, and a window at 200 percent. */
const SMALL = [[320, 568], [375, 553], [390, 664], [844, 390], [720, 450]];

/** The other view: the picture of Home as big as the window. The plain one is what everybody gets. */
async function theScene(browser, origin) {
  const { page, button, line, press, kind, later, opens, stored, done } =
    await openGuest(browser, origin, { ...DESKTOP, reducedMotion: 'no-preference' });
  const scene = page.locator('.timer[data-view=scene]');
  const main = page.locator('#startPauseBtn');
  const choose = async (from, to) => {
    await press(`View: ${from}`);
    await page.locator('.menu').getByRole('button', { name: to }).click();
    await button(`View: ${to}`).waitFor();
  };
  const boat = async () => (await page.locator('.sea-boat > svg').first().boundingBox()).x;
  const moving = () => page.evaluate(() => document.getAnimations().filter(one =>
    one.playState === 'running' && String(one.animationName).startsWith('sea-')).length);
  /** The boat glides for a moment. */
  const settle = () => page.waitForTimeout(1500);

  assert.equal(await scene.count(), 0, 'Without a choice there is only the clock');
  await choose('Plain', 'Scene');
  await opens(page.locator('.sea-boat > svg').first());
  assert.equal((await stored(TIMER)).view, 'scene');
  await fillsTheWindow(page, 'at 1280');
  assert.equal(await moving(), 0, 'Nothing moves before the clock runs');

  await settle();
  const from = await boat();
  await press('Start');
  await later(12 * MINUTE);
  await settle();
  const half = await boat();
  assert(half > from + 100, 'The boat is on its way');
  assert(await moving() > 10, 'The dots and the boat move while the clock runs');
  assert.equal(await page.locator('#timerDisplay').textContent(), '13:00');
  // The buttons are away by now. A key brings them back, and does what it always does.
  await page.keyboard.press('Space');
  await button('Resume').waitFor();
  assert.equal(await moving(), 0, 'They stand still in a pause');
  await kind('Short break');
  await settle();
  const there = await boat();
  assert(there > half + 100, 'In a break the boat rests at the other island');
  await kind('Focus');
  await settle();
  assert(Math.abs(await boat() - from) < 2, 'The next round begins at the quiet island');

  await onlyThePicture({ page, line, main, later, press });

  await page.reload();
  await opens(scene);
  await button('View: Scene').waitFor();
  await choose('Scene', 'Plain');
  assert.equal(await page.locator('.sky').count(), 0);
  await page.locator('.ws-sidebar').waitFor();
  assert.equal((await stored(TIMER)).view, undefined, 'Plain needs nothing written down');
  // There is no menu around the picture. So it has its own way back.
  await choose('Plain', 'Scene');
  await press('Back to Home');
  await opens(page.locator('.home-count'));
  await page.locator('.ws-sidebar').waitFor();
  await done();

  for (const size of [...SMALL, [820, 1180], [1280, 800], [1720, 950]]) await theSceneOn(browser, origin, size);
  await theMenuLeftOpen(browser, origin);
}

/** From edge to edge: the picture is as wide as the window and ends with it, and nothing stands around it. */
async function fillsTheWindow(page, at) {
  const { sky, bar, around, sideways } = await page.evaluate(() => {
    const box = one => document.querySelector(one).getBoundingClientRect();
    const { left, right, top, bottom } = box('.timer > .sky');
    return {
      sky: [left, innerWidth - right, top].map(Math.round).join() + (bottom >= innerHeight ? ' down to the end' : ` ${innerHeight - bottom} too short`),
      bar: Math.round(box('.ws-bar').bottom),
      around: document.querySelectorAll('.ws-sidebar, .ws-mobile-dock').length,
      sideways: document.documentElement.scrollWidth > innerWidth
    };
  });
  assert.equal(sky, `0,0,${bar} down to the end`, `The picture fills the window ${at}`);
  assert.equal(around, 0, `No menu stands beside it ${at}`);
  assert(!sideways, `No sideways scroll ${at}`);
}

/** While the clock runs the buttons go away, and the first move brings them back before one of them can be pressed. */
async function onlyThePicture({ page, line, main, later, press }) {
  const faint = part => part.evaluate(async one => {
    const all = [];
    for (let part = one; part; part = part.parentElement) all.push(part);
    await Promise.all(all.flatMap(part => part.getAnimations()).map(({ finished }) => finished.catch(() => {})));
    return all.some(part => getComputedStyle(part).opacity === '0');
  });
  const bar = page.locator('#resetBtn');
  const sound = page.getByRole('button', { name: 'Toggle ambient focus soundscape' });
  await line.fill('Write the report');
  await press('Start');
  await later(3000);
  assert.equal(await faint(main), false, 'For a moment everything stays');
  await later(2000);
  for (const part of [main, bar, sound]) assert.equal(await faint(part), true, 'Then the picture is alone');
  for (const part of [line, page.locator('#timerDisplay')]) assert.equal(await faint(part), false, 'with the task and the time');
  assert.equal(await main.getAttribute('aria-hidden'), null, 'Somebody who hears the page still finds the button');

  const { x, y, width, height } = await main.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
  assert.equal(await main.textContent(), 'Pause', 'The first press only brings the buttons back');
  assert.equal(await faint(main), false);
  await later(500);
  await page.mouse.click(x + width / 2, y + height / 2);
  assert.equal(await main.textContent(), 'Resume', 'The second one is a real one');
  // The keyboard stands on a button that has gone away. "Skip" would end the round without anybody having seen it.
  await main.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  for (const key of ['Enter', 'Space']) {
    await later(5000);
    assert.equal(await faint(main), true, 'The buttons are away again');
    await page.keyboard.press(key);
    assert.equal(await main.textContent(), 'Pause', `The first ${key} only brings them back`);
    assert.equal(await faint(main), false);
  }
  await later(500);
  await page.keyboard.press('Enter');
  assert.equal(await main.textContent(), 'Resume', 'The next key counts');
  await later(10_000);
  assert.equal(await faint(main), false, 'In a pause nothing goes away');
  await line.fill('');
  await press('Reset');
}

/** The menu is open, and the Back of the browser leads into the picture, which has no menu. Everything there can still be pressed. */
async function theMenuLeftOpen(browser, origin) {
  const timer = { durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 90, view: 'scene', soundEnabled: false };
  const { page, press, button, opens, done } = await openGuest(browser, origin, { viewport: { width: 1280, height: 800 } }, { timer, reminders: [] });
  await page.evaluate(() => localStorage.setItem('workspace.sidebar.mode', 'hidden'));
  await page.reload();
  await opens(page.locator('.timer'));
  await press('Back to Home');
  await opens(page.locator('.home'));
  await press('Open sidebar');
  await page.locator('.ws-shade').waitFor();
  await page.goBack();
  await opens(page.locator('.timer'));
  assert.equal(await page.locator('.ws-stage').evaluate(one => one.inert), false, 'the picture can be used after the menu was left open');
  await press('Resume');
  await button('Pause').waitFor();
  await press('Pause');
  // On the way back the menu is closed.
  await press('Back to Home');
  await opens(page.locator('.home'));
  assert.equal(await page.locator('.ws-shade').count(), 0);
  await done();
}

/** Waits until nothing moves any more. A good moment on the way there does not count. */
function comesToRest(page, later, at) {
  let last = '';
  let same = 0;
  return until(async () => {
    await later(100);
    const places = await page.locator('.timer-dial, #startPauseBtn, .timer-done, .alert-toast-box, .menu').evaluateAll(parts =>
      parts.map(part => part.getBoundingClientRect()).map(({ top, bottom }) => `${top} ${bottom}`).join());
    same = places === last ? same + 1 : 0;
    last = places;
    return same === 2;
  }, `${at}: the page comes to rest`);
}

/** On one screen: all of it is in reach, also when reminders are due and when a round is over, and nothing moves for who asked for that. */
async function theSceneOn(browser, origin, [width, height]) {
  const at = `${width} × ${height}`;
  const timer = { durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 90, view: 'scene', soundEnabled: false };
  const due = ['Water the plants', 'Buy milk', 'Call Mia'].map(title => reminder(title, '2026-12-23', '09:41'));
  const { page, button, later, opens, done } =
    await openGuest(browser, origin, { viewport: { width, height }, ...(width < 900 && width !== 720 && TOUCH) }, { timer, reminders: due });
  const reach = async (names, when) => {
    for (const name of names) assert(await button(name).evaluate(one => {
      const { left, right, top, bottom } = one.getBoundingClientRect();
      return left >= 0 && right <= innerWidth && one.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
    }), `${at}: "${name}" is in reach ${when}`);
  };
  await opens(page.locator('.sea-boat > svg').first());
  await fillsTheWindow(page, `at ${at}`);
  await reach(['Back to Home', 'View: Scene', 'Timer settings', 'Full screen', 'Resume', 'Reset', 'Skip', 'Add time'], 'in the scene');
  assert.equal(await page.locator('[role=tab]').evaluateAll(tabs => tabs.filter(tab => tab.checkVisibility()).length), 3, `${at}: one switch`);
  const parts = await page.locator('.ws-bar button').evaluateAll(all => all.filter(one => one.checkVisibility())
    .map(one => one.getBoundingClientRect()).map(({ left, right }) => [Math.round(left), Math.round(right)]).sort((one, other) => one[0] - other[0]));
  assert(parts.every(([left], index) => !index || left >= parts[index - 1][1] - 1), `${at}: nothing overlaps in the bar: ${parts.join(' | ')}`);

  // For somebody who asked for less motion nothing in the picture moves.
  await button('Resume').click();
  await until(() => page.evaluate(() => !document.getAnimations().some(one =>
    one.playState === 'running' && String(one.animationName).startsWith('sea-'))), `${at}: calm motion`);

  // The reminders come due, and the round ends. Then the question comes in as well.
  await later(MINUTE);
  await page.locator('.alert-toast-box').waitFor();
  await later(MINUTE);
  await page.locator('.timer-done').waitFor();
  await later(1000);
  await comesToRest(page, later, at);
  // On the smallest screens there is no room for all of it. There one move of the page has to be enough.
  if (height < 660) await button('Start').evaluate(one => one.scrollIntoView({ block: 'center' }));
  await reach(['Start', 'Skip'], 'beside the reminders and the question');
  await fillsTheWindow(page, `with cards at ${at}`).catch(error => {
    // The page may have been moved a little. Then the picture begins above the window.
    if (height >= 660) throw error;
  });
  await button('Clear all').click();
  await page.locator('.alert-toast-box').waitFor({ state: 'detached' });
  await later(1000);
  await page.locator('.alert-toast-rest').waitFor({ state: 'detached' });
  await comesToRest(page, later, at);
  await reach(['Save to Notes', 'Start'], 'beside the question');
  if (width === 1280) await readableOnThePicture(page, [[1440, 900], [768, 1024], [390, 844]]);
  await done();
}

async function smallScreens(browser, origin) {
  const due = ['Water the plants', 'Buy milk', 'Call Mia'].map(title => reminder(title, '2026-12-23', '09:41'));
  for (const [width, height] of SMALL) {
    const at = `${width} × ${height}`;
    const { page, button, line, press, kind, later, shows, settings, done } =
      await openGuest(browser, origin, { viewport: { width, height }, ...(width !== 720 && TOUCH) }, { reminders: due });
    const atRest = () => comesToRest(page, later, at);
    /** Whether a finger could press it, without moving the page. */
    const isInReach = async (what, when) => assert.equal(await what.evaluate(one => {
      const { left, right, top, bottom } = one.getBoundingClientRect();
      const isMine = y => one.contains(document.elementFromPoint((left + right) / 2, y));
      return isMine(top + 3) && isMine(bottom - 3) && left >= 0 && right <= innerWidth;
    }), true, `${at}: ${when}`);
    const sees = async when => {
      await isInReach(button('Start'), `the button to start is in sight ${when}`);
      await isInReach(button('Skip'), `Skip is in sight ${when}`);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${at}: no sideways scroll ${when}`);
    };
    const fits = async when => {
      await atRest();
      await sees(when);
    };
    await fits('at first');
    assert.equal(await page.getByRole('tab').count(), 3, `${at}: one switch, in the bar or above the clock`);
    await isInReach(page.getByRole('tab', { name: 'Long break' }), 'the switch is in sight');
    await isInReach(line, 'the line is in sight');
    assert.equal(await page.locator('.timer-keys').isVisible(), width === 720, `${at}: the keys are told where there are keys`);
    await isInReach(button('Toggle ambient focus soundscape'), 'the sound is in sight');
    const touch = width === 720 ? 'click' : 'tap';
    await line[touch]();
    await page.getByRole('option', { name: 'Buy milk' })[touch]();
    assert.equal(await line.inputValue(), 'Buy milk', `${at}: a reminder can be chosen with a finger too`);
    await settings(async menu => {
      await menu.waitFor();
      await atRest();
      await isInReach(menu.getByRole('switch', { name: 'Chime at the end' }), 'the chime can be reached');
      await isInReach(menu.getByLabel('Long break minutes'), 'the last length can be reached');
      await menu.getByLabel('Focus minutes').fill('1');
    });

    // Reminders come due, and then the question after a round comes in as well. Neither may cover the button.
    // On the smallest screens there is no room for all of it. There one move of the page has to be enough.
    const makesRoom = async when => {
      await atRest();
      if (height < 660) await button('Start').evaluate(one => one.scrollIntoView({ block: 'center' }));
      await sees(when);
    };
    await later(MINUTE);
    await page.locator('.alert-toast-box').waitFor();
    await makesRoom('while three reminders are due');
    await press('Start');
    await later(MINUTE);
    assert.equal(await shows(), 'Short break 05:00 Ready Start 100%');
    await makesRoom('beside the reminders and the question');
    await press('Clear all');
    await page.locator('.alert-toast-box').waitFor({ state: 'detached' });
    // For a second the place of that press rests, so that a second one does not go through to the page.
    await later(1000);
    await page.locator('.alert-toast-rest').waitFor({ state: 'detached' });
    await fits('beside the question');
    await isInReach(button('Save to Notes'), 'the question can be answered');
    await kind('Focus');
    assert.equal(await shows(), 'Focus 01:00 Ready Start 100%');
    await done();
  }
}

async function calmMotion(browser, origin) {
  const moves = async reducedMotion => {
    const { page, press, later, done } = await openGuest(browser, origin, { ...DESKTOP, reducedMotion });
    await press('Start');
    await later(3000);
    const seconds = await page.locator('.timer .is-left').evaluate(ring =>
      Math.max(...getComputedStyle(ring).transitionDuration.split(',').map(parseFloat)));
    await done();
    return seconds;
  };
  assert.equal(await moves('no-preference'), 0.9, 'The ring glides from one second to the next');
  assert(await moves('reduce') < 0.001, 'It does not move for somebody who asked for less motion');
}
