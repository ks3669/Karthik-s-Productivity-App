import assert from 'node:assert/strict';
import { openToday } from './leaves.mjs';
import { DESKTOP, NOTES, PASSPHRASE, REMINDERS, note, open, until } from './account.mjs';
import { serverRows } from './serverRows.mjs';
import { readDevice } from './storage.mjs';

// Several people use one browser. When one of them signs out or in, here or in another tab, nothing may be
// left for the next one: not on the page, not in the storage, not in a message, and not in the work of the next
// account. The focus timer is the hardest part, because it goes on by itself. Everything here is made up.

const TIMER = 'karthik_playground_pomodoro_v1';
const HISTORY = 'karthik_playground_pomo_history_v1';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const BEN = '00000000-0000-4000-8000-0000000000b2';
const MINUTE = 60_000;

const timer = (taskLabel, focus, completedFocusSessions) => ({
  durations: { focus, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: focus * 60, isRunning: false, endTime: null,
  completedFocusSessions, soundEnabled: true, autoStart: false, taskLabel
});
const reminder = (id, title) => ({ id, title, tag: 'General', completed: false, createdAt: 1, subReminders: [], schedule: null });

const homeLine = tab => tab.locator('.today').getByRole('searchbox', { name: /notes and reminders, or add one/ });

export async function checkNextPerson(browser, origin) {
  await Promise.all([
    [[oneAfterTheOther, DESKTOP], [oneAfterTheOther, PHONE], [clearedByAGuest]], [[halfTyped], [inAnotherTab], [samePersonWithAVault]]
  ].map(async walks => {
    for (const [walk, screen] of walks) {
      await walk(browser, origin, screen).catch(error => {
        error.message = `${walk.name}: ${error.message}`;
        throw error;
      });
    }
  }));
  console.log('One browser, several people: the timer, its message, half-typed words, cleared data and a vault passed');
}

/** Opens the app like `open`, with what these walks need on top. */
async function start(browser, origin, screen, signedIn, address, saved) {
  const opened = await open(browser, origin, screen, signedIn, address, { saved, now: Date.now() });
  const { page, server } = opened;
  const go = async (tab, view) => {
    await tab.evaluate(name => { location.hash = name; }, view);
    await tab.locator(view === 'pomodoro' ? '#timerDisplay' : '.page').first().waitFor();
  };
  return {
    ...opened, go,
    /** What the page of the timer shows. While the clock runs the time is left out. */
    clock: (tab, wanted) => until(async () => await tab.evaluate(() => {
      const [time, press] = ['#timerDisplay', '#startPauseBtn'].map(one => document.querySelector(one)?.textContent.trim());
      return `${press === 'Pause' ? '' : `${time} `}${press} "${document.querySelector('[aria-label="Current focus task"]')?.value}"`;
    }) === wanted, `the timer shows ${wanted}`),
    /** Another tab of the same browser. */
    async tab(view) {
      const other = await page.context().newPage();
      await other.goto(`${origin}/#${view}`);
      await other.locator('.ws-shell').waitFor();
      return other;
    },
    async signOut(tab = page) {
      await go(tab, 'settings');
      await tab.getByRole('button', { name: 'Sign out here', exact: true }).click();
      await tab.getByText('Guest session', { exact: true }).waitFor();
    },
    /** The button in the frame opens the window over the page. A phone has it only in Settings. */
    async signIn(address) {
      if (screen.isMobile) await go(page, 'settings');
      await page.getByRole('button', { name: 'Sign in or sign up' }).first().click();
      const email = page.getByLabel('Email');
      assert.equal(await email.inputValue(), '', 'the window does not know who was here before');
      await email.fill(address);
      await page.getByLabel('Password', { exact: true }).fill('Made up for a test 1!');
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Sign in or sign up' }).first().waitFor({ state: 'detached' });
    },
    /** From now on the server knows Ben, with this work. */
    bensTurn(rows) {
      server.rows = serverRows(rows);
      const user = { id: BEN, email: 'ben@example.invalid', user_metadata: { username: 'ben' } };
      const answer = [{ ok: true, access_token: 'b', expires_at: Date.now() / 1000 + 3600, user }];
      server.auth = { signin: answer, refresh: answer };
    },
    /** Nobody finds these words on this page, or anywhere on this device. */
    async nothingOf(tab, words, everywhere = true) {
      const seen = await tab.evaluate(() => [document.title, document.body.innerText,
        ...[...document.querySelectorAll('input, textarea')].map(field => field.value)].join('\n'));
      const found = `${seen}\n${everywhere ? await tab.evaluate(readDevice) : ''}`.split('\n').filter(line => words.test(line));
      assert.deepEqual(found.map(line => line.slice(0, 160)), [], `${words} is left`);
    },
    /** Work of a guest, for later. */
    guestHas: work => page.evaluate(all => all.forEach(([key, value]) => localStorage.setItem(key, value)),
      Object.entries(work).map(([key, value]) => [key, JSON.stringify(value)])),
    /** Writes down what the timer tells the browser, and what it takes back. */
    listen: tab => tab.evaluate(() => {
      const told = (window.told = []);
      window.Notification = class {
        static permission = 'granted';
        constructor(_title, { body }) { told.push(body); }
        close() { told.pop(); }
      };
    }),
    told: tab => tab.evaluate(() => window.told),
    startRound: async tab => {
      await go(tab, 'pomodoro');
      await tab.locator('#startPauseBtn').click();
    }
  };
}

/** A round of Ann runs. She signs out, a guest starts one, Ben signs in and starts his, and then the guest is back. */
async function oneAfterTheOther(browser, origin, screen) {
  const day = new Date();
  const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const { page, server, button, press, go, clock, signIn, signOut, bensTurn, guestHas, nothingOf, listen, told, stored, startRound, done } =
    await start(browser, origin, screen, true, '/#pomodoro', {
      [TIMER]: timer('Quokka call', 3, 1234), [HISTORY]: { [today]: { minutes: 333, sessions: 111 } }
    });
  const guest = timer('Wash the car', 25, 2);
  await guestHas({ [TIMER]: guest });
  await listen(page);
  await clock(page, '03:00 Start "Quokka call"');
  await page.getByText(/333/).first().waitFor();
  await press('Toggle ambient focus soundscape');
  await startRound(page);
  await clock(page, 'Pause "Quokka call"');

  await signOut();
  await nothingOf(page, /Quokka/);
  // Her round would be over now. Nothing rings, nothing is told, and nothing is written down.
  await page.clock.fastForward(4 * MINUTE);
  await go(page, 'pomodoro');
  await clock(page, '25:00 Start "Wash the car"');
  assert.deepEqual([await told(page), await stored(TIMER), await stored(HISTORY)], [[], guest, null]);
  await nothingOf(page, /Quokka|\b1,?234\b.*round|\b333\b.*min/);
  // The rain that somebody turned on goes on, and the button still turns it off.
  const sound = button('Toggle ambient focus soundscape');
  assert.equal(await sound.getAttribute('aria-pressed'), 'true');
  await sound.click();
  await sound.click();
  assert.equal(await sound.getAttribute('aria-pressed'), 'false');

  await press('Start');
  await clock(page, 'Pause "Wash the car"');
  const bens = timer('Feed the fish', 15, 77);
  bensTurn({ [TIMER]: bens, [NOTES]: [] });
  await signIn('ben@example.invalid');
  await go(page, 'pomodoro');
  await clock(page, '15:00 Start "Feed the fish"');
  assert.deepEqual(server.rows.get(TIMER), bens, 'signing in changes nothing of the account');
  await press('Start');
  await until(() => server.rows.get(TIMER).isRunning, 'the account saves its own round');
  const { ends, ...bensTimer } = server.rows.get(TIMER);
  assert.deepEqual({ ...bensTimer, isRunning: false, endTime: null, remainingSeconds: 900 }, bens);
  assert.deepEqual(ends, [bensTimer.endTime], 'only the round of the one who is here now, and none of the person before');
  assert(!/Quokka|Wash/.test(JSON.stringify([...server.rows])), 'nobody else is in the account');

  // At the next visit nobody is signed in any more. The round of the guest went on meanwhile.
  server.auth = { refresh: [401, {}] };
  await page.reload();
  await clock(page, 'Pause "Wash the car"');
  await press('Pause');
  await until(async () => !(await stored(TIMER)).isRunning, 'the timer of the guest is saved again');
  await nothingOf(page, /Quokka|Feed the fish/);
  await done();
}

/** Ann signs out in one tab. In the other one a round is over, its question waits, and a break runs. */
async function inAnotherTab(browser, origin) {
  const { page, clock, tab, signOut, nothingOf, listen, told, startRound, done } =
    await start(browser, origin, DESKTOP, true, '/#pomodoro', { [TIMER]: timer('Quokka call', 3, 1234) });
  await listen(page);
  await startRound(page);
  await page.clock.fastForward(4 * MINUTE);
  await page.getByText('Round done.').waitFor();
  assert.deepEqual(await told(page), ['Finished: Quokka call. Time for a break.']);
  await page.locator('#startPauseBtn').click();
  await clock(page, 'Pause "Quokka call"');

  // Only one tab tells that a round is over, whichever is first. So this one opens when that is done.
  const other = await tab('settings');
  await signOut(other);
  await clock(page, '25:00 Start ""');
  assert.equal(await page.getByText('Round done.').count(), 0);
  assert.deepEqual(await told(page), [], 'the message is taken back');
  await page.clock.fastForward(6 * MINUTE);
  for (const one of [page, other]) await nothingOf(one, /Quokka/);
  await done();
}

/** Words that somebody is still typing only ever go to the person who types them. */
async function halfTyped(browser, origin) {
  const { page, server, tab, go, signIn, signOut, bensTurn, guestHas, nothingOf, stored, done } =
    await start(browser, origin, DESKTOP, true, '/#reminder', { [REMINDERS]: [reminder('paint', 'Buy paint')] });
  const anns = server.rows;
  await guestHas({ [REMINDERS]: [reminder('soap', 'Buy soap')], [NOTES]: [note('shed', 'Shed plan')] });
  const [paper, line, other] = [await tab('notes'), await tab('notes'), await tab('settings')];
  const tabs = [page, paper, line];
  const see = titles => Promise.all(titles.map((title, i) => tabs[i].getByText(title, { exact: true }).first().waitFor()));
  /** In one tab a reminder and a step of another one, in the next one the words of a note, and in the last one a new note. */
  const type = async (word, ofReminder, ofNote) => {
    await page.getByLabel('New primary reminder').fill(`${word} line`);
    await page.getByRole('button', { name: `Add a step to: ${ofReminder}` }).click();
    await page.getByLabel('New step').fill(`${word} step`);
    await paper.getByText(ofNote, { exact: true }).first().click();
    await paper.getByRole('button', { name: 'Edit note', exact: true }).click();
    await paper.locator('.ProseMirror[contenteditable=true]').click();
    await paper.keyboard.type(`${word} words `);
    await line.getByRole('textbox', { name: 'Write a note' }).fill(`${word} note`);
    await go(other, 'home');
    await openToday(other);
    await homeLine(other).fill(`${word} home`);
    await go(other, 'settings');
  };
  /** On Home nothing waits for the next one. */
  const homeIsEmpty = async words => {
    await go(other, 'home');
    await openToday(other);
    assert.equal(await homeLine(other).inputValue(), '', 'the line on Home is empty');
    await nothingOf(other, words, false);
  };
  await type('Zebra', 'Buy paint', 'Cloud plan');
  await signOut(other);
  await see(['Buy soap', 'Shed plan', 'Shed plan']);
  for (const one of tabs) await nothingOf(one, /Zebra/);
  await homeIsEmpty(/Zebra/);

  // The other way round. Ben signs in over the page on which a guest is still typing.
  await type('Heron', 'Buy soap', 'Shed plan');
  bensTurn({ [REMINDERS]: [reminder('fish', 'Feed the fish')], [NOTES]: [note('tank', 'Fish tank')] });
  await signIn('ben@example.invalid');
  await see(['Feed the fish', 'Fish tank', 'Fish tank']);
  for (const one of tabs) await nothingOf(one, /Zebra|Heron/, false);
  await homeIsEmpty(/Zebra|Heron/);
  // Whatever a page saves when it goes is with the server before this one.
  await page.getByLabel('New primary reminder').fill('Clean the glass');
  await page.keyboard.press('Enter');
  await until(() => /Clean the glass/i.test(JSON.stringify(server.rows.get(REMINDERS))), 'the account saves');
  assert(!/Zebra|Heron|Buy|Shed/.test(JSON.stringify([...server.rows])), 'the account of Ben has only what he wrote');

  await signOut(other);
  await see(['Buy soap', 'Shed plan']);
  // The note that the guest has begun may be open there and not the list, so only the work of Ben has to be gone.
  await line.getByText('Fish tank', { exact: true }).first().waitFor({ state: 'detached' });
  await until(async () => /Heron words/.test(JSON.stringify(await stored(NOTES))), 'the guest has the words');
  for (const one of tabs) await nothingOf(one, /Zebra|fish|Clean/i);
  // The words of Ann are not lost either. They are in her note as soon as she is back.
  [server.auth, server.rows] = [{}, anns];
  await signIn('ann@example.invalid');
  await until(() => /Zebra words/.test(JSON.stringify(anns.get(NOTES))), 'the note of Ann has the words');
  assert(!/Heron|soap|Shed|fish|Clean/i.test(JSON.stringify([...anns])), 'the account of Ann has only what she wrote');
  await done();
}

/** "Clear data" in one tab sets the timer back in every tab, with its question and the minutes of today. */
async function clearedByAGuest(browser, origin) {
  const { page, go, clock, tab, nothingOf, listen, told, stored, startRound, done } =
    await start(browser, origin, DESKTOP, false, '/#pomodoro', { [TIMER]: timer('Wash the car', 3, 7) });
  await listen(page);
  await startRound(page);
  await page.clock.fastForward(4 * MINUTE);
  await page.getByText('Round done.').waitFor();
  await page.locator('#startPauseBtn').click();
  await clock(page, 'Pause "Wash the car"');
  await until(async () => Object.values(await stored(HISTORY) ?? {})[0]?.minutes === 3, 'the minutes of today are saved');
  const other = await tab('pomodoro');
  await clock(other, 'Pause "Wash the car"');

  await go(other, 'settings');
  await other.getByRole('button', { name: 'Clear data', exact: true }).click();
  await other.getByRole('button', { name: 'Delete all of it', exact: true }).click();
  await other.locator('.said-words').getByText('Your reminders, notes and statements here are deleted').waitFor();
  await go(other, 'pomodoro');
  for (const one of [page, other]) {
    await clock(one, '25:00 Start ""');
    assert.equal(await one.getByText('Round done.').count(), 0);
  }
  await page.clock.fastForward(6 * MINUTE);
  for (const one of [page, other]) await nothingOf(one, /Wash the car/);
  assert.deepEqual([await stored(TIMER), await stored(HISTORY), await told(page)], [null, null, []]);
  await done();
}

/** Whoever turns a vault on, locks it and opens it again is still the same person. */
async function samePersonWithAVault(browser, origin) {
  const { page, button, press, go, clock, startRound, done } =
    await start(browser, origin, DESKTOP, true, '/#pomodoro', { [TIMER]: timer('Quokka call', 50, 1234) });
  await startRound(page);
  await go(page, 'settings');
  await page.locator('.ws-shell').evaluate(frame => { frame.id = 'same'; });
  await press('Turn on vault');
  for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
  await press('Continue to recovery key');
  await page.getByText('I saved my recovery key somewhere safe.').click();
  await press('Encrypt my workspace now');
  await button('Lock vault').waitFor();
  assert.equal(await page.locator('#same').count(), 1, 'turning it on starts nothing afresh');
  await go(page, 'pomodoro');
  await clock(page, 'Pause "Quokka call"');

  // A locked vault takes the pages away. The round is still hers when it opens. A sentence that is nowhere saved is gone.
  await go(page, 'home');
  await openToday(page);
  await homeLine(page).fill('Quokka sentence');
  await go(page, 'settings');
  await press('Lock vault');
  await page.getByLabel('Vault passphrase', { exact: true }).fill(PASSPHRASE);
  await press('Unlock vault');
  await button('Lock vault').waitFor();
  await go(page, 'home');
  await openToday(page);
  assert.equal(await homeLine(page).inputValue(), '', 'the vault has closed over it');
  await go(page, 'pomodoro');
  await clock(page, 'Pause "Quokka call"');
  await done();
}
