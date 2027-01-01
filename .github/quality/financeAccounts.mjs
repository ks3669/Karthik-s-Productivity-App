import assert from 'node:assert/strict';
import { until } from './account.mjs';
import { CHARTS, TIMES, card, choose, cutAmounts, flowFaults, follow, linesOf, nothingWrong, show, way, wrongAtAnyWidth } from './financeCard.mjs';
import { BANK, CARD, OFFICE } from './financeStatements.mjs';
import { dotIs } from './financeLooks.mjs';
import { settled } from './leaves.mjs';

// One person has a bank account and a credit card that is paid from it. First only the card is here: then there is spending, and
// nobody can say what was earned. Then the account comes as well, and each of the two can be looked at alone. Every number is
// counted again from the two files of the bank.

const NAMES = { bank: 'Bank account ··4821', card: 'Credit card ··9931' };
const SAVED = { [NAMES.bank]: BANK.lines, [NAMES.card]: CARD.lines };
const total = lines => lines.reduce((sum, { amount }) => sum + amount, 0);
const since = (lines, month) => lines.filter(({ date }) => date >= month);
/** Payments that have arrived on the card. The same amount has left the account for it, and is no spending. */
const arrived = CARD.lines.filter(({ type }) => type === 'Payment').map(({ amount }) => amount);
const isToCard = ({ amount }) => arrived.includes(-amount);
const isToSavings = ({ type }) => type === 'ACCT_XFER';

/** What both of them have from this month to the end of the year. */
function counted(month) {
  const [bank, spent] = [since(BANK.lines, month), since(CARD.lines, month).filter(({ type }) => type !== 'Payment')];
  return {
    in: total(bank.filter(({ amount }) => amount > 0)),
    out: -total(bank.filter(line => line.amount < 0 && !isToCard(line) && !isToSavings(line))),
    toCard: -total(bank.filter(isToCard)),
    toSavings: -total(bank.filter(isToSavings)),
    spent: -total(spent),
    back: total(spent.filter(({ amount }) => amount > 0)),
    paid: total(since(CARD.lines, month).filter(({ type }) => type === 'Payment'))
  };
}

const [exact, whole] = [2, 0].map(maximumFractionDigits => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits }));
const money = amount => exact.format(amount / 100);
const row = page => page.getByRole('group', { name: 'Account', exact: true });
const byAccount = page => page.getByRole('region', { name: 'By account', exact: true });

/** The numbers on top of the page, each with its word. A phone without room for them leaves out the cents of all. */
async function topSays({ page, screen }, expected, where) {
  const shown = await page.locator('.finance-sum > div:not(.finance-sum-room) > *').evaluateAll(all => all.map(one => {
    const number = one.querySelector('.finance-number');
    return [one.textContent.replace(number.textContent, '').trim(), number.textContent.trim()];
  }));
  const ways = (screen.hasTouch ? [exact, whole] : [exact]).map(one => expected.map(([word, amount]) => [word, one.format(amount / 100)]));
  assert(ways.some(one => JSON.stringify(one) === JSON.stringify(shown)), `${where}: on top of the page stands ${JSON.stringify(shown)}, and not ${JSON.stringify(ways[0])}`);
}
const bankSums = sums => [['In', sums.in], ['Out', sums.out], ['Left', sums.in - sums.out]];
const cardSums = sums => [['Spent', sums.spent], ['Paid to the card', sums.paid]];

/** Takes in one more file. What reads the lines has come with the first one. */
async function takeIn({ page, press, toast, late }, { file, lines }, isRead) {
  const many = `${lines.length} line${lines.length > 1 ? 's' : ''}`;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(page.getByRole('button', { name: 'Import statement' }))]);
  await chooser.setFiles(file);
  const window = page.getByRole('dialog', { name: 'Import statement' });
  await press(window.getByRole('button', { name: `Import ${many}`, exact: true }));
  await window.waitFor({ state: 'detached' });
  await toast(`Imported ${many}`);
  late.letCome();
  await isRead({ page });
}

/** Only a card: the page says what was spent, never that something came in or is left, and what is missing. */
async function onlyACard(app, canUse) {
  const { page, name, words, screen } = app;
  assert.equal(await row(page).count() + await byAccount(page).count(), 0, `${name}: with one account there is nothing to choose`);
  const missing = 'Only your credit card is here, so you see what you spent. To see what you earned, import a statement from your bank account.';
  const wrong = [];
  for (const time of TIMES.slice(0, 2)) {
    const where = `${name}, only a card, ${time[0]}`;
    await show(app, time);
    await topSays(app, cardSums(counted(time[2])), where);
    const said = await words(page.locator('.finance-sum'));
    assert(said.includes(missing), `${where}: the page says what is missing: ${said}`);
    assert(!/came in|left\b/i.test(said.replace(missing, '')), `${where}: nobody knows what came in: ${said}`);
    for (const chart of CHARTS) {
      await choose(app, chart);
      // A mouse that rests on the drawing has one part of it read out, and the sentence about all of it is gone.
      if (!screen.hasTouch) await page.mouse.move(0, 0);
      await settled(page);
      const about = await words(card(page));
      if (chart === 'Money flow') assert.match(about, /\$[\d,.]+ went out/, `${where}: the money flow says what went out: ${about.slice(0, 200)}`);
      if (/came in|\bleft\b|earned/i.test(about)) wrong.push(`${chart}, ${time[0]}: it speaks of money that came in: ${about.slice(0, 200)}`);
      wrong.push(...[...await canUse(app, '.finance-card'), ...(await cutAmounts(page)).map(one => `${one} is cut off`)].map(one => `${chart}, ${time[0]}: ${one}`));
      if (chart !== 'Money flow') continue;
      assert(about.includes(NAMES.card), `${where}: the money flow begins at the card: ${about}`);
      wrong.push(...(await flowFaults(page)).map(one => `${where}: ${one}`));
      if (screen.hasTouch && time === TIMES[0]) wrong.push(...await wrongAtAnyWidth(app, 'only a card'));
    }
  }
  nothingWrong(wrong, `${name}: every chart of a card is right and can be read`);
}

const pick = async ({ page, press, name }, which) => {
  const button = row(page).getByRole('button', { name: which, exact: true });
  await press(button);
  await until(async () => await button.getAttribute('aria-pressed') === 'true', `${name}: ${which} is chosen`);
};
const isStillPicked = async ({ page }, which, where) => {
  const chosen = row(page).getByRole('button', { pressed: true });
  assert.equal(await chosen.count(), 1, `${where}: one account is chosen, or all`);
  assert.equal(await chosen.and(row(page).getByRole('button', { name: which, exact: true })).count(), 1, `${where}: it is still ${which}`);
};

/** What came in and went out on each of them. Together they are the numbers of the whole. */
async function eachOnItsOwn({ page, name, words }, sums, where) {
  const items = byAccount(page).getByRole('listitem');
  const found = await items.evaluateAll(all => all.map(one => [one.querySelector('button').textContent.trim(), ...[...one.querySelectorAll('dt')].map(term => `${term.textContent.trim()} ${term.nextElementSibling.textContent.trim()}`).sort()]));
  assert.deepEqual(found.sort(), [
    [NAMES.bank, `Credit (money in) ${money(sums.in)}`, `Debit (money out) ${money(sums.out)}`],
    [NAMES.card, `Paid to the card ${money(sums.paid)}`, `Spent ${money(sums.spent)}`]
  ], `${where}: each account has its own sums`);
  const said = await words(byAccount(page));
  for (const [amount, before, after] of [[sums.toCard, '', ' to your credit card'], [sums.toSavings, '', ' to your other account'], [sums.back, '', ' came back from shops and is taken off.']])
    if (amount) assert(said.includes(`${before}${money(amount)}${after}`), `${where}: what is not counted stands below, ${money(amount)}${after}: ${said}`);
  assert(name);
}

/** One account alone: its sums, its lines, and the choice stays wherever somebody goes on this page. */
async function oneAlone(app, which, sumsOf, allOut) {
  const { page, name } = app;
  await show(app, TIMES[0]);
  await pick(app, which);
  for (const time of [TIMES[0], TIMES[1]]) {
    const where = `${name}, ${which}, ${time[0]}`;
    await show(app, time);
    await isStillPicked(app, which, where);
    await topSays(app, sumsOf(counted(time[2])), where);
    assert.equal(await linesOf(page), since(SAVED[which], time[2]).length, `${where}: all lines of this account are below, and no other`);
    await choose(app, 'Where it went');
    const first = card(page).locator('.finance-boxes > button').first();
    const amount = Math.round(Number((await first.getAttribute('aria-label')).match(/\$([\d,.]+\d)/)[1].replaceAll(',', '')) * 100);
    assert.equal((await follow(app, way(page, 'Show these lines'), where)).net, amount, `${where}: the lines of the biggest box add up to it`);
    await isStillPicked(app, which, `${where}, after going to the lines`);
    await app.press(page.getByRole('button', { name: 'Show all lines', exact: true }));
    assert(amount <= allOut(counted(time[2])), `${where}: no box has more than all that went out`);
  }
  await show(app, TIMES[0]);
  await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-11');
  await settled(page);
  await isStillPicked(app, which, `${name}, in another month`);
}

/** In November the bank account also paid a card whose statement is not here. Nobody knows what for, so it went out to that card. */
async function anotherCard(app) {
  const { page, name } = app;
  const where = `${name}, a payment to a card that is not here`;
  const { amount } = BANK.lines.find(({ description }) => description.startsWith('CITI CARD'));
  for (const chart of ['Where it went', 'Money flow']) {
    await choose(app, chart);
    await settled(page);
    const part = card(page).getByRole('button', { name: new RegExp(`^Credit card,? \\${money(-amount)}`) }).first();
    assert.equal(await part.count(), 1, `${where}: "${chart}" says it`);
    if (chart === 'Where it went') await app.press(part);
    assert.equal((await follow(app, chart === 'Where it went' ? way(page, 'Show these lines') : part, where)).net, -amount, `${where}: "${chart}" leads to its line`);
    await app.press(page.getByRole('button', { name: 'Show all lines', exact: true }));
  }
}

/** In the new year there is only a fee that was paid to an office for immigration. It has a category and a colour of its own, and was spent. */
async function anOffice(app, isRead) {
  const { page, name, words } = app;
  await takeIn(app, OFFICE, isRead);
  const where = `${name}, a fee for immigration`;
  const fee = -OFFICE.lines[0].amount;
  await topSays(app, bankSums({ in: 0, out: fee }), where);
  const line = page.locator('.finance-day .finance-line');
  assert.equal(await line.count(), 1, `${where}: it is the only line of the new month`);
  assert.equal(await words(line.locator('.tag')), 'Immigration', `${where}: its line says so`);
  assert(await dotIs(line.locator('.tag'), 'red'), `${where}: and has the red dot`);
  await choose(app, 'Where it went');
  assert.match(await card(page).locator('.finance-boxes > button').first().getAttribute('aria-label'), new RegExp(`^Immigration \\${money(fee)}`), `${where}: the chart has it as what was spent`);
}

export async function twoAccounts(app, { canUse, isRead }) {
  const { page, name, screen } = app;
  await takeIn(app, CARD, isRead);
  await onlyACard(app, canUse);
  await takeIn(app, BANK, isRead);

  const all = 'All accounts';
  for (const which of [all, NAMES.bank, NAMES.card]) assert.equal(await row(page).getByRole('button', { name: which, exact: true }).count(), 1, `${name}: the row has ${which}`);
  assert.equal(await row(page).getByRole('button').count(), 3, `${name}: and nothing else`);
  for (const time of [TIMES[0], TIMES[1]]) {
    await show(app, time);
    await isStillPicked(app, all, `${name}, after the second file`);
    const sums = counted(time[2]);
    const where = `${name}, both accounts, ${time[0]}`;
    await topSays(app, bankSums({ in: sums.in, out: sums.out + sums.spent }), where);
    await eachOnItsOwn(app, sums, where);
    assert(!/Only your credit card/.test(await page.locator('.finance').innerText()), `${where}: nothing is missing any more`);
  }
  for (const width of [screen.viewport.width, ...(screen.hasTouch ? [320] : [])]) {
    await page.setViewportSize({ ...screen.viewport, width });
    await settled(page);
    assert.deepEqual(await canUse(app, '.finance'), [], `${name}, ${width} wide: the page with two accounts can be read and pressed`);
  }
  await page.setViewportSize(screen.viewport);

  await oneAlone(app, NAMES.bank, bankSums, sums => sums.out);
  await anotherCard(app);
  await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-12');
  await oneAlone(app, NAMES.card, cardSums, sums => sums.spent + sums.back);
  await page.getByRole('combobox', { name: 'Month' }).selectOption('2026-12');
  await pick(app, all);
  await topSays(app, bankSums({ in: counted('2026-12').in, out: counted('2026-12').out + counted('2026-12').spent }), `${name}, both accounts again`);
  await anOffice(app, isRead);
}
