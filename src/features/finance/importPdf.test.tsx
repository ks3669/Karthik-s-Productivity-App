// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EMPTY_FINANCE, type Account } from '../../domain/finance/types';
import { ImportWindow } from './ImportWindow';
import { made, minus, Paper, plain, short, sum, type Made } from './pretendPaper';
import { useImport, type Found } from './useImport';

vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url', async () => {
  const { pathToFileURL } = await import('node:url');
  return { default: pathToFileURL('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs').href };
});

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

/** A whole PDF on its way from the chosen file to the window, without the rest of the page. */
let root: Root;
let importer: ReturnType<typeof useImport>;
const taken: Array<[Found, Account]> = [];
function Whole() {
  importer = useImport();
  const { found, problem } = importer;
  return (
    <>
      <p id="problem">{problem}</p>
      {found && (
        <ImportWindow found={found} data={EMPTY_FINANCE} onClose={importer.close} onImport={async (...one) => { taken.push(one); return true; }} />
      )}
    </>
  );
}
beforeEach(() => {
  taken.length = 0;
  root = createRoot(document.body.appendChild(document.createElement('div')));
  act(() => root.render(<Whole />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

const FALL: Made[] = [
  made('2026-10-05', 'Greenleaf Market', -45.1), made('2026-10-06', 'Brightwater Logistics Payroll', 2148.36),
  made('2026-10-15', 'Maple Court Apts', -1350), made('2026-10-21', 'Zelle From Robin Hale', 25)
];
const END = `$${plain(120_455 + sum(FALL))}`;
/** `leftOut` is a line the paper lacks. Without balances it names none. */
function paper({ leftOut = -1, hasBalances = true } = {}): Uint8Array {
  const sheet = new Paper();
  sheet.at(40, 'Northfield Bank checking').at(330, 'October 1, 2026 through October 31, 2026').down(30);
  if (hasBalances) sheet.at(40, 'Beginning balance').end(300, '$1,204.55').down().at(40, 'Ending balance').end(300, END).down(30);
  sheet.at(40, 'Date').at(100, 'Description').end(480, 'Amount').down(14);
  FALL.forEach(({ day, words, amount }, at) => {
    if (at !== leftOut) sheet.at(40, short(day)).at(100, words.join(' ')).end(480, minus(amount)).down(14);
  });
  return sheet.bytes();
}
const choose = (name: string, bytes: Uint8Array) =>
  act(async () => { await importer.open({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } as unknown as File); });
const text = (part: Element | null | undefined) => (part?.textContent ?? '').replace(/\s+/g, ' ').trim();
const dialog = () => document.querySelector('[role=dialog]');
const note = () => dialog()?.querySelector('[role=note]');
const list = () => dialog()?.querySelector('details');
/** The answers of the window from left to right. The strong one has a star. */
const answers = () => [...(dialog()?.querySelectorAll('.dialog-actions button') ?? [])].map((one) => `${one.matches('.btn-primary') ? '*' : ''}${text(one)}`);
const press = (words: string) => act(async () => [...document.querySelectorAll('button')].find((one) => text(one) === words)?.click());
/** What Enter in the name does. */
const enter = () => act(async () => dialog()?.querySelector('form')?.requestSubmit());

it('says that a PDF is checked, and keeps its lines one press away', async () => {
  await choose('october.pdf', paper());
  expect(text(dialog())).toContain('4 lines from Oct 5 to Oct 21, 2026. PDF.');
  expect(text(dialog())).toContain(`Checked: the balance at the start and these lines give the balance at the end, ${END}.`);
  expect(note()).toBeNull();
  expect([list()?.open, text(list())]).toEqual([false, 'All 4 lines']);
  expect(answers()).toEqual(['Cancel', '*Import 4 lines']);
  await enter();
  expect(taken.map(([{ file }]) => file.lines.length)).toEqual([4]);
});

it.each([
  ['a line is missing', { leftOut: 3 }, 3],
  ['there is nothing to check with', { hasBalances: false }, 4]
])('does not push anybody to import when %s', async (_, how, many) => {
  await choose('october.pdf', paper(how));
  expect(answers()).toEqual([`Import ${many} lines anyway`, '*Cancel']);
  await enter();
  expect(taken).toEqual([]);
  await press('Cancel');
  expect([dialog(), taken]).toEqual([null, []]);
  await choose('october.pdf', paper(how));
  await press(`Import ${many} lines anyway`);
  expect(taken.map(([{ file }]) => file.lines.length)).toEqual([many]);
});

it('opens the lines when one is missing, and says by how much', async () => {
  await choose('october.pdf', paper({ leftOut: 3 }));
  expect(text(note())).toBe('A line is missing or wrong: the balance at the end comes out $25.00 different from the one in the PDF. Look at the lines before you import.');
  expect(list()?.open).toBe(true);
  const rows = [...(dialog()?.querySelectorAll('.finance-read li') ?? [])].map((row) => [...row.children].map(text));
  expect(rows).toEqual([['Oct 5, 2026', '$45.10', 'Greenleaf Market'], ['Oct 6, 2026', '+$2,148.36', 'Brightwater Logistics Payroll'], ['Oct 15, 2026', '$1,350.00', 'Maple Court Apts']]);
  const region = dialog()?.querySelector('.finance-read');
  expect([region?.getAttribute('tabindex'), region?.getAttribute('aria-label')]).toEqual(['0', 'Lines of this PDF']);
});

it('says so when there is nothing to check with', async () => {
  await choose('october.pdf', paper({ hasBalances: false }));
  expect(text(note())).toMatch(/^These lines could not be checked: the PDF does not name a balance/);
  expect(list()?.open).toBe(true);
});

it('does not call it checked when the PDF does not say if it is from an account or a card', async () => {
  const sheet = new Paper();
  sheet.at(40, 'Northfield Bank').at(330, 'October 1, 2026 through October 31, 2026').down(20);
  sheet.at(40, 'Pay online from your checking or savings account.').at(330, 'Member FDIC').down(20);
  sheet.at(40, 'Previous balance').end(300, '$500.00').down().at(40, 'New balance').end(300, '$414.90').down(30);
  sheet.at(40, 'Date').at(100, 'Description').end(480, 'Amount').down(14);
  for (const [day, words, amount] of [['10/05', 'Card purchase Greenleaf Market', '-45.10'], ['10/12', 'ATM withdrawal', '-40.00']] as const) sheet.at(40, day).at(100, words).end(480, amount).down(14);
  await choose('october.pdf', sheet.bytes());
  expect(text(note())).toBe('These lines could not be checked: the PDF does not clearly say if it is from a bank account or a credit card, '
    + 'so money in and money out may be the wrong way round. Look at the lines before you import.');
  expect(list()?.open).toBe(true);
  expect(answers()).toEqual(['Import 2 lines anyway', '*Cancel']);
});

it('says why a PDF cannot be read, and opens no window', async () => {
  const empty = new Paper();
  empty.pdf.rect(40, 40, 300, 300);
  await choose('scan.pdf', empty.bytes());
  expect(dialog()).toBeNull();
  expect(text(document.querySelector('#problem'))).toMatch(/^This PDF is a picture of paper/);
});

it('knows a PDF by what is in it, and a CSV has no check', async () => {
  await choose('statement', paper());
  expect(text(dialog())).toContain('Checked:');
  await choose('october.csv', new TextEncoder().encode('Date,Description,Amount\n10/05/2026,CORNER CUP,-4.50\n10/06/2026,PAYROLL,2000.00\n10/07/2026,MAPLE COURT RENT,-900.00'));
  expect(text(dialog())).toContain('3 lines');
  expect(text(dialog())).not.toContain('Checked');
  expect(list()).toBeNull();
});
