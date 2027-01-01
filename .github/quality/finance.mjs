import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { jsPDF } from 'jspdf';
import { NOTES, REMINDERS, note, open, readable, until } from './account.mjs';
import { chartFollows, coloursAre, dayInCalendar, everyChart, gapInWords, nothingMoved, onlyKeys, show, staysPut, sumsAre, TIMES, watchPlaces, withLessMotion } from './financeCard.mjs';
import { twoAccounts } from './financeAccounts.mjs';
import { ACCOUNT, BANK, CARD, OFFICE, cells, cents, searchFor } from './financeStatements.mjs';
import { onTop, settled } from './leaves.mjs';
import { serverRows } from './serverRows.mjs';
import { readDevice } from './storage.mjs';

// Somebody takes in a statement of three months, looks at the sums, says what a line is, makes a reminder of a charge
// that comes back, and saves everything as a file. As a guest and with an account, on a computer and on a phone. On the
// way every chart is looked at in every stretch of time (`financeCard.mjs`). All of
// it stays on the device: every request is read, and none may carry a piece of the statement or go to a new address. Two
// things may leave, each only with a press: the name of one company, when somebody looks for a lower price there, and the
// web address that somebody types for it.
// The next person who signs in here finds nothing of it. The people, the bank and the numbers are made up.

const DESKTOP = { name: 'desktop', viewport: { width: 1280, height: 900 } };
const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
/** Saturday January 2, 2027, a quarter past nine in Texas. The statement ends two days before. */
const NOW = Date.UTC(2027, 0, 2, 15, 15);
const BEN = '00000000-0000-4000-8000-0000000000b2';
const DATABASE = 'mock.supabase.co';
/** The names and models that read a statement are a megabyte and more, and a busy machine takes its time with them. */
const READING = 60_000;

/**
 * The lines of that statement. Money that goes to the own savings is not spent. The bank says so in a column of its own. What
 * goes to the own card is: the statement of that card is not here, so nobody knows what was bought with it.
 */
const statement = ACCOUNT.lines.map(line => ({ ...line, isOwn: line.type === 'ACCT_XFER', isReturn: / PURCHASE RETURN$/.test(line.description) }));
const { plain: plainPieceIn, packed: pieceIn } = searchFor(ACCOUNT);
/** The one request that may name a company: to our own server, letter for letter what this press may send. Without a press that is null. */
const isTheAsk = (method, path, body, may) => may !== null && method === 'POST' && path === '/api/price-check' && body === may;
const [NAME, SITE] = ['{"name":"Netflix"}', '{"site":"netflix.example"}'];
/** The same for the statements of somebody who also has a credit card. */
const ofBoth = searchFor(BANK, CARD, OFFICE);

export async function checkFinance(browser, origin) {
  for (const sample of ['Trader Joe s 452', encodeURIComponent('MAPLE COURT APTS'), Buffer.from('x: BRIGHTWATER LOGISTICS PAYROLL').toString('base64'), '{"amount":2148.36}'])
    assert(pieceIn(sample), `a piece of the statement is seen in ${sample}`);
  assert.equal(pieceIn('Netflix payment, Garden plan, Monthly, 1767366900000'), undefined, 'and not where there is none');
  assert(isTheAsk('POST', '/api/price-check', '{"name":"Netflix"}', NAME), 'the name that the page said may leave');
  assert(isTheAsk('POST', '/api/price-check', '{"site":"netflix.example"}', SITE), 'and the bare address that somebody typed');
  for (const [what, method, path, body, may = NAME] of [
    ['the amount beside it', 'POST', '/api/price-check', '{"name":"Netflix","amount":1549}'], ['the words of the bank', 'POST', '/api/price-check', '{"name":"NETFLIX.COM CA"}'],
    ['another name', 'POST', '/api/price-check', '{"name":"Hulu"}'], ['one sign more', 'POST', '/api/price-check', '{"name":"Netflix"} '], ['the name in an address', 'GET', '/api/price-check', ''],
    ['the name for another program', 'POST', '/api/search-model', '{"name":"Netflix"}'], ['the name without a press', 'POST', '/api/price-check', '{"name":"Netflix"}', null],
    ['an address when the name was pressed for', 'POST', '/api/price-check', '{"site":"netflix.example"}'], ['the name when an address was typed', 'POST', '/api/price-check', '{"name":"Netflix"}', SITE],
    ['the address with all that was typed', 'POST', '/api/price-check', '{"site":"https://www.Netflix.example/plans?who=ann"}', SITE], ['the address with www', 'POST', '/api/price-check', '{"site":"www.netflix.example"}', SITE],
    ['the name beside the address', 'POST', '/api/price-check', '{"site":"netflix.example","name":"Netflix"}', SITE], ['another address', 'POST', '/api/price-check', '{"site":"hulu.example"}', SITE],
    ['the address for another program', 'POST', '/api/search-model', '{"site":"netflix.example"}', SITE], ['the address without a press', 'POST', '/api/price-check', '{"site":"netflix.example"}', null]
  ]) assert(!isTheAsk(method, path, body, may), `${what} may not leave`);
  const named = (walk, name) => walk.catch(error => {
    throw new Error(`${name}: ${error.message}`, { cause: error });
  });
  // One that fails does not stop the others, so that one round on a machine that nobody can look into shows all of it.
  const all = await Promise.allSettled([
    ...[[DESKTOP, false], [PHONE, false], [DESKTOP, true], [PHONE, true]].map(([screen, signedIn]) =>
      named(oneStatement(browser, origin, screen, signedIn), `${screen.name}, ${signedIn ? 'signed in' : 'guest'}`)),
    ...[DESKTOP, PHONE].map(screen => named(accountAndCard(browser, origin, screen), `${screen.name}, an account and a card`))
  ]);
  const [failed, ...more] = all.flatMap(({ reason }) => (reason ? [reason] : []));
  for (const error of more) console.error('And this failed as well:', error);
  if (failed) throw failed;
  console.log('A statement is read, counted, changed, turned into a reminder and saved as a file, by guests and with an account, and nothing of it leaves the device');
}

/** A guest takes in a credit card, and then the bank account it is paid from. */
async function accountAndCard(browser, origin, screen) {
  const app = await start(browser, origin, screen, false, ofBoth.packed);
  await app.go('Finance', app.page.getByText('They are never uploaded.'));
  await twoAccounts(app, { canUse, isRead });
  assert.deepEqual([...new Set(app.went.wrong)], [], `${app.name}: nothing of these statements leaves the device`);
  await app.done();
}

/** Opens Home and writes down every request from its first moment on. None may carry what `search` finds: a piece of a statement. */
async function start(browser, origin, screen, signedIn, search = pieceIn) {
  const { name, ...how } = screen;
  // The names and models that read a statement come when the walk lets them, so there is time to see what stands where before that.
  const late = { file: /^\/finance\/.+\.(bin|txt)$/ };
  late.arrives = new Promise(resolve => { late.letCome = resolve; });
  const app = await open(browser, origin, { timezoneId: 'America/Chicago', locale: 'en-US', ...how }, signedIn, '/#home', { now: NOW, saved: { [REMINDERS]: [] }, late });
  const { page, server } = app;
  const context = page.context();
  // `mayAsk` is what the next press may send, for one request. `asked` is all that price checks have sent.
  const went = { files: [], wrong: [], mayAsk: null, asked: [] };
  const look = (where, text, isSaving = false) => {
    const piece = search(text);
    if (piece) went.wrong.push(`"${piece}" goes to ${where}`);
    // The name of a reminder that somebody has made is saved in their account like any other. A guest has none.
    if (/netflix/i.test(text) && !(signedIn && isSaving)) went.wrong.push(`the name of the company goes to ${where}`);
  };
  context.on('request', request => {
    const { protocol, host, origin: to, pathname } = new URL(request.url());
    if (protocol === 'blob:' || protocol === 'data:') return;
    if (to !== origin && host !== DATABASE) went.wrong.push(`a request goes to ${host}`);
    if (to === origin && !pathname.startsWith('/api/')) went.files.push(pathname);
    look(`the address ${host}${pathname}`, request.url());
    const body = request.postDataBuffer()?.toString('utf8') ?? '';
    const isAsk = to === origin && isTheAsk(request.method(), pathname, body, went.mayAsk);
    if (isAsk) went.mayAsk = null;
    if (pathname === '/api/price-check') {
      went.asked.push(body);
      if (!isAsk) went.wrong.push(`a price check that nobody has pressed for, or with more than it may have: ${request.method()} ${body}`);
      if (request.headers().authorization) went.wrong.push('a sign-in goes along with a price check');
    }
    // What was compared letter for letter is left out here. Everything around it is looked at like all others.
    look(host + pathname, JSON.stringify(request.headers()) + (isAsk ? '' : body),
      pathname.endsWith('/playground_kv') || pathname === '/api/search-model');
  });
  await context.route('**/api/price-check', async route => route.fulfill({ json: { state: 'found', site: 'netflix.example', pages: 3, read: new Date(await page.evaluate(() => Date.now())).toISOString(),
    offers: [{ groups: ['students'], said: 'Students pay $4.99 a month.', link: 'https://www.netflix.example/students' }] } }));
  context.on('console', message => look('the console', message.text()));
  page.on('websocket', socket => {
    if (new URL(socket.url()).host !== DATABASE) went.wrong.push(`an open line goes to ${socket.url()}`);
    socket.on('framesent', ({ payload }) => look('the open line', payload.toString('utf8')));
  });
  // The quiet line goes after less than three seconds, and a busy machine can look too late. So all it says is written down.
  await context.addInitScript(() => {
    const said = window.saidSoFar = [];
    let last = null;
    new MutationObserver(() => {
      const line = document.querySelector('.said-words');
      if (line && line !== last) said.push(line.textContent);
      last = line;
    }).observe(document, { subtree: true, childList: true });
    // The made-up clock runs on from page to page, but the browser counts its fades from the start of each page. A window
    // that closes would then wait to fade for as long as the page before was open. So both begin together here.
    const [clock, frame] = [performance.now.bind(performance), window.requestAnimationFrame.bind(window)];
    const ahead = clock() - (document.timeline.currentTime ?? 0);
    performance.now = () => clock() - ahead;
    window.requestAnimationFrame = draw => frame(at => draw(at - ahead));
  });
  // First this page gets all its files. The browser never says what became of those it was still fetching when a page is
  // loaded anew, and then the next one would never count as quiet.
  await page.waitForLoadState('networkidle');
  await page.reload();
  const press = async part => {
    await settled(page);
    await (how.hasTouch ? part.tap() : part.click());
  };
  const place = words => page.locator('.ws-nav, .ws-mobile-dock').getByRole('button', { name: words, exact: true });
  return {
    ...app, name, screen, went, press, late,
    go: async (words, there) => {
      await press(place(words));
      await there.waitFor();
    },
    /** Waits until the quiet line has said it. What it said before that does not count again. */
    toast: words => until(() => page.evaluate(({ source, flags }) => {
      const at = window.saidSoFar.findIndex(one => new RegExp(source, flags).test(one));
      return window.saidSoFar.splice(0, at + 1).length > 0;
    }, words instanceof RegExp ? { source: words.source, flags: words.flags } : { source: words.replace(/[.()?]/g, '\\$&'), flags: '' }), `${name}: the quiet line says "${words}"`),
    button: words => page.getByRole('button', { name: words }).filter({ visible: true }).first(),
    /** The words of a part, with single spaces. */
    words: async part => (await part.innerText()).replace(/\s+/g, ' ').trim(),
    /** Nobody finds a piece of the statement on this page, and with `everywhere` also not on this device. */
    async nothingLeft(what, everywhere) {
      const seen = await page.evaluate(() => [document.title, document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map(({ value }) => value)].join('\n'));
      assert.equal(plainPieceIn(`${seen}\n${everywhere ? await page.evaluate(readDevice) : ''}`), undefined, what);
    },
    async signOut() {
      await page.evaluate(() => { location.hash = 'settings'; });
      await press(page.getByRole('button', { name: 'Sign out here', exact: true }));
      await page.getByText('Guest session', { exact: true }).waitFor();
    },
    async signIn(address) {
      await page.evaluate(() => { location.hash = 'settings'; });
      await press(page.getByRole('button', { name: 'Sign in or sign up' }).filter({ visible: true }).first());
      await page.getByLabel('Email').fill(address);
      await page.getByLabel('Password', { exact: true }).fill('Made up for a test 1!');
      await page.keyboard.press('Enter');
      await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Sign out here', exact: true }).waitFor();
    },
    /** From now on the server knows Ben, who has work of his own. */
    bensTurn() {
      server.rows = serverRows({ [NOTES]: [note('tank', 'Fish tank')], [REMINDERS]: [] });
      const answer = [{ ok: true, access_token: 'b', expires_at: Math.max(Date.now(), NOW) / 1000 + 3600,
        user: { id: BEN, email: 'ben@example.invalid', user_metadata: { username: 'ben' } } }];
      server.auth = { signin: answer, refresh: answer };
    }
  };
}

/** Whoever opens Home waits for nothing of Finance: not for its page, and not for the names and models that read a statement. */
async function homeWaitsForNothing({ page, went, name }) {
  await page.locator('.home-count').waitFor();
  await page.waitForLoadState('networkidle');
  const files = [...new Set(went.files)];
  assert(files.some(file => /^\/assets\/.+\.js$/.test(file)), `${name}: the files of Home are seen`);
  assert.deepEqual(files.filter(file => /finance|guess|\.(bin|onnx|wasm|txt)$/i.test(file)), [], `${name}: Home asks for no file of Finance and for no model`);
  // A file can have any name. So its words are looked at too.
  for (const file of files.filter(one => /\.(js|css)$/.test(one)))
    assert.doesNotMatch(await readFile(`dist${file}`, 'utf8'), /Import statement|finance-line|Where it went/, `${name}: ${file} has nothing of the Finance page in it`);
}

/**
 * What is cut off, broken or too small. The height for a finger counts only where there is one, like in all other windows.
 * The search box is the one of Notes: all 40 points of it react, and not only the words in it.
 */
const canUse = async ({ page, screen }, inside) => {
  // The line that says what was done lies over the end of the page for a while.
  await page.locator('.said-words').waitFor({ state: 'detached' });
  return (await page.evaluate(readable, inside)).filter(problem =>
    !/^"(Find a line|Clear search)" is too low/.test(problem) && (screen.hasTouch || !problem.endsWith('is too low for a finger')));
};

/** Chooses the file like a person does, and says yes. */
async function takeIn(app) {
  const { page, press, words, name, toast, late } = app;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page.getByRole('button', { name: 'Import statement' }))]);
  await chooser.setFiles(ACCOUNT.file);
  const window = page.getByRole('dialog', { name: 'Import statement' });
  await window.waitFor();
  assert.match(await words(window), new RegExp(`${statement.length} lines from Oct 1 to Dec 31, 2026`), `${name}: the window says what is in the file`);
  await settled(page);
  assert.deepEqual(await canUse(app, '[role=dialog]'), [], `${name}: the window can be read and pressed`);
  await press(window.getByRole('button', { name: `Import ${statement.length} lines` }));
  await window.waitFor({ state: 'detached' }).catch(async error => {
    // Either the save has failed, and the window says so, or there was never an answer.
    error.message += ` The window still says: ${await words(window)}`;
    throw error;
  });
  await toast(`Imported ${statement.length} lines`);
  await page.locator('.finance-line').first().waitFor();
  await until(() => late.asked, `${name}: the page asks for what reads the lines`);
  assert.equal(await page.locator('.finance-line .ai').count(), 0, `${name}: no model has said anything yet`);
  await settled(page);
  await watchPlaces(page);
  late.letCome();
  await isRead({ page });
  await settled(page);
  await nothingMoved(app);
}
/** The companies are read next to the page. That begins a moment after the import, so only a line with a category says that it is done. */
const isRead = ({ page }) => page.waitForFunction(() => {
  const line = document.querySelector('.finance .finance-quiet[role=status]');
  return line && ['', 'All lines are read.'].includes(line.textContent.trim()) && document.querySelector('.finance-line .tag');
}, null, { timeout: READING });

/** One line in words, to compare what came in with what goes out. */
const key = ({ date, description, amount }) => `${date} ${description.replace(/\s+/g, ' ').trim()} ${amount}`;

/** Saves all lines as a file and gives back what is in it. */
async function exported({ page, press, toast, name }, many = statement.length) {
  await press(page.getByRole('button', { name: 'More', exact: true }));
  const [download] = await Promise.all([page.waitForEvent('download'), press(page.getByRole('button', { name: `Export all ${many} lines (CSV)` }))]);
  const file = download.suggestedFilename();
  assert.equal(file, 'finance-2027-01-02.csv', `${name}: the file has the day in its name`);
  await toast(`Downloaded ${file}`);
  const [header, ...lines] = cells((await readFile(await download.path(), 'utf8')).replace(/^\uFEFF/, ''));
  assert.deepEqual(header, ['Date', 'Description', 'Company', 'Category', 'Amount', 'Account', 'Note']);
  return lines.map(([date, description, company, category, amount, account, note]) => ({ date, description, company, category, amount: cents(amount), account, note }));
}

/** Somebody says what the coffee place is. It counts for all of its lines. */
async function coffeeIsFun({ page, press, toast, name }) {
  await page.getByRole('searchbox', { name: 'Find a line' }).fill('corner cup');
  const coffee = page.locator('.finance-day .finance-line');
  await until(async () => (await coffee.count()) === statement.filter(({ date, description }) => /CORNER CUP/.test(description) && date.startsWith('2026-12')).length, `${name}: only the lines of the coffee place are left`);
  await press(coffee.first());
  await page.getByRole('combobox', { name: 'Category' }).last().selectOption('Entertainment');
  await toast(/Entertainment, also for \d+ other lines/);
  await until(async () => (await coffee.locator('.tag').allInnerTexts()).every(tag => tag.trim() === 'Entertainment'), `${name}: every line of it says so`);
  assert.equal(await page.locator('.finance-day .finance-line .ai').count(), 0, `${name}: what a person said has no stars`);
}

async function oneStatement(browser, origin, screen, signedIn) {
  const app = await start(browser, origin, screen, signedIn);
  const { page, went, press, go, button, name, toast, server } = app;
  await homeWaitsForNothing(app);

  // Another tab of the same person, open since before the import.
  const other = screen === DESKTOP && await page.context().newPage();
  if (other) {
    await other.goto(`${origin}/#notes`);
    await other.getByRole('button', { name: 'New note' }).filter({ visible: true }).first().waitFor();
  }

  // Each of the four has another chart on the page while the model answers. The page remembers it under this name.
  await page.evaluate(chart => localStorage.setItem('workspace.finance.chart', chart), { desktop: signedIn ? 'days' : 'where', phone: signedIn ? 'in-out' : 'flow' }[name]);
  await go('Finance', page.getByText('They are never uploaded.'));
  await takeIn(app);
  assert.equal(await page.getByRole('combobox', { name: 'Month' }).inputValue(), '2026-12', `${name}: the newest month is open`);

  // The sums on the page are counted again from the file of the bank.
  const december = statement.filter(({ date, isOwn }) => date.startsWith('2026-12') && !isOwn).map(({ amount }) => amount);
  const total = isMine => Math.abs(december.filter(isMine).reduce((sum, amount) => sum + amount, 0));
  await sumsAre(app, { in: total(amount => amount > 0), out: total(amount => amount < 0) }, 'December');

  if (!signedIn) {
    await everyChart(app, statement, canUse);
    await coloursAre(app);
    if (screen === DESKTOP) await onlyKeys(app);
    else {
      await withLessMotion(app);
      await staysPut(app, statement);
    }
    await dayInCalendar(app);
    await isRead(app);
    await show(app, TIMES[0]);
  }

  // Every line is in the file that comes out, unchanged.
  const lines = await exported(app);
  assert.deepEqual(lines.map(key).sort(), statement.map(key).sort(), `${name}: the file has every line of the statement`);
  assert(lines.filter(({ company }) => company === 'Netflix').length === 3, `${name}: Netflix is known by its name`);

  await chartFollows(app, screen === DESKTOP ? 'Where it went' : 'Money flow', () => coffeeIsFun(app), () => exported(app));
  await settled(page);
  assert.deepEqual(await canUse(app, '.finance'), [], `${name}: the page can be read and pressed`);

  await aReminder(app);
  if (screen === DESKTOP) await twoTabs(app, other);

  // A new start finds everything as it was.
  const before = await exported(app);
  assert.equal(before.filter(({ description, category }) => /CORNER CUP/.test(description) && category === 'Entertainment').length,
    statement.filter(({ description }) => /CORNER CUP/.test(description)).length, `${name}: the file says it too`);
  await page.reload();
  await isRead(app);
  assert.deepEqual(await exported(app), before, `${name}: after a new start nothing is missing`);
  assert.equal(await button('Add reminder: Netflix').count(), 0, `${name}: what has its reminder is not offered again`);
  await press(page.getByRole('button', { name: /^Repeating charges in/ }));
  await press(page.getByRole('button', { name: 'Reminder set: Netflix' }));
  await onTop(page).getByText('Netflix payment').first().waitFor();
  await press(onTop(page).locator('.leaf-back'));
  await page.locator('.leaf-place').first().waitFor({ state: 'detached' });

  await aLowerPrice(app);
  await anotherPerson(app, signedIn, before);
  if (!signedIn && screen === PHONE) await guestIsBen(app, before);
  if (!signedIn) {
    await deletedAgain(app);
    await aPaper(app);
  }
  assert.deepEqual([...new Set(went.wrong)], [], `${name}: nothing of the statement leaves the device`);
  assert.deepEqual(went.asked, [NAME, SITE], `${name}: the name of the company left once, and the typed address once, each with its press`);
  assert(went.files.length > 0, 'requests are seen');
  if (signedIn) assert.match(JSON.stringify([...server.rows]), /Netflix payment/, `${name}: the reminder is saved in the account`);
  assert.equal(pieceIn(JSON.stringify([...server.rows])), undefined, `${name}: nothing else is saved there`);
  await app.done();
}

/**
 * Another tab knows nothing of the import when it opens Finance for the first time. It has to show what is saved by now,
 * and what both of them change at the same moment has to be there in the end.
 */
async function twoTabs({ page, name }, other) {
  const [lines, box] = [tab => tab.locator('.finance-day .finance-line'), tab => tab.getByRole('searchbox', { name: 'Find a line' })];
  await other.evaluate(() => { location.hash = 'finance'; });
  await until(async () => await other.locator('.finance-day .tag').count() > 0, `${name}: a tab that was open before the import finds its lines`);
  const open = async (tab, words) => {
    await box(tab).fill(words);
    await lines(tab).first().click();
  };
  await open(page, 'netflix');
  await open(other, 'chipotle');
  const fields = [page.getByLabel('Your note'), other.getByLabel('Your note')];
  await Promise.all([fields[0].fill('For the family'), fields[1].fill('With the team')]);
  await Promise.all(fields.map(field => field.press('Enter')));
  // The list does not show a note, but the search finds its line.
  for (const tab of [page, other]) for (const words of ['For the family', 'With the team']) {
    await box(tab).fill(words);
    await until(async () => await lines(tab).count() === 1, `${name}: both tabs have the note "${words}"`);
  }
  await box(page).fill('');
  await other.close();
}

/** The charge of Netflix comes on the 12th of each month. One press makes a reminder, and that is found under Reminders. */
async function aReminder({ page, press, go, name, toast, words }) {
  // Right after an import it waits behind one press, so that nothing below it moves.
  const found = page.getByRole('button', { name: 'Show what was found' });
  if (await found.count()) await press(found);
  const offers = page.getByRole('group', { name: 'Reminders for charges that come back' });
  const all = offers.getByRole('button', { name: /^Show all/ });
  if (await all.count()) await press(all);
  const offer = offers.locator('.finance-offer').filter({ hasText: 'Netflix' });
  assert.match(await words(offer), /Netflix about \$15\.49, monthly, next on Jan 12/, `${name}: the offer says what it is about`);
  assert.equal(await offers.locator('.ai').count(), 0, `${name}: it was counted and not guessed, so it has no stars`);
  await press(offer.getByRole('button', { name: 'Add reminder: Netflix' }));
  await toast('Reminder added');
  // The same button leads there now. A second press right after the first one counts as a double tap and does nothing,
  // so this one comes after the time it takes to read the new word.
  await page.waitForTimeout(600);
  await press(offer.getByRole('button', { name: 'Reminder set: Netflix' }));
  await onTop(page).getByText('Netflix payment').first().waitFor();
  await press(onTop(page).locator('.leaf-back'));
  await page.locator('.leaf-place').first().waitFor({ state: 'detached' });

  await go('Reminders', page.getByLabel('Toggle reminder: Netflix payment'));
  const row = page.locator('.row').filter({ has: page.getByLabel('Toggle reminder: Netflix payment') }).first();
  assert.match(await words(row), /Jan 12/, `${name}: it comes on the day of the next charge`);
  await go('Finance', page.locator('.finance-day .finance-line').first());
}

/**
 * Above the lines of one company somebody can look for a lower price. The page says before the press what leaves the device:
 * the name, and nothing else. Then it was the wrong site, and the right address is typed: only the bare name of that site
 * leaves. Every state of it is in `financePrices.mjs`.
 */
async function aLowerPrice({ page, press, button, went, name, words }) {
  await press(page.locator('.finance-cost').filter({ hasText: 'Netflix' }));
  const part = page.getByRole('group', { name: 'A lower price at Netflix' });
  const said = (await words(part.locator('.finance-quiet'))).match(/^Only the name “(.+)” leaves this device\.$/)?.[1];
  assert.equal(said, 'Netflix', `${name}: the page says which name leaves the device`);
  assert.equal(pieceIn(said), undefined, `${name}: and that is not what the bank wrote`);
  await page.waitForLoadState('networkidle');
  assert.deepEqual(went.asked, [], `${name}: before the press nothing has left`);
  went.mayAsk = NAME;
  await press(part.getByRole('button', { name: 'Look for a lower price' }));
  const offer = part.getByText('“Students pay $4.99 a month.”');
  await offer.waitFor();
  assert.deepEqual(went.asked, [NAME], `${name}: the press sends the name that stood there, and nothing else`);

  await press(part.getByRole('button', { name: 'Not their site' }));
  await part.getByText('Only that address leaves this device.').waitFor();
  const field = part.getByRole('textbox', { name: 'The web address of Netflix' });
  assert.equal(await field.inputValue(), '', `${name}: the field is empty, and nothing of the bank stands in it`);
  await field.fill('https://www.Netflix.example/plans?who=ann');
  await page.waitForLoadState('networkidle');
  assert.deepEqual(went.asked, [NAME], `${name}: typing sends nothing`);
  went.mayAsk = SITE;
  await press(part.getByRole('button', { name: 'Read it' }));
  await offer.waitFor();
  assert.deepEqual(went.asked, [NAME, SITE], `${name}: the press sends the bare address that was typed, and nothing else`);
  await press(button('Show all lines'));
}

/** Another person signs in on this device. On the page and, when the first one had an account, on the whole device nothing is left to read. */
async function anotherPerson(app, signedIn, before) {
  const { page, server, go, name, signOut, signIn, bensTurn, nothingLeft } = app;
  const isEmpty = page.getByText('They are never uploaded.');
  const anns = server.rows;
  if (signedIn) {
    // For an account everything is stored encrypted, also while that person is here.
    assert.equal(plainPieceIn(await page.evaluate(readDevice)), undefined, `${name}: the device keeps it encrypted`);
    await signOut();
    await go('Finance', isEmpty);
    await nothingLeft(`${name}: a guest finds nothing after signing out`, true);
  }
  bensTurn();
  await signIn('ben@example.invalid');
  await go('Finance', isEmpty);
  await nothingLeft(`${name}: the next person finds nothing`, signedIn);
  const his = JSON.stringify([...server.rows]);
  assert(!pieceIn(his) && !/netflix/i.test(his), `${name}: and nothing is in their account`);
  await signOut();
  if (signedIn) {
    [server.auth, server.rows] = [{}, anns];
    await signIn('ann@example.invalid');
  }
  await go('Finance', page.locator('.finance-day .finance-line').first());
  assert.deepEqual(await exported(app), before, `${name}: whoever it belongs to finds it again`);
}

/**
 * The guest was Ben, before he signed in. The page offers him what lies here, and nothing moves before he says so. Then
 * it is his, encrypted like all statements of an account, and a guest has none any more.
 */
async function guestIsBen(app, before) {
  const { page, go, press, button, name, signIn, signOut, nothingLeft } = app;
  await signIn('ben@example.invalid');
  await go('Finance', button('Move them'));
  await nothingLeft(`${name}: the offer shows nothing of the statement`);
  await press(button('Move them'));
  await isRead(app);
  assert.deepEqual(await exported(app), before, `${name}: everything has moved to the account`);
  // The reminder stayed with the guest, so it is offered to him anew.
  await button('Add reminder: Netflix').waitFor();
  await signOut();
  await go('Finance', page.getByText('They are never uploaded.'));
  await nothingLeft(`${name}: the guest has none any more, and the device keeps it encrypted`, true);
  await signIn('ben@example.invalid');
  await go('Finance', page.locator('.finance-day .finance-line').first());
}

/** It is deleted. On a phone by Ben on the page itself, on a computer by the guest with everything else in Settings. Then it is nowhere on this device. */
async function deletedAgain({ page, press, name, toast, go, nothingLeft }) {
  if (name === 'phone') {
    await press(page.getByRole('button', { name: 'More', exact: true }));
    await press(page.getByRole('button', { name: 'Delete all finance data', exact: true }));
    await press(page.getByRole('button', { name: 'Delete everything', exact: true }));
    await toast('All finance data is deleted');
  } else {
    await page.evaluate(() => { location.hash = 'settings'; });
    await press(page.getByRole('button', { name: 'Clear data', exact: true }));
    await press(page.getByRole('button', { name: 'Delete all of it', exact: true }));
    await toast('Your reminders, notes and statements here are deleted');
    await go('Finance', page.getByText('They are never uploaded.'));
  }
  await page.getByText('They are never uploaded.').waitFor();
  // The list of company names is public and stays, like any other file of the app. The lines of the statement do not.
  await nothingLeft(`${name}: nothing is left after deleting`, true);
}

/** An empty paper, and what writes on it: a row of words, and a name with its amount. */
function sheet() {
  const pdf = new jsPDF({ unit: 'pt', format: 'letter' });
  pdf.setFontSize(8);
  const dollars = amount => `${amount < 0 ? '-' : ''}${(Math.abs(amount) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',')}`;
  let y = 60;
  const write = (...row) => {
    if (y > 720) {
      pdf.addPage();
      y = 60;
    }
    for (const [x, words, align] of row) pdf.text(words, x, y, { align });
    y += 14;
  };
  return {
    write,
    sum: (words, amount) => write([50, words], [300, `$${dollars(amount)}`, 'right']),
    list(lines) {
      write([50, 'Date'], [100, 'Description'], [560, 'Amount', 'right']);
      for (const { date, description, amount } of lines)
        write([50, `${date.slice(5, 7)}/${date.slice(8)}`], [100, description.replace(/\s+/g, ' ')], [560, dollars(amount), 'right']);
    },
    printed: () => Buffer.from(pdf.output('arraybuffer'))
  };
}

/**
 * These lines of December as the bank prints them, newest first, with the balance at the start and the end. `lost` is a
 * line that is missing in print. With `isTwo` there are two accounts with one balance for both, and with `isSilent` no
 * word says if this is an account or a card. Then money in and money out fit to the balances the wrong way round as well.
 */
function paper(lines, { lost, isTwo, isSilent } = {}) {
  const { write, sum, list, printed } = sheet();
  const total = some => some.reduce((all, { amount }) => all + amount, 0);
  const begin = 120_455;
  const seen = lines.filter(line => line !== lost);
  write([50, 'Northfield Bank']);
  write([50, `Statement period December 1, 2026 through December ${Number(lines[0].date.slice(8))}, 2026`]);
  if (isTwo) write([50, 'Account number 0000 1111 4417'], [330, 'Account number 0000 2222 8841']);
  sum(isTwo ? 'Total beginning balance' : isSilent ? 'Previous balance' : 'Beginning balance', begin);
  if (!isSilent) {
    sum('Deposits and additions', total(lines.filter(({ amount }) => amount > 0)));
    sum('Withdrawals', -total(lines.filter(({ amount }) => amount < 0)));
  }
  sum(isTwo ? 'Total ending balance' : isSilent ? 'New balance' : 'Ending balance', begin + total(lines));
  if (isTwo) {
    write([50, 'Checking activity']);
    list(seen.slice(0, -3));
    write([50, 'Savings activity']);
    list(seen.slice(-3));
  } else list(seen);
  return printed();
}

/** What a card paid for, and the payment for it. A card prints money out as a plain amount, and money in with a minus. */
const ON_CARD = [['2026-10-05', 'Greenleaf Market', 4_510], ['2026-10-08', 'Corner Cup Coffee', 500], ['2026-10-12', 'Harbor Outfitters', 6_000], ['2026-10-30', 'Payment thank you', -10_000]]
  .map(([date, description, amount]) => ({ date, description, amount }));
/** The paper of that card. It also has the sentences about accounts that every bank prints. */
function cardPaper() {
  const { write, sum, list, printed } = sheet();
  write([50, 'Northfield Bank'], [330, 'Statement period October 3, 2026 - November 2, 2026']);
  write([50, 'Payment due date'], [300, '11/27/2026', 'right']);
  sum('Minimum payment due', 3_500);
  sum('Credit limit', 500_000);
  write([50, 'Pay online from your checking or savings account.']);
  write([50, 'Member FDIC']);
  sum('Previous balance', 50_000);
  sum('New balance', ON_CARD.reduce((all, { amount }) => all + amount, 50_000));
  list(ON_CARD);
  return printed();
}

/** A paper that was only photographed: lines, and no letter that can be read. */
function photo() {
  const pdf = new jsPDF({ unit: 'pt', format: 'letter' });
  for (let y = 80; y < 700; y += 14) pdf.line(50, y, 560, y);
  return Buffer.from(pdf.output('arraybuffer'));
}

/** The files that read a PDF. The letters that a build puts after a name are random, and "pdf" can be among them. */
const readsPdf = file => /pdf/i.test(file.replace(/-[\w-]{8}(?=\.\w+$)/, ''));

/** PDFs that are not taken in, or only with a clear word of doubt, and one that is easily read the wrong way round. */
async function badPapers(app, lines, choose, window) {
  const { page, press, words, name } = app;
  for (const [what, buffer, why] of [
    ['a PDF without words', photo(), 'This PDF is a picture of paper, without words that can be read. Download the statement as CSV or QFX'],
    ['a PDF with two accounts', paper(lines, { isTwo: true }), 'This file holds 2 accounts. Download each account as a file of its own']
  ]) {
    await choose(buffer);
    await page.locator('.finance-problem').filter({ hasText: why }).or(window).first().waitFor({ timeout: READING });
    assert.equal(await window.count() && await words(window), 0, `${name}: ${what} is refused, and the page says why`);
  }

  const off = (Math.abs(lines[2].amount) / 100).toFixed(2);
  for (const [what, buffer, doubt] of [
    ['a PDF with a missing line', paper(lines, { lost: lines[2] }), `A line is missing or wrong: the balance at the end comes out $${off} different`],
    ['a PDF that does not say if it is an account or a card', paper(lines, { isSilent: true }), 'money in and money out may be the wrong way round']
  ]) {
    await choose(buffer);
    await window.waitFor({ timeout: READING });
    await settled(page);
    const said = await words(window);
    assert(said.includes(doubt) && !/Checked:/.test(said), `${name}: ${what} is not called checked: ${said.slice(0, 300)}`);
    assert.deepEqual(await canUse(app, '[role=dialog]'), [], `${name}: the doubt about ${what} can be read`);
    await press(window.getByRole('button', { name: 'Cancel', exact: true }));
    await window.waitFor({ state: 'detached' });
  }

  // With all signs turned the balances of a card fit as well. So here each amount is looked at, and not only the word "Checked".
  await choose(cardPaper());
  await window.waitFor({ timeout: READING });
  await press(window.getByText(`All ${ON_CARD.length} lines`, { exact: true }));
  await window.locator('.finance-read li').first().waitFor();
  // Part by part: where the words of two parts meet, not every browser puts a space between them.
  const read = await window.locator('.finance-read li').evaluateAll(all => all.map(one => [...one.children].slice(1).map(part => part.textContent.trim()).join(' ')));
  assert.deepEqual(read.sort(),
    ON_CARD.map(({ description, amount }) => `${amount < 0 ? '+' : ''}$${(Math.abs(amount) / 100).toFixed(2)} ${description}`).sort(), `${name}: what a card paid for is money out, and its payment is money in`);
  await press(window.getByRole('button', { name: 'Cancel', exact: true }));
  await window.waitFor({ state: 'detached' });

  await page.getByText('They are never uploaded.').waitFor();
  assert.equal(await page.locator('.finance-line').count(), 0, `${name}: nothing of them was taken in`);
}

/** The bank has only a PDF. It is read on this device as well, and every line arrives as it is printed. */
async function aPaper(app) {
  const { page, press, words, name, toast, went } = app;
  assert.deepEqual(went.files.filter(readsPdf), [], `${name}: what reads a PDF comes only with the first PDF`);
  // On a computer the whole month, on two pages. On a phone its first twelve days, in which a little more went out than came in.
  const lines = statement.filter(({ date }) => date.startsWith('2026-12') && (name === 'desktop' || date <= '2026-12-12'));
  const window = page.getByRole('dialog', { name: 'Import statement' });
  const choose = async buffer => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page.getByRole('button', { name: 'Import statement' }))]);
    await chooser.setFiles({ name: 'checking-three-months.pdf', mimeType: 'application/pdf', buffer });
  };

  await badPapers(app, lines, choose, window);
  await choose(paper(lines));
  await window.waitFor({ timeout: READING });
  await settled(page);
  assert.match(await words(window), /Checked: the balance at the start and these lines give the balance at the end/, `${name}: the lines fit to the balances`);
  assert.deepEqual(await canUse(app, '[role=dialog]'), [], `${name}: the window of a PDF can be read and pressed`);
  await press(window.getByRole('button', { name: `Import ${lines.length} lines` }));
  await window.waitFor({ state: 'detached' });
  await toast(`Imported ${lines.length} lines`);
  await isRead(app);
  // Rows of dots only lead the eye over the paper, so they are left out. Everything else is as it was printed.
  const printed = lines.map(line => key({ ...line, description: line.description.replace(/\.{3,}/g, ' ') }));
  assert.deepEqual((await exported(app, lines.length)).map(key).sort(), printed.sort(), `${name}: every line of the PDF is there, and no other`);
  assert(went.files.some(readsPdf), `${name}: the files that read a PDF are seen`);
  if (name === 'phone') await gapInWords(app);
}
