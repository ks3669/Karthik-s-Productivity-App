// @vitest-environment jsdom
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_FINANCE, type FinanceData } from '../../domain/finance/types';

const saved = new Map<string, unknown>();
vi.mock('../../core/storage/onlyHere', () => ({ canSaveHere: () => true, readGuestCopy: async () => undefined, takeGuestCopy: async () => {} }));
vi.mock('../../core/storage/localStore', async (original) => ({
  ...(await original<object>()),
  localStore: {
    get: async (key: string, fallback: unknown) => (saved.has(key) ? saved.get(key) : fallback),
    set: async (key: string, value: unknown) => { saved.set(key, value); },
    remove: async (key: string) => { saved.delete(key); }
  }
}));
vi.mock('./guess', () => ({ guesserState: () => ({ is: 'ready' }), onGuesserState: () => () => {}, guessLines: async (all: unknown[]) => all.map(() => ({})), forgetGuesser: () => {} }));
/** The lines that a download of what is shown would have. */
let inDownload: string[] = [];
vi.mock('./links', () => ({
  FinanceMenu: ({ shown }: { shown: Array<{ description: string }> }) => { inDownload = shown.map(({ description }) => description); return null; },
  ReminderOffers: () => null, RowLinks: () => null, SeriesReminder: () => null, useHasOffers: () => false
}));

const { besideSentence } = await import('./Accounts');
const { FinancePage } = await import('./FinancePage');
const { linesAsCsv } = await vi.importActual<typeof import('./links/export')>('./links/export');
const { forgetFinance } = await import('./store');
const { setActiveUserScopeId } = await import('../../core/storage/scope');
const { Said } = await import('../../core/ui/Said');
const KEY = 'karthik_playground_finance_v1';
const SAMPLES = 'src/domain/finance/read/samples';
const [BANK, CARD] = ['chase4821_sam-bank.csv', 'chase9931_sam-card.csv'] as const;

let root: Root;
let host: HTMLElement;
const settle = () => act(async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => { setTimeout(resolve); }); });
const now = () => (saved.get(KEY) ?? EMPTY_FINANCE) as FinanceData;
const text = (part: Element | null | undefined) => (part?.textContent ?? '').replace(/\s+/g, ' ').trim();
const nameOf = (part: Element) => part.getAttribute('aria-label') ?? text(part);
const button = (name: string, inside: ParentNode = document) => [...inside.querySelectorAll('button')].find((one) => nameOf(one) === name);
async function press(part: Element | undefined | null) {
  expect(part).toBeTruthy();
  await act(async () => { (part as HTMLElement).focus(); (part as HTMLElement).click(); });
  await settle();
}
async function type(field: Element | null | undefined, value: string) {
  const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value);
    field!.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}
async function choose(name: string, words = readFileSync(`${SAMPLES}/${name}`, 'utf8')) {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name, size: words.length, arrayBuffer: async () => new TextEncoder().encode(words).buffer }] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
}
const dialog = () => document.querySelector('[role=dialog]')!;
const importIt = () => press([...dialog().querySelectorAll('button')].find((one) => text(one).startsWith('Import')));
async function take(...names: string[]) {
  for (const name of names) {
    await choose(name);
    await importIt();
  }
}
async function open(data?: FinanceData) {
  if (data) saved.set(KEY, data);
  await act(async () => root.render(<><FinancePage onShow={() => {}} /><Said /></>));
  await settle();
}
const field = (label: string) => [...document.querySelectorAll('label')].find((one) => text(one).startsWith(label))?.querySelector<HTMLInputElement | HTMLSelectElement>('input, select');
const row = () => document.querySelector('.finance-which');
const inRow = () => [...(row()?.querySelectorAll('button') ?? [])].map((one) => `${one.getAttribute('aria-pressed') === 'true' ? '*' : ''}${nameOf(one)}`);
const byAccount = () => [...document.querySelectorAll('.finance-by > div')].map((one) => [text(one.querySelector('button')), ...[...one.querySelectorAll('dl > div, p')].map(text)]);
const top = () => text(document.querySelector('.finance-sum'));
const howMany = () => text(document.querySelector('.finance-count'));
const wait = (words: string) => now().accounts.map(({ name, kind }) => `${name}, ${kind}`).join(' | ') || words;

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  saved.clear();
  window.localStorage.clear();
  forgetFinance();
  setActiveUserScopeId(null);
  host = document.body.appendChild(document.createElement('div'));
  host.id = 'root';
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('the row of accounts', () => {
  it('comes with the second account, and with it what each one has', async () => {
    await open();
    await take(BANK);
    expect([row(), byAccount()]).toEqual([null, []]);
    await take(CARD);
    expect(inRow()).toEqual(['*All accounts', 'Bank account ··4821', 'Credit card ··9931']);
    expect(byAccount().map(([name]) => name)).toEqual(['Bank account ··4821', 'Credit card ··9931']);
  });

  it('shows the whole page for one account, and leaves nothing of the others', async () => {
    await open();
    await take(BANK, CARD);
    expect(howMany()).toBe('21');
    await press(button('Bank account ··4821', row()!));
    expect(inRow()).toEqual(['All accounts', '*Bank account ··4821', 'Credit card ··9931']);
    expect([howMany(), byAccount()]).toEqual(['11', []]);
    expect(text(document.querySelector('.finance-day'))).toContain('Bank fee');
    await press(button('Credit card ··9931', row()!));
    expect(howMany()).toBe('10');
    expect(top()).not.toContain('In$');
    await press(button('All accounts', row()!));
    expect(howMany()).toBe('21');
  });

  it('keeps the choice through the months, the time switch and the lines of a chart', async () => {
    await open();
    await take(BANK, CARD);
    await press(button('Credit card ··9931', row()!));
    await press(button('Back to November 2026'));
    await press(button('3 months'));
    // October and November, because September has no lines
    expect(howMany()).toBe('18');
    await press(document.querySelector('.finance-sum button'));
    expect(text(document.querySelector('#finance-lines'))).toBe('Money out');
    await press(button('Show all lines'));
    expect(inRow()).toEqual(['All accounts', 'Bank account ··4821', '*Credit card ··9931']);
    await press(button('More'));
    // what is downloaded is what is shown
    expect([inDownload.length, inDownload.some((words) => words.includes('PAYROLL'))]).toEqual([18, false]);
  });

  it('opens from the name of an account further down, and the keyboard goes along', async () => {
    await open();
    await take(BANK, CARD);
    await press(document.querySelectorAll('.finance-by button')[1]);
    expect(inRow()).toEqual(['All accounts', 'Bank account ··4821', '*Credit card ··9931']);
    expect(nameOf(document.activeElement!)).toBe('Credit card ··9931');
  });

  it('goes back to all accounts when the chosen one is gone, or when a file for another one comes in', async () => {
    await open();
    await take(BANK, CARD);
    await press(button('Credit card ··9931', row()!));
    await choose('savings.csv', 'Date,Description,Amount\n12/05/2026,Online Transfer from CHK ...4821,300.00\n12/09/2026,Online Transfer to CHK ...4821,-50.00\n12/31/2026,INTEREST PAYMENT,0.42\n');
    await importIt();
    expect(inRow()).toEqual(['*All accounts', 'Bank account ··4821', 'Credit card ··9931', 'Savings account']);
    await press(button('Savings account', row()!));
    await press(button('More'));
    await press(button('Imports and accounts'));
    await press(button('Remove this import: savings.csv'));
    await press(button('Remove'));
    await press(button('Back to Finance'));
    expect(inRow()).toEqual(['*All accounts', 'Bank account ··4821', 'Credit card ··9931']);
  });

  it('says when an account has no line in this time', async () => {
    await open();
    await take(BANK);
    await choose('card.csv', 'Date,Description,Amount\n10/12/2026,NETFLIX.COM,15.49\n10/18/2026,AUTOPAY PAYMENT,-412.36\n10/21/2026,GREENLEAF MARKET 04,84.12\n10/22/2026,GREENLEAF MARKET 04,4.12\n');
    await importIt();
    await press(button('On to November 2026'));
    expect(byAccount()[1]).toEqual(['Credit card', 'No lines in November 2026.']);
  });
});

describe('the sum at the top', () => {
  const own = { kind: 'checking', name: 'Everyday', lastDigits: '4821' } as const;
  it('speaks of a card as a card, and of an account as an account', async () => {
    await open();
    await take(BANK, CARD);
    expect(top()).toMatch(/^In\s?\$4,338\.72\s?Out\s?\$2,525\.79\s?Left\s?\$1,812\.93/);
    expect(top()).not.toContain('Not counted');
    await press(button('Credit card ··9931', row()!));
    expect(top()).toMatch(/^Spent\s?\$689\.03\s?Paid to the card\s?\$1,034\.91/);
    expect(top()).toContain('$59.00 came back from shops and is taken off.');
    expect(top()).not.toMatch(/came in|Only your credit/);
    await press(button('Bank account ··4821', row()!));
    expect(top()).toMatch(/^In\s?\$4,338\.72\s?Out\s?\$1,836\.76/);
    expect(top()).toContain('Not counted: $1,034.91 to your credit card and $300.00 to your other account.');
  });

  it('has the same numbers for each account further down, month by month, as somebody has counted by hand', async () => {
    await open();
    await take(BANK, CARD);
    const [bank, card] = ['Bank account ··4821', 'Credit card ··9931'];
    const all = (into: string, out: string, paid: string, spent: string, ...more: string[][]) => [
      [bank, `Credit (money in)${into}`, `Debit (money out)${out}`, ...(more[0] ?? [])], [card, `Paid to the card${paid}`, `Spent${spent}`, ...(more[1] ?? [])]
    ];
    expect(byAccount()).toEqual(all('$4,338.72', '$1,836.76', '$1,034.91', '$689.03',
      ['Not counted: $1,034.91 to your credit card and $300.00 to your other account.'], ['$59.00 came back from shops and is taken off.']));
    await press(button('Back to November 2026'));
    // the $215.00 to a card that is not here count as spent
    expect(byAccount()).toEqual(all('$4,296.72', '$1,941.46', '$731.55', '$1,034.91', ['Not counted: $731.55 to your credit card.']));
    expect(top()).toMatch(/Out\s?\$2,976\.37/);
    await press(button('Back to October 2026'));
    expect(byAccount()).toEqual(all('$6,445.08', '$1,834.20', '$486.20', '$731.55', ['Not counted: $486.20 to your credit card.']));
  });

  it('opens exactly the payment to a card that is not here', async () => {
    await open();
    await take(BANK, CARD);
    await press(button('Back to November 2026'));
    await press(button('Credit card $215.00, 7% of what went out, 1 payment'));
    await press(button('Show these lines'));
    expect(text(document.querySelector('#finance-lines'))).toBe('Credit card');
    expect([...document.querySelectorAll('.finance-line')].map(text)).toEqual([expect.stringMatching(/\$215\.00/)]);
  });

  it('says what came from another own account and does not count', () => {
    const none = { back: 0, paid: 0, toCards: 0, toOwn: 0, fromOwn: 0 };
    expect(besideSentence(none, false, 1)).toBe('');
    expect(besideSentence({ ...none, fromOwn: 30000 }, false, 0)).toBe('Not counted: $300.00 from your other account.');
    expect(besideSentence({ ...none, toCards: 103491, toOwn: 30000, fromOwn: 5000 }, false, 2))
      .toBe('Not counted: $1,034.91 to your credit cards, $300.00 to your other account, and $50.00 from your other account.');
  });

  it('says what is missing when only a card was ever imported', async () => {
    await open();
    await take(CARD);
    expect(top()).toContain('Only your credit card is here, so you see what you spent.');
    await take(BANK);
    expect(top()).not.toContain('Only your credit card is here');
  });

  it('says the own name of an account wherever the account stands', async () => {
    await open();
    await take(BANK, CARD);
    saved.set(KEY, { ...now(), accounts: now().accounts.map((one) => (one.lastDigits === '4821' ? { ...one, ...own } : one)) });
    await act(async () => root.render(null));
    forgetFinance();
    await open();
    expect(inRow()[1]).toBe('Everyday ··4821');
    expect(byAccount()[0]![0]).toBe('Everyday ··4821');
  });
});

describe('our own list as a file, taken in again', () => {
  const ownNames = ['Chase checking', 'Everyday', 'Bank account ··4821'];

  it.each(ownNames)('finds the account %s again, with its name on the page or its saved one', async (name) => {
    await open();
    await take(BANK);
    const data: FinanceData = { ...now(), accounts: now().accounts.map((one) => ({ ...one, name })) };
    await act(async () => root.render(null));
    forgetFinance();
    await open(data);
    const list = linesAsCsv(data.rows, data.accounts);
    const shown = name === 'Everyday' ? 'Everyday ··4821' : 'Bank account ··4821';
    expect(list).toContain(`,${shown},`);
    // the second one is as the version before wrote it
    for (const words of [list, list.replaceAll(`,${shown},`, `,${name},`)]) {
      await choose('finance-2027-01-02.csv', words);
      expect(field('Account')?.value).toBe(data.accounts[0]!.id);
      expect(text(dialog())).toContain('All of them are already here.');
      expect(field('Kind of account')).toBeUndefined();
      await press(button('Close', dialog()));
    }
    expect(now()).toBe(data);
  });

  it('is refused with the lines of two accounts, and nothing on the device changes', async () => {
    await open();
    await take(BANK, CARD);
    const data = now();
    const before = structuredClone(data);
    const list = linesAsCsv(data.rows, data.accounts);
    // as it is written now, and as the version before wrote it
    for (const words of [list, list.replaceAll('Bank account ··4821', 'Chase checking').replaceAll('Credit card ··9931', 'Chase card')]) {
      await choose('finance-2027-01-02.csv', words);
      expect(text(document.querySelector('.finance-problem'))).toContain('This file holds the lines of 2 accounts, which would all end up in one, so restore a backup (JSON) instead: it brings everything back.');
      expect(document.querySelector('[role=dialog]')).toBeNull();
      expect(now()).toBe(data);
      expect(now()).toEqual(before);
      expect(top()).toContain('Out $2,525.79');
    }
    // the lines of one of them alone are a list as any other
    const [bank] = data.accounts;
    await choose('finance-2027-01-02.csv', linesAsCsv(data.rows.filter(({ accountId }) => accountId === bank!.id), data.accounts));
    expect(document.querySelector('.finance-problem')).toBeNull();
    expect(field('Account')?.value).toBe(bank!.id);
    expect(text(dialog())).toContain('All of them are already here.');
  });
});

describe('the kind of an account', () => {
  const OPEN = 'Date,Description,Amount\n12/21/2026,GREENLEAF MARKET 04 AUSTIN TX,84.12\n12/19/2026,TST* BLUE LANTERN NOODLES,42.03\n12/18/2026,AUTOPAY PAYMENT,-412.36\n12/12/2026,NETFLIX.COM,15.49\n';

  it('is no question for a file that says it', async () => {
    await open();
    await choose(CARD);
    expect(field('Kind of account')).toBeUndefined();
    expect(field('Name of the account')?.value).toBe('Credit card ··9931');
    await importIt();
    expect(wait('none')).toBe('Credit card ··9931, card');
  });

  it('is guessed and shown for a file that does not say it, and one press takes it', async () => {
    await open();
    await choose('export.csv', OPEN);
    expect(field('Kind of account')?.value).toBe('card');
    expect(text(dialog())).toContain('The file does not say. This is our guess from its lines.');
    await importIt();
    expect(wait('none')).toBe('Credit card, card');
  });

  it('can be another one before the import, and the name goes along until the person writes one', async () => {
    await open();
    await choose('export.csv', OPEN);
    await type(field('Kind of account'), 'checking');
    expect(field('Name of the account')?.value).toBe('Bank account');
    await type(field('Name of the account'), 'Everyday');
    await type(field('Kind of account'), 'savings');
    expect(field('Name of the account')?.value).toBe('Everyday');
    await importIt();
    expect(wait('none')).toBe('Everyday, savings');
  });

  it('can be changed later, and the way back brings all of it back', async () => {
    await open();
    await take(BANK, CARD);
    await press(button('More'));
    await press(button('Imports and accounts'));
    await type(document.querySelectorAll('.finance-account')[1]!.querySelector('select'), 'checking');
    expect(wait('none')).toBe('Bank account ··4821, checking | Bank account ··9931, checking');
    expect(text(document.querySelector('.said-words'))).toBe('Changed to bank account');
    await press(button('Undo'));
    expect(wait('none')).toBe('Bank account ··4821, checking | Credit card ··9931, card');
  });

  it('is guessed for an account from before there was a question, without saving it', async () => {
    await open();
    await choose('export.csv', OPEN);
    await importIt();
    const before: FinanceData = { ...now(), accounts: now().accounts.map((one) => ({ ...one, kind: 'other', name: 'Wells Fargo account' })) };
    await act(async () => root.render(null));
    forgetFinance();
    await open(before);
    expect(top()).toContain('Spent');
    await press(button('More'));
    await press(button('Imports and accounts'));
    expect([field('Account')?.value, field('Kind of account')?.value]).toEqual(['Wells Fargo credit card', 'card']);
    expect(text(document.querySelector('.finance-hint'))).toBe('Our guess from its lines.');
    expect(now()).toBe(before);
    await type(field('Kind of account'), 'checking');
    expect(wait('none')).toBe('Wells Fargo bank account, checking');
    expect(document.querySelector('.finance-hint')).toBeNull();
  });
});
