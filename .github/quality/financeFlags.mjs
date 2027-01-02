import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { open, until } from './account.mjs';
import { cells, cents, searchFor } from './financeStatements.mjs';
import { settled } from './leaves.mjs';

// A statement of three months in which a price went up, a cheap start is over, a charge is new and the bank took a fee every
// month. Right after the import and after the page was loaded again, each of them is under 'To look at' in full words, also on
// a phone. 'This is fine' takes it away for good. The people, the bank and the numbers are made up.

const SCREENS = [
  { name: 'phone', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  { name: 'computer', viewport: { width: 1280, height: 900 } }
];
/** Saturday January 2, 2027, a quarter past nine in Texas. The statement ends two days before. */
const NOW = Date.UTC(2027, 0, 2, 15, 15);
/** The names and models that read a statement are a megabyte and more, and a busy machine takes its time with them. */
const READING = 60_000;

const NAME = 'checking-new-flags.csv';
const text = readFileSync(`src/domain/finance/read/samples/${NAME}`, 'utf8');
const FILE = { name: NAME, mimeType: 'text/csv', buffer: Buffer.from(text) };
const lines = cells(text).slice(1).map(([, date, description, amount]) => ({ date, description, amount: cents(amount) }));
const { packed: pieceIn } = searchFor({ file: FILE, lines });

/** What was found before there were new flags. Nobody says that these two are fine, so they stay. */
const OLD = [
  ['Chipotle, twice $41.59', 'The same company took the same amount twice on one day'],
  ['Corner Cup Coffee, $186.40', /^Usually about \$\d\.\d\d, Dec 9$/],
  ['Pine Street Bikes, twice $48.75', 'The same company took the same amount twice on one day']
];
const NEW = [
  ['Netflix, now $17.99', 'It was $15.49 until November. That is $30.00 more a year'],
  ['Cloud Nine Storage, now $9.99', 'It began at $0.99 on Nov 14. The full price came on Dec 14'],
  ['Ironwood Fitness, new', '$34.99 every month since Nov 5. It has come twice so far'],
  ['Bank fees, $36.00 in three months', 'A monthly service fee of $12.00, three times']
];

/** Runs in the page: the words of each row, and every word that leaves its row, is hidden by it or lies under the button. */
function rowsOf(list) {
  return [...list.children].map(row => {
    const [words, button] = [row.querySelector('.row-words'), row.querySelector('.btn')];
    const [room, press] = [words.getBoundingClientRect(), button.getBoundingClientRect()];
    const cut = [];
    const texts = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + word.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      const isUnder = right > press.left + 1 && left < press.right - 1 && bottom > press.top + 1 && top < press.bottom - 1;
      if (left < 0 || right > Math.min(innerWidth, room.right) + 1 || bottom > room.bottom + 4 || isUnder) cut.push(word);
    }
    return { title: words.querySelector('.row-title').textContent, why: words.querySelector('.row-info').textContent, cut, stars: row.querySelectorAll('.ai, .ai-stars').length };
  });
}

async function flags(browser, origin, { name, ...how }) {
  const app = await open(browser, origin, { timezoneId: 'America/Chicago', locale: 'en-US', ...how }, false, '/#finance', { now: NOW });
  const { page, toast } = app;
  const wrong = [];
  page.context().on('request', request => {
    if (/^(?:blob|data):/.test(request.url())) return;
    const piece = pieceIn(`${request.url()} ${request.postDataBuffer()?.toString('utf8') ?? ''}`);
    if (piece) wrong.push(`"${piece}" goes to ${new URL(request.url()).host}`);
  });
  const press = async part => {
    await settled(page);
    await (how.hasTouch ? part.tap() : part.click());
  };
  const list = page.getByRole('list', { name: 'Payments to look at' });
  const button = words => page.getByRole('button', { name: words });
  /** All rows, in full words and without stars. */
  const shows = async (wanted, when) => {
    await settled(page);
    const rows = await list.evaluate(rowsOf);
    assert.deepEqual(rows.map(({ title }) => title), wanted.map(([title]) => title), `${name}, ${when}: the rows and their order`);
    rows.forEach(({ title, why, cut, stars }, at) => {
      const words = wanted[at][1];
      assert(words instanceof RegExp ? words.test(why) : why === words, `${name}, ${when}: "${title}" says "${why}"`);
      assert.deepEqual(cut, [], `${name}, ${when}: nothing of "${title}" is cut off`);
      assert.equal(stars, 0, `${name}, ${when}: "${title}" was counted, so it has no stars`);
    });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}, ${when}: the page cannot be moved sideways`);
  };
  // The reminders below the list can have a button with the same words.
  const showAll = async many => press(page.locator('.finance-rest', { hasText: `Show all ${many}` }));
  const here = OLD.slice(0, 2);

  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(button('Import statement'))]);
  await chooser.setFiles(FILE);
  await press(button(`Import ${lines.length} lines`));
  await page.getByText('All lines are read.').waitFor({ timeout: READING });
  await press(button('Show what was found'));
  await shows([...here, NEW[0]], 'right after the import');
  await showAll(6);
  await shows([...here, ...NEW], 'with all of them');

  // A row leads to its lines, also to those of the months before.
  await press(list.getByRole('button', { name: /^Netflix, now/ }));
  await page.getByRole('heading', { name: 'Netflix', exact: true }).waitFor();
  assert.equal(await page.locator('.finance-day .finance-line').count(), lines.filter(({ description }) => /^NETFLIX/.test(description)).length, `${name}: it leads to every line of it`);

  // Loaded again, the page is not the one right after an import any more.
  await page.reload();
  await list.waitFor();
  await showAll(6);
  await shows([...here, ...NEW], 'loaded again');

  const left = [...NEW];
  for (const [title] of NEW) {
    await press(button(`This is fine: ${title}`));
    await toast(title.startsWith('Bank fees') ? 'Bank fees are fine' : / is fine$/);
    left.shift();
    await shows([...here, ...left], `${title} is fine`);
    // The quiet line lies over the end of the page for a while.
    if (title !== 'Bank fees, $36.00 in three months') await page.locator('.said-words').waitFor({ state: 'detached' });
  }
  await press(button('Undo'));
  await until(async () => await list.locator('.row').count() === 3, `${name}: Undo brings the last one back`);
  await press(button(`This is fine: ${NEW.at(-1)[0]}`));
  await until(async () => await list.locator('.row').count() === 2, `${name}: and it is fine again`);
  await page.reload();
  await list.waitFor();
  await shows(here, 'loaded again after all of them are fine');

  // In November only the two bikes stand there: each new flag belongs to the month in which it came last.
  await press(button('Back to November 2026'));
  await shows(OLD.slice(2), 'in November');
  assert.deepEqual(wrong, [], `${name}: nothing of the statement leaves the device`);
  await app.done();
}

export async function checkFinanceFlags(browser, origin) {
  // One that fails does not stop the other, so that one round shows all of it.
  const failed = (await Promise.allSettled(SCREENS.map(screen => flags(browser, origin, screen)))).flatMap(({ reason }) => (reason ? [reason] : []));
  for (const error of failed.slice(1)) console.error('And this failed as well:', error);
  if (failed.length) throw failed[0];
  console.log('A new price, a full price, a new charge and the fees of the bank are found, can be read on a phone, and stay away once they are fine');
}
