// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { readPages, type PrintedFile } from '../../domain/finance/read';
import type { FileProblem } from '../../domain/finance/types';
import { made, minus, named, Paper, plain, short, sum, withYear, type Made } from './pretendPaper';
import { isPdf, readPdf } from './readPdf';

// In the tests nobody serves the second half of the reader, so it is taken from its folder.
vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', async () => {
  const { pathToFileURL } = await import('node:url');
  return { default: pathToFileURL('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs').href };
});

async function read(paper: Paper): Promise<PrintedFile | FileProblem> {
  const pages = await readPdf(paper.bytes());
  return 'problem' in pages ? pages : readPages(pages);
}
const linesOf = (file: PrintedFile | FileProblem) =>
  ('problem' in file ? file.problem : file.lines.map(({ date, description, amount }) => `${date} ${description} ${minus(amount)}`));
const truth = (lines: readonly Made[]) =>
  [...lines].sort((a, b) => a.day.localeCompare(b.day)).map(({ day, words, amount }) => `${day} ${words.join(' ')} ${minus(amount)}`);

const FALL: Made[] = [
  made('2026-10-05', ['Card Purchase 10/03 Greenleaf Market', 'Austin TX Card 4417'], -45.1),
  made('2026-10-06', 'Brightwater Logistics Payroll PPD ID: 9000112233', 2148.36),
  made('2026-10-09', ['Recurring Card Purchase 10/08 Lumen Video', '866-555-0134 CA Card 4417'], -15.49),
  made('2026-10-15', 'Maple Court Apts Web Pmt', -1350),
  made('2026-10-15', 'ATM Withdrawal 10/15 200 Congress Ave', -60),
  made('2026-10-21', 'Zelle Payment From Robin Hale', 25),
  made('2026-10-29', ['Card Purchase With Pin 10/29 Corner Fuel 0042', 'Round Rock TX Card 4417'], -38.77),
  made('2026-11-02', 'Interest Payment', 0.07)
];

/** One column for the amount and one for the balance, the year only in the head, a new head on every page. */
function withBalances(lines: readonly Made[], start: number, leftOut = -1): Paper {
  const paper = new Paper();
  paper.head = () => {
    paper.at(40, 'Northfield Bank, N.A.').at(380, 'October 03, 2026 through November 02, 2026').down();
    paper.at(380, 'Account Number: 000000123454417').down(24);
    paper.at(40, 'DATE').at(100, 'DESCRIPTION').end(480, 'AMOUNT').end(570, 'BALANCE').down(14);
  };
  paper.foot = () => {
    paper.y = 740;
    paper.at(40, 'Member FDIC').at(480, `Page ${paper.page} of 9`);
  };
  paper.at(40, 'CHECKING SUMMARY').down(20);
  paper.at(40, 'Beginning Balance').end(300, `$${plain(start)}`).down();
  paper.at(40, 'Deposits and Additions').end(300, plain(sum(lines.filter(({ amount }) => amount > 0)))).down();
  paper.at(40, 'Electronic Withdrawals').end(300, minus(sum(lines.filter(({ amount }) => amount < 0)))).down();
  paper.at(40, 'Ending Balance').end(300, `$${plain(start + sum(lines))}`).down(30);
  paper.at(40, 'TRANSACTION DETAIL').down(20);
  paper.head();
  paper.at(100, 'Beginning Balance').end(570, `$${plain(start)}`).down(14);
  let now = start;
  lines.forEach(({ day, words, amount }, at) => {
    now += amount;
    if (at === leftOut) return;
    paper.room(words.length * 11 + 10);
    paper.at(40, short(day)).at(100, words[0] ?? '').end(480, minus(amount)).end(570, minus(now));
    for (const more of words.slice(1)) paper.down().at(100, more);
    paper.down(14);
  });
  paper.at(100, 'Ending Balance').end(570, `$${plain(now)}`);
  return paper;
}

it('reads a statement with a balance beside each line and proves it', async () => {
  const file = await read(withBalances(FALL, 120_455));
  expect(linesOf(file)).toEqual(truth(FALL));
  expect(file).toMatchObject({ format: 'PDF', account: { kind: 'checking', lastDigits: '4417' }, skipped: [], check: { fits: true, start: 120_455 } });
});

/** A head, a foot and the two balances, the way many banks begin. */
function begun(title: string, balances: Array<[string, number]>, period: string, account = 'Account number: 0000 1234 5678'): Paper {
  const paper = new Paper();
  paper.at(40, 'Harbor Savings Bank').at(380, period).down().at(380, account).down(24).at(40, title).down(20);
  for (const [name, cents] of balances) paper.at(40, name).end(300, `${cents < 0 ? '-' : ''}$${plain(cents)}`).down();
  return paper.down(20);
}
const into = (lines: readonly Made[]) => lines.filter(({ amount }) => amount > 0);
const out = (lines: readonly Made[]) => lines.filter(({ amount }) => amount < 0);
const start = 120_455;
const end = start + sum(FALL);
const proven = { fits: true, start, end };

/** One table below a title, with one amount for each line. */
function section(paper: Paper, title: string, lines: readonly Made[], write: (cents: number) => string) {
  paper.at(40, title).down(18).at(40, 'Date').at(100, 'Description').end(560, 'Amount').down(14);
  for (const { day, words, amount } of lines) {
    paper.room(30).at(40, withYear(day)).at(100, words[0] ?? '').end(560, write(amount));
    for (const more of words.slice(1)) paper.down().at(100, more);
    paper.down(13);
  }
  paper.at(40, `Total ${title.toLowerCase()}`).end(560, `$${plain(sum(lines))}`).down(30);
}

it('takes the way from the titles when the amounts have no signs, and leaves out checks that are only balances', async () => {
  const checks = [made('2026-10-12', 'Check 1201', -200), made('2026-10-13', 'Check 1202', -31.5), made('2026-10-20', 'Check 1204', -75), made('2026-10-28', 'Check 1205', -12)];
  const all = [...FALL, ...checks];
  const last = start + sum(all);
  for (const write of [plain, minus]) {
    const paper = begun('Your checking account', [['Beginning balance on October 3, 2026', start], ['Deposits and other additions', sum(into(all))],
      ['Withdrawals and other subtractions', sum(out(FALL))], ['Checks', sum(checks)], ['Service fees', 0], ['Ending balance on November 2, 2026', last]], 'for October 3, 2026 to November 2, 2026');
    section(paper, 'Deposits and other additions', into(FALL), write);
    section(paper, 'Withdrawals and other subtractions', out(FALL), write);
    paper.at(40, 'Checks').down(18).at(40, 'Date').at(100, 'Check #').end(250, 'Amount').at(330, 'Date').at(390, 'Check #').end(560, 'Amount').down(14);
    for (const pair of [checks.slice(0, 2), checks.slice(2)]) {
      pair.forEach(({ day, words, amount }, at) => paper.at(40 + at * 290, withYear(day)).at(100 + at * 290, `${words[0]?.slice(6)}${at ? '' : '*'}`).end(250 + at * 310, write(amount)));
      paper.down(13);
    }
    paper.at(40, 'Total checks').end(560, `$${plain(sum(checks))}`).down(30);
    paper.at(40, 'Daily ledger balances').down(18).at(40, 'Date').end(200, 'Balance ($)').at(230, 'Date').end(390, 'Balance ($)').down(14);
    for (const [one, two] of [['10/03', '10/05'], ['10/06', '10/15']]) paper.at(40, one!).end(200, '1,204.55').at(230, two!).end(390, '1,159.45').down(13);
    const file = await read(paper);
    expect(linesOf(file)).toEqual(truth(all));
    expect(file).toMatchObject({ check: { fits: true, start, end: last }, account: { lastDigits: '5678' } });
  }
});

it('reads one column for each way, names over two rows, and a balance only at the end of a day', async () => {
  const paper = begun('Everyday Checking', [['Beginning balance on 10/3', start], ['Deposits/Additions', sum(into(FALL))], ['Withdrawals/Subtractions', sum(out(FALL))], ['Ending balance on 11/2', end]], 'November 2, 2026');
  paper.at(40, 'Statement period activity summary').down().at(40, 'Statement ending November 2, 2026').down(30).at(40, 'Transaction history').down(20);
  paper.at(95, 'Check').at(385, 'Deposits/').at(450, 'Withdrawals/').at(525, 'Ending daily').down(10);
  paper.at(40, 'Date').at(95, 'Number').at(140, 'Description').at(385, 'Additions').at(450, 'Subtractions').at(525, 'balance').down(14);
  let now = start;
  const lines = [...FALL.slice(0, 4), made('2026-10-15', 'Check', -80), ...FALL.slice(4)];
  lines.forEach(({ day, words, amount }, at) => {
    now += amount;
    paper.at(40, `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`).at(140, words[0] ?? '').end(amount > 0 ? 425 : 500, plain(amount));
    if (words[0] === 'Check') paper.at(95, '1207');
    if (lines[at + 1]?.day !== day) paper.end(572, plain(now));
    for (const more of words.slice(1)) paper.down().at(140, more);
    paper.down(13);
  });
  paper.at(40, 'Ending balance on 11/2').end(572, plain(now)).down(13).at(40, 'Totals').end(425, `$${plain(sum(into(lines)))}`).end(500, `$${plain(sum(out(lines)))}`);
  // the two balances at the top do not know the check
  const file = await read(paper);
  expect(linesOf(file)).toEqual(truth(lines));
  expect(file).toMatchObject({ check: { fits: true, start, end: end - 8_000 } });
  expect('lines' in file && file.lines.find(({ description }) => description === 'Check')?.checkNumber).toBe('1207');
});

it('reads months in words, signs that stand apart, and a column with the kind of payment', async () => {
  const paper = begun('360 Style Checking', [], 'Oct 3 - Nov 2, 2026', 'Account ending in 5678');
  paper.at(40, 'DATE').at(90, 'DESCRIPTION').at(360, 'CATEGORY').end(490, 'AMOUNT').end(570, 'BALANCE').down(16);
  paper.at(40, 'Oct 3').at(90, 'Opening Balance').end(570, `$${plain(start)}`).down(16);
  let now = start;
  for (const { day, words, amount } of FALL) {
    now += amount;
    paper.at(40, named(day)).at(90, words[0] ?? '').at(360, amount < 0 ? 'Debit' : 'Credit').at(440, amount < 0 ? '-' : '+').end(490, `$${plain(amount)}`).end(570, `$${plain(now)}`);
    for (const more of words.slice(1)) paper.down().at(90, more);
    paper.down(16);
  }
  paper.at(40, 'Nov 2').at(90, 'Closing Balance').end(570, `$${plain(now)}`);
  const file = await read(paper);
  expect(linesOf(file)).toEqual(truth(FALL));
  expect(file).toMatchObject({ check: proven, account: { lastDigits: '5678' } });
});

const CARD: Made[] = [
  made('2026-12-14', ['GREENLEAF MARKET #42 AUSTIN TX'], -61.07),
  made('2026-12-20', ['LUMEN VIDEO 866-555-0134 CA'], -15.49),
  made('2026-12-28', ['HARBOR AIR 0012345678901 800-555-0199 TX', '010827 1 Z AUS DEN'], -318.2),
  made('2026-12-30', ['PAYMENT - THANK YOU'], 500),
  made('2027-01-03', ['GREENLEAF MARKET #42 AUSTIN TX'], 12.99),
  made('2027-01-08', ['NEW BALANCE 0123 ROUND ROCK TX'], -89.99),
  made('2027-01-09', ['PURCHASE INTEREST CHARGE'], -4.31)
];
const owed = 50_000;
const owes = owed - sum(CARD);

/** What every card says on its first page. */
function cardHead(paper: Paper) {
  for (const [name, cents] of [['Previous Balance', owed], ['Payment, Credits', -51_299], ['Purchases', 48_475], ['Cash Advances', 0], ['Balance Transfers', 0], ['Interest Charged', 431], ['New Balance', owes]] as const) {
    paper.at(40, name).end(300, `${cents < 0 ? '-' : cents && !/Balance$/.test(name) ? '+' : ''}$${plain(cents)}`).down();
  }
  return paper.at(40, 'Opening/Closing Date').end(300, '12/10/26 - 01/09/27').down().at(40, 'Credit Limit').end(300, '$9,000')
    .down().at(40, 'Minimum Payment Due').end(300, '$40.00').down().at(40, 'Payment Due Date').end(300, '02/06/27').down(30);
}

it('reads a card where a purchase has no sign, from one year into the next', async () => {
  const paper = cardHead(begun('Card summary', [], 'Bluebird Card', 'Account Number: XXXX XXXX XXXX 9021'));
  paper.at(40, 'ACCOUNT ACTIVITY').down(20).at(40, 'Date of').down(10).at(40, 'Transaction').at(120, 'Merchant Name or Transaction Description').end(560, '$ Amount').down(16);
  const part = (title: string, lines: Made[]) => {
    paper.at(40, title).down(14);
    for (const { day, words, amount } of lines) {
      paper.at(40, short(day)).at(120, words[0] ?? '').end(560, minus(-amount));
      for (const more of words.slice(1)) paper.down().at(120, more);
      paper.down(13);
    }
  };
  part('PAYMENTS AND OTHER CREDITS', into(CARD));
  part('PURCHASE', out(CARD).slice(0, -1));
  part('INTEREST CHARGED', CARD.slice(-1));
  paper.down(10).at(200, '2027 Totals Year-to-Date').down(14).at(150, 'Total fees charged in 2027').end(420, '$0.00').down(14).at(150, 'Total interest charged in 2027').end(420, '$4.31').down(30);
  paper.at(40, 'INTEREST CHARGES').down(14).at(40, 'Your Annual Percentage Rate (APR) is the annual interest rate on your account.').down(20);
  paper.at(40, 'Balance Type').at(200, 'Annual Percentage Rate').at(340, 'Balance Subject To Interest Rate').at(500, 'Interest Charges').down(14);
  paper.at(40, 'Purchases').at(200, '23.49% (v)').at(340, '$216.00').at(500, '$4.31');
  const file = await read(paper);
  expect(linesOf(file)).toEqual(truth(CARD));
  expect(file).toMatchObject({ check: { fits: true, start: owed, end: owes }, account: { kind: 'card', lastDigits: '9021' } });
});

it('reads a card with two days and numbers of the bank in columns of their own', async () => {
  const paper = cardHead(begun('Account summary', [], 'Statement closing date 01/09/2027', 'Account# 4400 6600 1234 9021'));
  const head = () => paper.at(40, 'Transaction').at(95, 'Posting').at(400, 'Reference').at(450, 'Account').down(10)
    .at(40, 'Date').at(95, 'Date').at(150, 'Description').at(400, 'Number').at(450, 'Number').at(500, 'Amount').at(545, 'Total').down(14);
  paper.at(40, 'Transactions').down(18);
  head();
  for (const [title, lines] of [['Payments and Other Credits', into(CARD)], ['Purchases and Adjustments', out(CARD).slice(0, -1)], ['Interest Charged', CARD.slice(-1)]] as const) {
    paper.at(150, title).down(14);
    for (const { day, words, amount } of lines) {
      // somebody paid a day before the bank booked it
      const before = new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
      paper.at(40, short(before)).at(95, short(day)).at(150, words[0] ?? '').at(400, '4471').at(450, '9021').end(530, minus(-amount));
      for (const more of words.slice(1)) paper.down().at(150, more);
      paper.down(13);
    }
    paper.at(150, `TOTAL ${title.toUpperCase()} FOR THIS PERIOD`).end(572, `$${plain(sum(lines))}`).down(18);
  }
  const file = await read(paper);
  expect(linesOf(file)).toEqual(truth(CARD));
  expect(file).toMatchObject({ check: { fits: true, start: owed, end: owes } });
});

it('reads a card without names above its columns, and interest without a day', async () => {
  const paper = cardHead(begun('Your card', [], 'Statement Period Dec 10, 2026 - Jan 9, 2027', 'Account ending in 9021'));
  const part = (title: string, lines: Made[]) => {
    paper.at(40, title).down(16);
    for (const { day, words, amount } of lines) {
      paper.at(40, named(day)).at(90, named(day)).at(140, words[0] ?? '').end(480, `${amount > 0 ? '- ' : ''}$${plain(amount)}`);
      for (const more of words.slice(1)) paper.down().at(140, more);
      paper.down(13);
    }
    paper.down(14);
  };
  part('Payments, Credits and Adjustments', into(CARD));
  part('Transactions', out(CARD).slice(0, -1));
  paper.at(40, 'Interest Charged').down(16).at(40, 'Interest Charge on Purchases').end(480, '$4.31').down(13).at(40, 'Interest Charge on Cash Advances').end(480, '$0.00').down(13);
  paper.at(40, 'Total Interest for This Period').end(480, '$4.31');
  const file = await read(paper);
  expect(linesOf(file)).toEqual(truth([...CARD.slice(0, -1), made('2027-01-09', 'Interest Charge on Purchases', -4.31)]));
  expect(file).toMatchObject({ check: { fits: true, start: owed, end: owes } });
});

it('reads the rows of an old machine, each one a single text, with the minus behind and the newest line first', async () => {
  const paper = begun('SHARE DRAFT CHECKING', [['Previous Balance', start], ['New Balance', end]], 'Statement Period 10/03/2026 Thru 11/02/2026');
  paper.pdf.setFont('courier', 'normal').setFontSize(8);
  paper.at(40, 'Post Date   Description                                   Amount       Balance').down(12);
  let now = end;
  for (const { day, words, amount } of [...FALL].reverse()) {
    const row = `${short(day)}/2026  ${(words[0] ?? '').padEnd(44)}${(plain(amount) + (amount < 0 ? '-' : ' ')).padStart(10)}${`${plain(now)} `.padStart(14)}`;
    paper.at(40, row).down(10);
    for (const more of words.slice(1)) paper.at(40, `            ${more}`).down(10);
    now -= amount;
  }
  const file = await read(paper);
  expect([...linesOf(file)].sort()).toEqual(truth(FALL).sort());
  expect(file).toMatchObject({ check: proven, account: { kind: 'checking' } });
});

it('finds payments whose day stands only once, or in the middle of their words, beside a box with other words', async () => {
  const once = begun('Savings and checking account activity', [['Opening balance', start], ['Closing balance', end]], 'Statement period: 10/03/2026 - 11/02/2026');
  once.at(40, 'Date').at(100, 'Transaction details').end(390, 'Withdrawals').end(450, 'Deposits').at(500, 'Need help?').down(16);
  FALL.forEach(({ day, words, amount }, at) => {
    if (FALL[at - 1]?.day !== day) once.at(40, short(day));
    once.at(100, words[0] ?? '').end(amount < 0 ? 390 : 450, plain(amount)).at(500, ['Call us at', '800-555-0100', 'Box 1200.50'][at % 3] ?? '');
    for (const more of words.slice(1)) once.down().at(100, more);
    once.down(13);
  });
  const file = await read(once);
  expect(linesOf(file)).toEqual(truth(FALL));
  expect(file).toMatchObject({ check: proven });

  const middle = begun('Checking account', [['Beginning balance', start], ['Ending balance', end]], 'October 3, 2026 - November 2, 2026');
  middle.at(40, 'Date').at(100, 'Description').end(500, 'Amount').down(20);
  for (const { day, words, amount } of FALL) {
    const top = middle.y;
    words.forEach((text, at) => { middle.y = top + at * 11; middle.at(100, text); });
    middle.y = top + (words.length - 1) * 5.5;
    middle.at(40, short(day)).end(500, minus(amount));
    middle.y = top + words.length * 11 + 9;
  }
  const other = await read(middle);
  expect(linesOf(other)).toEqual(truth(FALL));
  expect(other).toMatchObject({ check: proven });
});

it('says it when the lines do not fit to the balances, and by how much', async () => {
  const file = await read(withBalances(FALL, start, 3));
  expect(file).toMatchObject({ check: { fits: false, why: 'other balance', off: 135_000 } });
  expect('lines' in file && file.lines).toHaveLength(FALL.length - 1);

  const without = begun('Your checking account: deposits and withdrawals', [], 'October 3, 2026 to November 2, 2026');
  section(without, 'Account activity', FALL, minus);
  const unknown = await read(without);
  expect(linesOf(unknown)).toEqual(truth(FALL));
  expect(unknown).toMatchObject({ check: { fits: false, why: 'no balance' } });
});

it('says it when start and end fit but a balance beside a line does not', async () => {
  const paper = begun('Checking account', [['Beginning balance', start], ['Ending balance', end]], 'October 3, 2026 - November 2, 2026');
  paper.at(40, 'Date').at(100, 'Description').end(480, 'Amount').end(570, 'Balance').down(16);
  let now = start;
  FALL.forEach(({ day, words, amount }, at) => {
    now += amount;
    paper.at(40, short(day)).at(100, words[0] ?? '').end(480, minus(amount)).end(570, minus(at === 4 ? now + 100 : now)).down(16);
  });
  expect(await read(paper)).toMatchObject({ check: { fits: false, why: 'unclear' } });
});

it('refuses what it cannot know, with words that help', async () => {
  const problem = async (paper: Paper) => {
    const file = await read(paper);
    return 'problem' in file ? file.problem : `${file.lines.length} lines`;
  };
  const noYear = begun('Checking account', [['Beginning balance', start], ['Ending balance', end]], 'October 3 to November 2');
  noYear.at(40, 'Date').at(100, 'Description').end(480, 'Amount').down(16);
  for (const { day, words, amount } of FALL) noYear.at(40, short(day)).at(100, words[0] ?? '').end(480, minus(amount)).down(16);
  expect(await problem(noYear)).toContain('which year');

  const noSigns = begun('Your account', [], 'October 3, 2026 to November 2, 2026');
  noSigns.at(40, 'Date').at(100, 'Description').end(480, 'Amount').down(16);
  for (const { day, amount } of FALL) noSigns.at(40, short(day)).at(100, 'GREENLEAF MARKET').end(480, plain(amount)).down(16);
  expect(await problem(noSigns)).toContain('does not show which amounts are money out');

  const two = begun('Everyday accounts', [['Total of all accounts', 0]], 'October 3, 2026 to November 2, 2026', 'Checking and savings');
  for (const [title, first, lines] of [['Checking account number: 000012345678', start, FALL], ['Savings account number: 000087654321', 900_000, [made('2026-10-08', 'Deposit From Checking', 100), made('2026-10-31', 'Interest Paid', 1.5)]]] as const) {
    two.at(40, title).down(18).at(40, 'Date').at(100, 'Description').end(480, 'Amount').down(16).at(100, 'Beginning balance').end(480, `$${plain(first)}`).down(20);
    for (const { day, words, amount } of lines) two.at(40, short(day)).at(100, words[0] ?? '').end(480, minus(amount)).down(13);
    two.down(8).at(100, 'Ending balance').end(480, `$${plain(first + sum(lines))}`).down(30);
  }
  expect(await problem(two)).toContain('holds 2 accounts');

  const letter = begun('Important news about your account', [], 'January 4, 2027');
  for (let at = 0; at < 20; at += 1) letter.at(40, 'We change our terms on 03/01/2027. Nothing is asked of you, and your fee stays at $5.00 for each month.').down(13);
  expect(await problem(letter)).toContain('No payments were found');

  const picture = new Paper();
  picture.pdf.rect(40, 40, 500, 600, 'F');
  expect(await problem(picture)).toContain('a picture of paper');
});

it('says what is wrong with a locked PDF, a damaged one, and one that is too long', async () => {
  const locked = new Paper({ encryption: { userPassword: 'made-up', ownerPassword: 'made-up', userPermissions: [] } });
  locked.at(40, 'Secret');
  expect(await readPdf(locked.bytes())).toEqual({ problem: expect.stringContaining('locked with a password') });
  // one without a word to open it is only closed for changes, and everybody can read it
  const open = new Paper({ encryption: { userPassword: '', ownerPassword: 'made-up', userPermissions: ['print'] } });
  open.at(40, 'Hello there');
  expect(await readPdf(open.bytes())).toMatchObject([{ pieces: [{ text: 'Hello there' }] }]);

  expect(await readPdf(new TextEncoder().encode('%PDF-1.7 and then nothing'))).toEqual({ problem: expect.stringMatching(/damaged|could not be opened/) });
  const long = new Paper();
  for (let page = 0; page < 200; page += 1) long.pdf.addPage();
  expect(await readPdf(long.bytes())).toEqual({ problem: expect.stringContaining('more than 200 pages') });
});

it('knows a PDF by its beginning and not by its name', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  expect(isPdf(bytes('%PDF-1.4\n...'))).toBe(true);
  expect(isPdf(bytes('\r\n\r\n%PDF-1.4'))).toBe(true);
  expect(isPdf(bytes('Date,Description,Amount'))).toBe(false);
});

it('reads a page that lies on its side', async () => {
  const pages = await readPdf(new Paper({ orientation: 'landscape' }).at(40, 'Hello there').bytes());
  expect(pages).toMatchObject([{ width: 792, height: 612, pieces: [{ text: 'Hello there', x: 40, y: 60 }] }]);
});
