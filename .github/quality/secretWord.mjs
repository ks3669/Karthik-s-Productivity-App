import assert from 'node:assert/strict';
import { DESKTOP, NOTES, NOTES_BIN, PASSPHRASE, REMINDERS, note, open, until } from './account.mjs';
import { onTop, openToday, settled } from './leaves.mjs';

// One made-up word stands and is typed in every place of the app that takes words. Everything that leaves the
// browser is watched: the word may only go where the person expects it. A new feature that sends words
// somewhere else is found here without anybody thinking of it.

const WORD = 'blue-elephant-42';
/** Stands in a bank statement, and in what somebody writes about it on the Finance page. It may go nowhere, not even to the saved work. */
const BANK_WORD = 'green-walrus-17';
const STATEMENT = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,12/14/2026,"SQ *GREEN-WALRUS-17 BIKES AUSTIN TX",-48.75,DEBIT_CARD,1951.25,,
DEBIT,11/14/2026,"SQ *GREEN-WALRUS-17 BIKES AUSTIN TX",-32.10,DEBIT_CARD,2000.00,,
`;
const TIMER = 'karthik_playground_pomodoro_v1';
/** Here the database says that another device saved something. A signed-in page listens, and never says a word itself. */
const LINE = 'open line to mock.supabase.co/realtime/v1/websocket';
const reminder = (id, title) => ({ id, title, tag: 'General', completed: false, createdAt: 1, schedule: null,
  subReminders: [{ id: `${id}-step`, title: `Step ${WORD}`, completed: false }] });

/** Also written in another way: in an address, without the hyphens, or as Base64, which looks encrypted and is not. */
function carries(text, word) {
  const all = [text];
  try { all.push(decodeURIComponent(text.replaceAll('+', ' '))); } catch { /* Not an address. */ }
  if (all.some(one => new RegExp(word.split('-').join('\\W{0,3}'), 'i').test(one))) return true;
  // The same letters look different in Base64 at each of three places. The ends depend on what is around them.
  return [0, 1, 2].some(before => {
    const code = Buffer.from('x'.repeat(before) + word).toString('base64').replace(/=+$/, '');
    return text.includes(code.slice(before + 1, -2));
  });
}
const hasWord = text => carries(text, WORD);
/** The bank writes in capitals. */
const hasBankWord = text => carries(text, BANK_WORD) || carries(text, BANK_WORD.toUpperCase());

/** Opens the app with the word in every kind of saved work, and writes down where it goes. */
async function watch(browser, origin, signedIn, search) {
  const opened = await open(browser, origin, DESKTOP, signedIn, '/#home', { saved: {
    [NOTES]: [note('cloud', `Plan ${WORD}`)], [REMINDERS]: [reminder('call', `Call ${WORD}`)],
    [NOTES_BIN]: [{ ...note('old', `Old ${WORD}`), deletedAt: Date.now() }],
    [TIMER]: { durations: { focus: 25, short: 5, long: 15 }, currentMode: 'focus', remainingSeconds: 1500, isRunning: false,
      endTime: null, completedFocusSessions: 0, soundEnabled: true, autoStart: false, taskLabel: `Focus ${WORD}` }
  } });
  const { page } = opened;
  const context = page.context();
  await context.route('**/rpc/smart_search_state', route => route.fulfill({ json: search }));
  const went = new Set();
  let requests = 0;
  context.on('request', request => {
    requests += 1;
    const { host, pathname } = new URL(request.url());
    // Whoever runs a server can read all addresses in its log, so the word is never in one of them.
    if (hasWord(request.url())) went.add(`address of ${host}${pathname}`);
    const sent = JSON.stringify(request.headers()) + (request.postDataBuffer()?.toString('utf8') ?? '');
    if (hasWord(sent)) went.add(host === new URL(origin).host ? pathname : host + pathname);
    if (hasBankWord(request.url()) || hasBankWord(sent)) went.add(`statement to ${host}${pathname}`);
  });
  context.on('console', message => {
    if (hasWord(message.text())) went.add('console');
    if (hasBankWord(message.text())) went.add('statement in the console');
  });
  page.on('websocket', socket => {
    const { host, pathname } = new URL(socket.url());
    went.add(`open line to ${host}${pathname}`);
    if (hasWord(socket.url())) went.add(`address of ${host}${pathname}`);
    socket.on('framesent', ({ payload }) => {
      if (hasWord(payload.toString('utf8'))) went.add(`words over the line to ${host}`);
      if (hasBankWord(payload.toString('utf8'))) went.add(`statement over the line to ${host}`);
    });
  });
  await page.reload();
  await page.locator('.ws-shell').waitFor();
  return { ...opened, went, count: () => requests };
}

/** Types the word in every place, and opens every page. */
async function useEverything({ page, button }) {
  const go = async (view, there) => {
    await page.evaluate(name => { location.hash = name; }, view);
    await there.waitFor();
  };
  // It has another name when smart search is on.
  const field = (await openToday(page)).getByRole('searchbox').first();
  await field.fill(WORD);
  await page.getByText(`Plan ${WORD}`).first().waitFor();
  await page.waitForTimeout(900);
  await field.fill('');

  const line = page.getByLabel('New primary reminder');
  await go('reminder', line);
  await line.fill(`Buy ${WORD}`);
  await line.press('Enter');
  await page.getByLabel(`Toggle reminder: Buy ${WORD}`).waitFor();
  await line.fill(`Half ${WORD}`);

  // The calendar has a line of its own, and a reminder that opens there takes steps.
  await go('calendar', button('Add a reminder'));
  await button('Add a reminder').click();
  await line.fill(`Fetch ${WORD}`);
  await line.press('Enter');
  await page.locator('.cal-card .row-title').getByText(`Fetch ${WORD}`).click();
  await onTop(page).getByRole('button', { name: 'Add a step' }).click();
  await page.getByLabel('New step').fill(`Begin ${WORD}`);
  await page.getByLabel('New step').press('Enter');
  await onTop(page).getByText(`Begin ${WORD}`).waitFor();

  await go('notes', button('New note'));
  await page.getByRole('searchbox', { name: 'Search notes' }).fill(WORD);
  await page.waitForTimeout(500);
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('');
  await button('New note').click();
  await page.getByLabel('Note title').fill(`Title ${WORD}`);
  await page.locator('.ProseMirror[contenteditable=true]').click();
  await page.keyboard.type(`Words ${WORD} `);

  const task = page.getByLabel('Current focus task');
  await go('pomodoro', task);
  await task.fill(`Task ${WORD}`);

  // A statement is read, named, searched and written about on this device only.
  const file = page.getByLabel('Statement file');
  await page.evaluate(() => { location.hash = 'finance'; });
  await file.waitFor({ state: 'attached' });
  await file.setInputFiles({ name: `${BANK_WORD}.csv`, mimeType: 'text/csv', buffer: Buffer.from(STATEMENT) });
  await page.getByRole('dialog').getByRole('button', { name: 'Import 2 lines' }).click();
  // Our model names the shops next to the page, and what it says moves the lines below. A line with a category says that it is done.
  await page.waitForFunction(() => {
    const line = document.querySelector('.finance .finance-quiet[role=status]');
    return line && ['', 'All lines are read.'].includes(line.textContent.trim()) && document.querySelector('.finance-line .tag');
  });
  const openLine = async () => {
    await page.getByRole('searchbox', { name: 'Find a line' }).fill(BANK_WORD);
    await page.locator('.finance-day .finance-line').first().click();
    // The test program pushes a button that is still covered into view, and it slides back while the payment unfolds. A press
    // can miss it then. For a person the button stands still and is only uncovered.
    await settled(page);
  };
  await openLine();
  // The note is saved like any other. Its title says when it was, and no word of the bank with a number in it.
  await button('Write a note about it').click();
  await page.locator('.ProseMirror[contenteditable=true]').waitFor();
  await go('finance', page.locator('.finance-day .finance-line').first());
  await openLine();
  const note = page.getByLabel('Your note');
  await note.fill(`About ${BANK_WORD}`);
  await note.press('Enter');
  const company = page.getByLabel('Company', { exact: true });
  await company.fill(`Shop ${BANK_WORD}`);
  await company.press('Enter');
  await page.locator('.finance-line').filter({ hasText: `Shop ${BANK_WORD}` }).first().waitFor();
  await go('settings', page.getByRole('switch', { name: 'Snow' }));
  await go('home', page.locator('.home-count'));
}

/** After a no, the word goes to the saved work of this person and nowhere else. After a yes, our own model may read it. */
async function signedIn(browser, origin, search, places) {
  const app = await watch(browser, origin, true, search);
  await useEverything(app);
  await until(() => places.every(place => app.went.has(place)), `the word arrives: ${places}`);
  await app.page.waitForTimeout(1500);
  assert.deepEqual([...app.went].sort(), places, `with smart search ${search}`);
  await app.done();
}

/** A guest has no account, so not a single word leaves this browser. */
async function guest(browser, origin) {
  const app = await watch(browser, origin, false, 'off');
  await useEverything(app);
  await app.page.waitForTimeout(1500);
  assert(app.count() > 0, 'requests are seen');
  assert.deepEqual([...app.went], [], 'nothing of a guest is sent');
  await app.done();
}

/** With the vault on, not even the server with the saved work can read the word. */
async function vault(browser, origin) {
  const app = await watch(browser, origin, true, 'vault');
  const { page, press, server } = app;
  await page.evaluate(() => { location.hash = 'settings'; });
  await press('Turn on vault');
  for (const name of ['New vault passphrase', 'Confirm vault passphrase']) await page.getByLabel(name).fill(PASSPHRASE);
  await press('Continue to recovery key');
  await Promise.all([page.waitForEvent('download'), press('Download .txt')]);
  await page.getByText('I saved my recovery key somewhere safe.').click();
  await press('Encrypt my workspace now');
  await until(() => server.vaults === 1, 'the vault is on');
  assert(server.rows.has(NOTES) && !hasWord(JSON.stringify([...server.rows])), 'the saved work is encrypted');
  app.went.clear();
  const rows = () => JSON.stringify(server.rows.get(NOTES));
  const before = rows();
  await page.evaluate(() => { location.hash = 'home'; });
  await useEverything(app);
  await until(() => rows() !== before, 'the new note is saved');
  await page.waitForTimeout(1500);
  assert.deepEqual([...app.went].filter(place => place !== LINE), [], 'nothing readable is sent');
  assert(!hasWord(JSON.stringify([...server.rows])), 'nothing readable is saved');
  await app.done();
}

export async function checkSecretWord(browser, origin) {
  const own = 'mock.supabase.co/rest/v1/playground_kv';
  await Promise.all([signedIn(browser, origin, 'off', [own, LINE]), signedIn(browser, origin, 'on', ['/api/search-model', own, LINE]),
    guest(browser, origin), vault(browser, origin)]);
  console.log('A secret word goes only to the saved work, after a yes to our own model, and with a vault or as a guest nowhere');
}
