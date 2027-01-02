import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { open, readable, until } from './account.mjs';
import { settled } from './leaves.mjs';
import { readDevice } from './storage.mjs';

// Above the lines of one company somebody can look for a lower price. Our server then reads the company's own pages. Here it
// does not exist, so each answer is made up. Every state of it is walked with a finger on a phone, with a mouse, and with the
// keyboard alone. What leaves the device is compared letter for letter. That nothing else does is checked in `finance.mjs`.

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const COMPUTER = { viewport: { width: 1280, height: 900 } };
/** Saturday January 2, 2027, a quarter past nine in Texas. */
const NOW = Date.UTC(2027, 0, 2, 15, 15);
const KEY = 'karthik_playground_finance_v1';
const source = name => readFileSync(`src/features/finance/${name}.ts`, 'utf8');
/** With this one the lines count as read, so no model is asked about them. */
const VERSION = Number(source('guess/version').match(/GUESSER_VERSION = (\d+)/)[1]);

const CHARGES = [['05', 'IRONWOOD FITNESS', 'Ironwood Fitness', 3499], ['07', 'TUNEHAVEN.COM', 'Tunehaven', 1299], ['12', 'REELBOX', 'Reelbox', 1549],
  ['16', 'LINGOPATH INC', 'Lingopath', 1299], ['20', 'Zelle payment to KATHERINE WALKER', undefined, 2000], ['28', 'MONTHLY SERVICE FEE', undefined, 1200]];
const rows = ['2026-12', '2026-11', '2026-10'].flatMap(month => CHARGES.map(([day, description, company, amount]) => ({
  id: `${month}-${day}`, accountId: 'a', importId: 'i', date: `${month}-${day}`, description, amount: -amount,
  ...(company && { company, companyBy: 'model', category: 'Subscriptions', categoryBy: 'model' })
})));
const FINANCE = { version: 1, rules: [], series: [], rows, accounts: [{ id: 'a', name: 'Checking', kind: 'checking', lastDigits: '4417' }],
  imports: [{ id: 'i', accountId: 'a', fileName: 'made-up.csv', at: NOW, lines: rows.length, from: '2026-10-05', to: '2026-12-28', read: true, readBy: VERSION }] };

const STUDENTS = { groups: ['students'], said: 'Try Tunehaven Premium Student free for 1 month, just $5.99/month after that.',
  terms: 'Offer available only to students at an accredited higher education institution and if you haven’t tried Premium before.', link: 'https://www.tunehaven.example/us/student/' };
const SERVING = { groups: ['teachers', 'military'], said: 'Teachers and military get 25% off a yearly plan.', link: 'https://tunehaven.example/discounts' };
/** The longest that an answer can have, in one piece. */
const LONGEST = { groups: ['medical', 'assistance', 'responders', 'seniors'], said: 'w'.repeat(320), terms: 'M'.repeat(320), link: `https://www.tunehaven.example/${'long-way/'.repeat(30)}` };

export async function checkFinancePrices(browser, origin) {
  await Promise.all([['phone', PHONE], ['computer', COMPUTER], ['keyboard', { ...COMPUTER, reducedMotion: 'reduce' }]].map(([name, screen]) =>
    lookingForPrices(browser, origin, name, screen).catch(error => { throw new Error(`${name}: ${error.message}`, { cause: error }); })));
  console.log('A lower price: every state by finger, mouse and keyboard, and only the name leaves, or the typed address, passed');
}

/** Puts the lines where the app keeps those of a guest. It makes that place itself, a moment after it starts. */
const save = (page, data) => until(() => page.evaluate(([key, value]) => new Promise(resolve => {
  const asked = indexedDB.open('karthik-playground-db');
  asked.onupgradeneeded = () => asked.transaction.abort();
  asked.onerror = () => resolve(false);
  asked.onsuccess = () => {
    const db = asked.result;
    const done = isSaved => { db.close(); resolve(isSaved); };
    if (!db.objectStoreNames.contains('kv')) return done(false);
    const change = db.transaction('kv', 'readwrite');
    change.objectStore('kv').put(value, key);
    change.oncomplete = () => done(true);
  };
}), [KEY, data]), 'the made-up lines are saved');

async function start(browser, origin, name, screen) {
  const app = await open(browser, origin, { timezoneId: 'America/Chicago', locale: 'en-US', ...screen }, false, '/#home', { now: NOW });
  const { page } = app;
  const asked = [];
  let answer;
  await page.context().route('**/api/price-check', async route => {
    const request = route.request();
    asked.push({ method: request.method(), body: request.postData(), headers: await request.allHeaders() });
    const [body, status = 200] = await answer();
    // Somebody who has left does not wait for it any more.
    await (body ? route.fulfill({ status, json: body }) : route.abort()).catch(() => {});
  });
  const part = page.locator('.finance-price');
  let last = 0;
  const press = async one => {
    await settled(page);
    // Right after another press it reads as the second one of a double tap (`pressed.ts`), and no person is that quick.
    await page.waitForTimeout(Math.max(0, last + 400 - Date.now()));
    if (name !== 'keyboard') await (screen.hasTouch ? one.tap() : one.click());
    else {
      // From wherever the keyboard is now, the Tab key has to come to it: backwards with Shift when it stands before that place,
      // as a person goes. Never the long way round the whole page, which has another length in every browser.
      const there = () => one.evaluate(it => it === document.activeElement);
      const back = await one.evaluate(it => Boolean(it.compareDocumentPosition(document.activeElement) & Node.DOCUMENT_POSITION_FOLLOWING));
      const went = [];
      for (let i = 0; i < 60 && !await there(); i += 1) {
        await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
        went.push(await page.evaluate(() => (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim() || document.activeElement.tagName).slice(0, 30)));
      }
      assert(await there(), `the Tab key comes to ${one}, and it went to: ${went.join(', ')}`);
      await page.keyboard.press('Enter');
    }
    last = Date.now();
  };
  return {
    ...app, name, screen, asked, part, press,
    /** What the server will say from now on. `null` for a request that gets lost. */
    answers: (...said) => { answer = () => said; },
    /** The next answer waits until the function that comes back is called. */
    holdBack(...said) {
      let letGo;
      const wait = new Promise(resolve => { letGo = resolve; });
      answer = async () => { await wait; return said; };
      return letGo;
    },
    now: () => page.evaluate(() => new Date().toISOString()),
    button: words => part.getByRole('button', { name: words, exact: true }),
    /** The words of this part, one piece after the other. */
    says: async (...expected) => {
      const now = () => part.evaluate(whole => [...whole.querySelectorAll('p, h3, a, button')].filter(one => one.checkVisibility()).map(one => one.textContent.trim()));
      await until(async () => JSON.stringify(await now()) === JSON.stringify(expected), async () => `it says ${JSON.stringify(await now())} and not ${JSON.stringify(expected)}`);
      const wrong = (await page.evaluate(readable, '.finance-price')).filter(one => screen.hasTouch || !one.endsWith('is too low for a finger'));
      assert.deepEqual(wrong, [], `"${expected[0]}" can be read and pressed`);
    },
    /** The lines of one of the charges that come back. */
    async linesOf(company) {
      await press(page.locator('.finance-cost').filter({ hasText: company }));
      await until(async () => (await page.locator('#finance-lines').textContent()).trim() === company, `the lines of ${company} are open`);
    }
  };
}

async function lookingForPrices(browser, origin, name, screen) {
  const app = await start(browser, origin, name, screen);
  const { page, done, press } = app;
  await page.locator('.home-count').waitFor();
  await save(page, FINANCE);
  await page.evaluate(() => { location.hash = 'finance'; });
  await page.locator('.finance-day .finance-line').first().waitFor();
  assert.equal(await app.part.count(), 0, 'above all lines there is nothing to look for');
  await press(page.getByRole('button', { name: 'Repeating charges in December' }));
  await page.locator('.finance-cost').first().waitFor();

  await found(app);
  await several(app);
  await notTheirs(app);
  await nothingAndRefused(app);
  await noWebsite(app);
  await problems(app);
  await leaving(app);
  await nobodyElse(app);
  await done();
}

const BEFORE = company => ['Look for a lower price', `Only the name “${company}” leaves this device.`];
const QUIET = ['Look again', 'Not their site'];

/** Where the keyboard is: at this part as a whole, so that the next Tab goes on with its first button. */
const keyboardWaits = ({ page, part }, when) => until(() => part.evaluate(one => one === document.activeElement), async () =>
  `the keyboard waits at the answer ${when}, and is not at ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))}`);

async function found(app) {
  const { page, part, asked, button, press, says, linesOf, holdBack, now, name, screen } = app;
  await linesOf('Tunehaven');
  await says(...BEFORE('Tunehaven'));
  await page.waitForLoadState('networkidle');
  assert.deepEqual(asked, [], 'nothing leaves before the press');

  const letGo = holdBack({ state: 'found', site: 'tunehaven.example', pages: 8, read: await now(), offers: [STUDENTS] });
  await press(button('Look for a lower price'));
  await says('Looking at Tunehaven’s own pages …');
  await keyboardWaits(app, 'while it looks');
  letGo();
  const offer = ['For students', `“${STUDENTS.said}”`, `Their terms: “${STUDENTS.terms}”`, 'Open tunehaven.example/us/student', ...QUIET];
  await says('tunehaven.example, read just now', ...offer);
  await keyboardWaits(app, 'when it has come');
  assert((await part.getByRole('status').innerText()).includes(STUDENTS.said), 'a screen reader says what was found');
  assert.equal(await part.locator('.ai, .ai-stars').count(), 0, 'no model has decided anything, so there are no stars');

  const { method, body, headers } = asked[0];
  assert.deepEqual([asked.length, method, body, headers['content-type']], [1, 'POST', '{"name":"Tunehaven"}', 'application/json']);
  assert.deepEqual(Object.keys(headers).filter(one => /^(cookie|authorization|apikey|x-)/.test(one)), [], 'no sign-in goes along');

  const link = part.getByRole('link');
  assert.deepEqual(await link.evaluate(one => [one.href, one.target, one.rel]), [STUDENTS.link, '_blank', 'noopener noreferrer']);
  if (name === 'keyboard') {
    for (const words of ['Open tunehaven.example/us/student', ...QUIET]) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), words, 'the Tab key goes on with the answer');
    }
    await page.keyboard.press('Tab');
    assert(!await part.evaluate(one => one.contains(document.activeElement)), 'and after its last button the Tab key leaves the answer');
  }
  // On a phone the two quiet buttons have a line of their own, and elsewhere they stand beside the other one.
  const [first, again, not] = await Promise.all([link, button('Look again'), button('Not their site')].map(one => one.boundingBox()));
  assert.equal(Math.round(again.y), Math.round(not.y), 'the two quiet buttons stand side by side');
  if (screen.hasTouch) assert(again.y >= first.y + first.height, 'and below the other one');
  else assert(Math.abs(again.y - first.y) < 2 && again.x > first.x + first.width, 'and right of the other one');

  await page.clock.fastForward('04:05');
  await says('tunehaven.example, read 4 minutes ago', ...offer);
  assert(!(await page.evaluate(readDevice)).includes(STUDENTS.said), 'nothing of an answer is saved on the device');
}

async function several({ page, part, asked, button, press, says, answers, now }) {
  const answer = { state: 'found', site: 'tunehaven.example', pages: 8, read: await now(), offers: [STUDENTS, SERVING] };
  answers({ ...answer, offers: [LONGEST, LONGEST] });
  await press(button('Look again'));
  await part.getByText(`“${LONGEST.said}”`).first().waitFor();
  assert.equal(asked.at(-1).body, '{"name":"Tunehaven"}', 'the same is asked once more');
  assert.deepEqual(await page.evaluate(() => [document.documentElement, document.querySelector('.ws-stage-body'), document.querySelector('.finance-price')]
    .filter(one => one.scrollWidth > one.clientWidth).map(one => one.className || one.tagName)), [], 'the longest words do not move the page sideways');
  answers(answer);
  await press(button('Look again'));
  await says('tunehaven.example, read just now', 'For students', `“${STUDENTS.said}”`, `Their terms: “${STUDENTS.terms}”`, 'Open tunehaven.example/us/student',
    'For teachers, military and veterans', `“${SERVING.said}”`, 'Open tunehaven.example/discounts', ...QUIET);
}

const NO_SITE = company => [`No website was found for “${company}”.`, 'Read it', 'Only that address leaves this device.'];

async function notTheirs(app) {
  const { asked, button, press, says, linesOf } = app;
  await press(button('Not their site'));
  await says(...NO_SITE('Tunehaven'));
  await keyboardWaits(app, 'after "Not their site"');
  const many = asked.length;
  await linesOf('Reelbox');
  await says(...BEFORE('Reelbox'));
  await linesOf('Tunehaven');
  await says(...NO_SITE('Tunehaven'));
  assert.equal(asked.length, many, 'nobody asks again for a site that is not theirs');
}

async function nothingAndRefused({ part, asked, button, press, says, linesOf, answers, now }) {
  answers({ state: 'nothing', site: 'lingopath.example', pages: 8, read: await now() });
  await linesOf('Lingopath');
  await press(button('Look for a lower price'));
  await says('lingopath.example, read just now', 'None of the 8 pages that were read names a lower price for students or another group of people.', ...QUIET);
  answers({ state: 'nothing', site: 'lingopath.example', pages: 1, read: new Date(Date.parse(await now()) - 2 * 3_600_000).toISOString() });
  await press(button('Look again'));
  await says('lingopath.example, read 2 hours ago', 'The one page that was read names no lower price for students or another group of people.', ...QUIET);
  // This site has changed since: now scripts draw its pages, and a program finds no words there.
  answers({ state: 'unreadable', site: 'lingopath.example' });
  await press(button('Look again'));
  await says('The pages of lingopath.example can only be read in a browser.', 'Open lingopath.example', 'Not their site');
  assert.equal(await part.getByRole('link').getAttribute('href'), 'https://lingopath.example/');

  answers({ state: 'refuses', site: 'reelbox.example' });
  await linesOf('Reelbox');
  await press(button('Look for a lower price'));
  await says('reelbox.example does not allow programs to read its pages.', 'Open reelbox.example', 'Not their site');
  assert.deepEqual(asked.slice(-4).map(({ body }) => body), ['{"name":"Lingopath"}', '{"name":"Lingopath"}', '{"name":"Lingopath"}', '{"name":"Reelbox"}']);
  assert.equal(await part.getByRole('link').getAttribute('href'), 'https://reelbox.example/');
}

async function noWebsite({ page, part, asked, button, press, says, linesOf, answers, now, name }) {
  answers({ state: 'no-site' });
  await linesOf('Ironwood Fitness');
  await press(button('Look for a lower price'));
  await says(...NO_SITE('Ironwood Fitness'));
  const field = part.getByRole('textbox', { name: 'The web address of Ironwood Fitness' });
  assert.equal(await field.getAttribute('placeholder'), 'Their web address');
  if (name === 'keyboard') {
    await page.keyboard.press('Tab');
    assert(await field.evaluate(one => one === document.activeElement), 'the Tab key goes on in the field');
  }
  const many = asked.length;
  await field.fill('ironwood');
  await press(button('Read it'));
  await says(`No website was found for “Ironwood Fitness”.`, 'Read it', 'That is not a web address.');
  assert(await field.evaluate(one => one === document.activeElement), 'the keyboard goes on in the field');
  assert.equal(asked.length, many, 'what is no address is not sent');
  await field.fill('https://www.IronwoodFitness.example:8443/join?who=pat');
  await says(...NO_SITE('Ironwood Fitness'));
  answers({ state: 'nothing', site: 'ironwoodfitness.example', pages: 3, read: await now() });
  await press(button('Read it'));
  await says('ironwoodfitness.example, read just now', 'None of the 3 pages that were read names a lower price for students or another group of people.', ...QUIET);
  assert.equal(asked.at(-1).body, '{"site":"ironwoodfitness.example"}', 'only the bare name of the site leaves');
  await press(button('Not their site'));
  await says(...NO_SITE('Ironwood Fitness'));
}

async function problems({ page, button, press, says, answers, now }) {
  // After a new start nothing is known any more.
  await page.reload();
  await page.locator('.finance-day .finance-line').first().waitFor();
  await press(page.getByRole('button', { name: 'Repeating charges in December' }));
  await press(page.locator('.finance-cost').filter({ hasText: 'Tunehaven' }));
  await says(...BEFORE('Tunehaven'));
  answers({ state: 'later' }, 429);
  await press(button('Look for a lower price'));
  await says('Too many checks right now. Try again later.', 'Look again');
  for (const [what, ...said] of [
    ['a request that gets lost', null], ['a server that fails', { error: 'Not now' }, 500],
    ['a link to another site', { state: 'found', site: 'tunehaven.example', pages: 8, read: await now(), offers: [{ ...STUDENTS, link: 'https://other.example/' }] }]
  ]) {
    answers(...said);
    await press(button('Look again'));
    await says('The check did not get through.', 'Look again').catch(error => { throw new Error(`${what}: ${error.message}`, { cause: error }); });
  }
}

/** Whoever leaves stops the request. An answer that was on its way shows nowhere. */
async function leaving({ page, button, press, says, linesOf, holdBack }) {
  const letGo = holdBack({ state: 'refuses', site: 'tunehaven.example' });
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (...all) => {
      window.lastSignal = all[1]?.signal;
      return send(...all);
    };
  });
  await press(button('Look again'));
  await says('Looking at Tunehaven’s own pages …');
  await linesOf('Lingopath');
  assert(await page.evaluate(() => window.lastSignal.aborted), 'the request is stopped');
  letGo();
  await says(...BEFORE('Lingopath'));
  await linesOf('Tunehaven');
  await says(...BEFORE('Tunehaven'));
}

/** Never for a person, never for the bank itself, and not when the list shows anything else. */
async function nobodyElse({ page, part, press, linesOf, asked }) {
  const many = asked.length;
  for (const who of ['Katherine Walker', 'Bank fee']) {
    await linesOf(who);
    assert.equal(await part.count(), 0, `there is nothing to look for above the lines of ${who}`);
  }
  await linesOf('Reelbox');
  await part.waitFor();
  await press(page.getByRole('button', { name: 'Show all lines', exact: true }));
  await part.waitFor({ state: 'detached' });
  assert.equal(asked.length, many);
}
