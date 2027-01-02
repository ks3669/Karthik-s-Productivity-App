// @vitest-environment jsdom
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIES, EMPTY_FINANCE, type FinanceData, type Guess, type Transaction } from '../../domain/finance/types';
import { beginWords } from './charts/ThisMonthSum';
import { GUESSER_VERSION } from './guess/version';

const saved = new Map<string, unknown>();
let canSave = true;
let guesses: (lines: ReadonlyArray<{ description: string }>) => Promise<Guess[]> = async (lines) => lines.map(() => ({}));

/** What was imported in this browser without an account. */
let guest: FinanceData | undefined;
vi.mock('../../core/storage/onlyHere', () => ({
  canSaveHere: () => canSave,
  readGuestCopy: async () => guest,
  takeGuestCopy: async (key: string, value: unknown) => {
    if (isFull) throw new Error('full');
    saved.set(key, value);
    guest = undefined;
  }
}));
/** The device has no room: reading goes on, saving and deleting fail. */
let isFull = false;
vi.mock('../../core/storage/localStore', async (original) => ({
  ...(await original<object>()),
  localStore: {
    get: async (key: string, fallback: unknown) => (saved.has(key) ? saved.get(key) : fallback),
    set: async (key: string, value: unknown) => { saved.set(key, value); },
    remove: async (key: string) => {
      if (isFull) throw new Error('full');
      saved.delete(key);
    }
  }
}));
let guesser: { is: string; offline?: boolean } = { is: 'ready' };
const heard = new Set<() => void>();
vi.mock('./guess', () => ({ guesserState: () => guesser, onGuesserState: (listener: () => void) => { heard.add(listener); return () => heard.delete(listener); }, guessLines: (lines: ReadonlyArray<{ description: string }>) => guesses(lines), forgetGuesser: () => {} }));
// The parts of Finance that lead to the rest of the app have tests of their own.
vi.mock('./links', () => ({ FinanceMenu: () => null, ReminderOffers: () => null, RowLinks: () => null, SeriesReminder: ({ name }: { name: string }) => <i data-reminder={name} />, useHasOffers: () => false }));

const { FinancePage } = await import('./FinancePage');
const { forgetFinance } = await import('./store');
const { setActiveUserScopeId } = await import('../../core/storage/scope');
const { Said } = await import('../../core/ui/Said');
const KEY = 'karthik_playground_finance_v1';
const SAMPLE = readFileSync('src/domain/finance/read/samples/checking-three-months.csv', 'utf8');
const LINES = SAMPLE.trim().split('\n').length - 1;

let root: Root;
let host: HTMLElement;

const settle = () => act(async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => { setTimeout(resolve); }); });
async function open(data?: FinanceData) {
  if (data) saved.set(KEY, data);
  await act(async () => root.render(<><FinancePage onShow={() => {}} /><Said /></>));
  await settle();
}
const now = () => (saved.get(KEY) ?? EMPTY_FINANCE) as FinanceData;
const text = (part: Element | null | undefined) => (part?.textContent ?? '').replace(/\s+/g, ' ').trim();
const said = () => text(document.querySelector('.said-words'));
const status = () => text(document.querySelector('.finance-goes [role=status]'));
const nameOf = (part: Element) => part.getAttribute('aria-label') ?? text(part);
const button = (name: string | RegExp, inside: ParentNode = document) =>
  [...inside.querySelectorAll('button')].find((one) => (typeof name === 'string' ? nameOf(one) === name : name.test(nameOf(one))));
async function press(part: Element | undefined | null) {
  expect(part).toBeTruthy();
  await act(async () => (part as HTMLElement).click());
  await settle();
}
async function type(field: Element | null | undefined, value: string) {
  expect(field).toBeTruthy();
  const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value);
    field!.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
}
/** Leaves a field, as a press somewhere else does. */
const leave = async (field: Element | null | undefined) => {
  await act(async () => field!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  await settle();
};
async function choose(name: string, words: string) {
  const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
  const file = { name, size: words.length, arrayBuffer: async () => new TextEncoder().encode(words).buffer };
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
}
const dialog = () => document.querySelector('[role=dialog]');
const lines = () => [...document.querySelectorAll('.finance-day .finance-line')];
const heading = () => text(document.querySelector('#finance-lines'));
const boxes = () => [...document.querySelectorAll('.finance-boxes button')];
const boxOf = (name: string) => boxes().find((box) => nameOf(box).startsWith(name));
const reading = () => text(document.querySelector('.finance-reading p'));
/** The page from top to bottom, by what each part is called. */
const order = () => [...document.querySelectorAll('.finance-month, .seg, .finance-sum, .finance-check, .finance-card, .drawer, #finance-lines')].map((part) => part.className.split(' ').at(-1) || part.id);
const field = (label: string) => {
  const own = [...document.querySelectorAll('label')].find((one) => text(one).startsWith(label));
  return own?.htmlFor ? document.getElementById(own.htmlFor) : own?.querySelector('input, select');
};

const row = (id: string, date: string, description: string, amount: number, more: Partial<Transaction> = {}): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date, description, amount, ...more });
const by = (company: string, category: Transaction['category'], who: Transaction['companyBy']): Partial<Transaction> =>
  ({ company, companyBy: who, category, categoryBy: who });
const small: FinanceData = {
  ...EMPTY_FINANCE,
  accounts: [{ id: 'a', name: 'Checking', kind: 'checking', lastDigits: '4417' }, { id: 'b', name: 'Card', kind: 'card' }],
  imports: [{ id: 'i', accountId: 'a', fileName: 'december.csv', at: 1, lines: 8, from: '2026-11-03', to: '2026-12-20', read: true, readBy: GUESSER_VERSION }],
  rows: [
    row('n1', '2026-11-03', 'SQ *CORNER CUP COFFEE AUSTIN TX', -500, by('Corner Cup Coffee', 'Restaurants', 'model')),
    row('d1', '2026-12-01', 'OAKRIDGE RENT', -145000, by('Oakridge Rent', 'Housing', 'list')),
    row('d2', '2026-12-04', 'SQ *CORNER CUP COFFEE AUSTIN TX', -450, by('Corner Cup Coffee', 'Restaurants', 'model')),
    row('d3', '2026-12-11', 'BRIGHTWATER PAYROLL', 214836, by('Brightwater', 'Income', 'rule')),
    row('d4', '2026-12-12', 'NETFLIX.COM', -1549, by('Netflix', 'Subscriptions', 'list')),
    row('d5', '2026-12-19', 'REGAL METROPOLITAN AUSTIN TX', -1800, { ...by('Regal', 'Entertainment', 'you'), accountId: 'b' }),
    row('d6', '2026-12-19', 'REGAL METROPOLITAN AUSTIN TX', -1800, { ...by('Regal', 'Entertainment', 'you'), accountId: 'b' }),
    row('d7', '2026-12-20', 'ZQX HOLDINGS 88213', -2200)
  ]
};

/** Every test begins long after the last one, or the guard against a double tap takes its first press for the second half of one. */
const clock = performance.now.bind(performance);
let later = 0;
let time: { mockRestore: () => void };

beforeEach(() => {
  later += 5000;
  time = vi.spyOn(performance, 'now').mockImplementation(() => clock() + later);
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  saved.clear();
  window.localStorage.clear();
  forgetFinance();
  canSave = true;
  isFull = false;
  guest = undefined;
  setActiveUserScopeId(null);
  guesser = { is: 'ready' };
  guesses = async (all) => all.map(() => ({}));
  host = document.createElement('div');
  host.id = 'root';
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  time.mockRestore();
  vi.unstubAllGlobals();
});

describe('the empty page', () => {
  it('says what this is, offers one button, and says where statements stay', async () => {
    await open();
    expect(host.textContent).toContain('See where your money goes.');
    expect(host.textContent).toContain('Your statements stay on this device. They are never uploaded.');
    expect(document.querySelectorAll('.btn-primary')).toHaveLength(1);
    expect(document.querySelector('.finance-sum')).toBeNull();
  });
});

describe('taking in a file', () => {
  it('says what was found, saves nothing before the yes, and then shows the newest month', async () => {
    await open();
    await choose('checking.csv', SAMPLE);
    expect(text(dialog())).toContain(`${LINES} lines from Oct 1 to Dec 31, 2026.`);
    expect(text(dialog())).toContain('Stays in this browser. Not saved to your account.');
    expect(now().rows).toHaveLength(0);
    await type(field('Name of the account'), 'Everyday');
    await press(button(`Import ${LINES} lines`));
    expect(dialog()).toBeNull();
    expect(now().rows).toHaveLength(LINES);
    expect(now().accounts.map(({ name }) => name)).toEqual(['Everyday']);
    expect(said()).toBe(`Imported ${LINES} lines`);
    expect(document.querySelector<HTMLSelectElement>('.finance-month select')?.value).toBe('2026-12');
    // The way back takes out the lines and the account that came with them.
    await press(button('Undo'));
    expect(now()).toMatchObject({ rows: [], accounts: [], imports: [] });
  });

  it('leaves the keyboard on its button while a file is read', async () => {
    await open();
    const start = document.querySelector<HTMLButtonElement>('.finance-empty button')!;
    start.focus();
    let arrive = () => {};
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    const words = new Promise<ArrayBuffer>((resolve) => { arrive = () => resolve(new TextEncoder().encode(SAMPLE).buffer as ArrayBuffer); });
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'a.csv', size: 9, arrayBuffer: () => words }] });
    const chooser = vi.spyOn(input, 'click');
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    expect(text(start)).toBe('Reading the file…');
    expect(start.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(start);
    await press(start);
    expect(chooser).not.toHaveBeenCalled();
    await act(async () => arrive());
    await settle();
    expect(dialog()).not.toBeNull();
  });

  it('knows a file that is already here', async () => {
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    await choose('checking again.csv', SAMPLE);
    expect(text(dialog())).toContain('All of them are already here.');
    expect(button(/^Import \d/)).toBeUndefined();
    // For a new account every line is new.
    await type(field('Account'), 'new');
    expect(button(`Import ${LINES} lines`)).toBeTruthy();
    await press(button('Cancel'));
    expect(now().rows).toHaveLength(LINES);
  });

  it('takes a file that is dropped on the page, and leaves dragged words alone', async () => {
    await open();
    const drag = async (name: string, data: object) => {
      const event = Object.assign(new Event(name, { bubbles: true, cancelable: true }), { dataTransfer: data });
      await act(async () => void document.body.dispatchEvent(event));
      await settle();
      return event;
    };
    expect((await drag('dragover', { types: ['text/plain'], files: [] })).defaultPrevented).toBe(false);
    const file = { name: 'checking.csv', size: SAMPLE.length, arrayBuffer: async () => new TextEncoder().encode(SAMPLE).buffer };
    const data = { types: ['Files'], files: [file], items: [{ kind: 'file' }] };
    await drag('dragenter', data);
    await drag('dragover', data);
    expect(text(document.querySelector('.finance-drop'))).toBe('Let go to read this file on your device');
    // Without this the browser would leave the app and show the file.
    expect((await drag('drop', data)).defaultPrevented).toBe(true);
    expect(document.querySelector('.finance-drop')).toBeNull();
    expect(text(dialog())).toContain(`${LINES} lines from Oct 1 to Dec 31, 2026.`);
  });

  it('shows the words of a problem and changes nothing', async () => {
    await open(small);
    await choose('photo.csv', 'this is no statement');
    expect(text(document.querySelector('[role=alert]')).length).toBeGreaterThan(20);
    expect(dialog()).toBeNull();
    await choose('empty.csv', '');
    expect(text(document.querySelector('[role=alert]'))).toContain('This file is empty.');
    expect(now()).toBe(small);
  });

  it('keeps nothing half when the device cannot save', async () => {
    await open();
    await choose('checking.csv', SAMPLE);
    canSave = false;
    await press(button(`Import ${LINES} lines`));
    expect(text(dialog()?.querySelector('[role=alert]'))).toBe('Could not be saved on this device. Nothing was changed.');
    expect(said()).toBe('');
    expect(saved.size).toBe(0);
    // The window can still be used, and says nothing old while it tries again.
    expect(document.activeElement).not.toBe(document.body);
    canSave = true;
    await press(button(`Import ${LINES} lines`));
    expect(dialog()).toBeNull();
    expect(said()).toBe(`Imported ${LINES} lines`);
  });

  it('reads the companies afterwards, says so meanwhile, and does it once', async () => {
    let finish = () => {};
    const asked: number[] = [];
    guesses = (all) => new Promise((resolve) => {
      asked.push(all.length);
      finish = () => resolve(all.map(() => ({ company: 'Shop', companyBy: 'model', category: 'Shopping', categoryBy: 'model' })));
    });
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    expect(status()).toBe(`Reading ${LINES} lines on this device…`);
    expect(lines().length).toBeGreaterThan(0);
    await act(async () => finish());
    await settle();
    expect(status()).toBe('All lines are read.');
    expect(now().rows.every(({ company }) => company === 'Shop')).toBe(true);
    expect(asked).toEqual([LINES]);
  });

  it('says it when the companies cannot be read, and the lines stay', async () => {
    guesses = async () => { throw new Error('no file'); };
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    expect(status()).toBe('Companies and categories could not be read.');
    expect(now().rows).toHaveLength(LINES);
    // What was saved can still be taken back, and then nothing is missing any more.
    expect(said()).toBe(`Imported ${LINES} lines`);
    await press(button('Undo'));
    expect(now().rows).toEqual([]);
    expect(button('Try again')).toBeUndefined();
  });

  it('says that the model is loading only when that takes a while', async () => {
    let finish = () => {};
    guesser = { is: 'loading' };
    guesses = (all) => new Promise((resolve) => { finish = () => resolve(all.map(() => ({}))); });
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    expect(status()).toBe(`Reading ${LINES} lines on this device…`);
    await act(async () => new Promise((resolve) => { setTimeout(resolve, 520); }));
    expect(status()).toBe('Loading our model onto this device…');
    guesser = { is: 'ready' };
    await act(async () => heard.forEach((listener) => listener()));
    expect(status()).toBe(`Reading ${LINES} lines on this device…`);
    await act(async () => finish());
    await settle();
    expect(status()).toBe('All lines are read.');
  });

  it('reads the lines after all when somebody asks again', async () => {
    guesser = { is: 'failed', offline: true };
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    expect(status()).toBe('No internet. Companies and categories are still missing.');
    guesser = { is: 'ready' };
    guesses = async (all) => all.map(() => ({ company: 'Shop', companyBy: 'model' }));
    await press(button('Try again'));
    expect(status()).toBe('All lines are read.');
    expect(button('Try again')).toBeUndefined();
    expect(now().rows.every(({ company }) => company === 'Shop')).toBe(true);
  });

  it('keeps what the bank itself said when the models did not come, and tries again when Finance is opened again', async () => {
    let asked = 0;
    guesser = { is: 'failed', offline: true };
    guesses = async (all) => {
      asked += 1;
      return all.map(() => ({ category: 'Income', categoryBy: 'rule' }));
    };
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    expect(status()).toBe('No internet. Companies and categories are still missing.');
    expect(now().rows.every(({ category }) => category === 'Income')).toBe(true);
    expect(asked).toBe(1);
    guesser = { is: 'ready' };
    await act(async () => root.render(null));
    await open();
    expect(asked).toBe(2);
    await act(async () => root.render(null));
    await open();
    expect(asked).toBe(2);
  });

  it('asks before a backup takes the place of what is here', async () => {
    await open(small);
    const backup = JSON.stringify({ ...small, rows: small.rows.slice(0, 2) });
    await choose('finance-backup.json', backup);
    const question = document.querySelector('[aria-label="Restore a backup"]');
    expect(text(question)).toContain('This backup has 2 lines');
    expect(text(question)).toContain('It replaces the 8 lines');
    await press(button('Cancel'));
    expect(now()).toBe(small);
    await choose('finance-backup.json', backup);
    await press(button('Replace'));
    expect(now().rows).toHaveLength(2);
    await press(button('Undo'));
    expect(now().rows).toHaveLength(8);
  });
});

describe('a page that stays still while the models read', () => {
  const READ = { company: 'Harbor Outfitters', companyBy: 'model', category: 'Personal Care & Fitness', categoryBy: 'model' } as const;
  /** What stands on the page, and what keeps a place for what is still to come. */
  const places = () => ({
    look: text(document.querySelector('.finance-found')),
    stars: text(document.querySelector('.finance-guessed')),
    parts: order()
  });

  it('has a place for everything that is still to come, and opens what was found only after a press', async () => {
    let finish = () => {};
    guesses = (all) => new Promise((resolve) => { finish = () => resolve(all.map(() => READ)); });
    const twice = ['a', 'b'].map((id) => row(id, '2026-12-19', 'HARBOR OUTFITTERS AUSTIN TX', -4820));
    await open({ ...small, imports: [{ ...small.imports[0]!, read: undefined }], rows: [...small.rows, ...twice] });
    const before = places();
    expect(status()).toBe('Reading 10 lines on this device…');
    expect(before.look).toBe('To look at when all lines are read');
    expect(before.stars).toBe('The stars mark what our model guessed. Open a line to change it.');
    await act(async () => finish());
    await settle();
    expect(status()).toBe('All lines are read.');
    expect(places()).toEqual({ ...before, look: 'To look at Show what was found' });
    expect(document.querySelector('.finance-check')).toBeNull();
    const show = button('Show what was found')!;
    show.focus();
    await press(show);
    expect(document.querySelectorAll('.finance-check').length).toBeGreaterThan(0);
    expect(document.activeElement?.closest('.finance-check')).not.toBeNull();
  });

  it('is the usual page again when another time is chosen', async () => {
    await open({ ...small, imports: [{ ...small.imports[0]!, read: undefined }] });
    expect(status()).toBe('All lines are read.');
    expect(places().look).toBe('To look at nothing was found');
    expect(document.querySelector('.finance-held')).not.toBeNull();
    await press(button('Back to November 2026'));
    expect(status()).toBe('');
    expect(document.querySelector('.finance-held')).toBeNull();
    expect(document.querySelector('.finance-found')).toBeNull();
  });

  it('is never held when nothing is read', async () => {
    await open(small);
    expect(document.querySelector('.finance-held')).toBeNull();
  });
});

describe('the time that the page shows', () => {
  const numbers = () => [...document.querySelectorAll('.finance-sum .finance-number')].map(text);

  it('writes in, out and left, and says in one sentence what they mean', async () => {
    await open(small);
    expect(numbers()).toEqual(['$2,148.36', '$1,527.99', '$620.37']);
    expect(text(document.querySelector('.finance-sum > p'))).toBe('Of every $100 that came in, $71 went out.');
    expect(document.querySelectorAll('.finance-sum svg')).toHaveLength(0);
    await press(button(/^Out/));
    expect(heading()).toBe('Money out');
    expect(text(document.querySelector('.finance-head [role=status]'))).toBe('6 lines, $1,527.99');
  });

  it('says where the lines begin when the time is much longer than they are, and not for a few quiet days', async () => {
    const year = { from: '2026-01-01' };
    expect(beginWords('2026-10-01', year)).toBe('Your lines begin on Oct 1, 2026.');
    expect(beginWords('2026-01-09', year)).toBe('Your lines begin on Jan 9, 2026.');
    expect(beginWords('2026-01-08', year)).toBe('');
    expect(beginWords(undefined, year)).toBe('');
    await open(small);
    await press(button('Year'));
    expect(text(document.querySelector('.finance-sum > p'))).toMatch(/^Of every \$100 that came in, \$\d+ went out\. Your lines begin on \w+ \d+, 2026\.$/);
  });

  it('leaves the cents out of all three numbers where they have no room', async () => {
    const wide = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, 0, this.parentElement?.matches('.finance-sum-room') ? 290 : 280, 20);
    });
    await open(small);
    wide.mockRestore();
    expect(numbers()).toEqual(['$2,148', '$1,528', '$620']);
    expect(text(document.querySelector('.finance-sum > p'))).toBe('Of every $100 that came in, $71 went out.');
  });

  it('has the sum first, then the card, what comes back, and all lines last', async () => {
    await open(small);
    expect(order()).toEqual(['finance-month', 'seg', 'finance-sum', 'finance-card', 'seg', 'drawer', 'finance-lines']);
    expect(document.querySelectorAll('.finance-card')).toHaveLength(1);
    const last = [...document.querySelectorAll('.finance section')].at(-1);
    expect(last?.getAttribute('aria-labelledby')).toBe('finance-lines');
  });

  it('shows more months for everything at once, and remembers that on this device only', async () => {
    await open(small);
    await press(button('3 months'));
    expect(text(document.querySelector('.finance-month option:checked'))).toBe('Oct to Dec 2026');
    expect(numbers()).toEqual(['$2,148.36', '$1,532.99', '$615.37']);
    expect(lines()).toHaveLength(8);
    expect(nameOf(boxOf('Restaurants')!)).toContain('$9.50');
    expect(now()).toBe(small);
    await press(button('Back to Sep to Nov 2026'));
    expect(numbers()).toEqual(['$0.00', '$5.00', '-$5.00']);
    expect(text(document.querySelector('.finance-sum > p'))).toBe('Nothing came in. Your lines begin on Nov 3, 2026.');
    await act(async () => root.render(null));
    await open();
    expect(button('3 months')?.getAttribute('aria-pressed')).toBe('true');
    expect(text(document.querySelector('.finance-month option:checked'))).toBe('Oct to Dec 2026');
  });

  it('goes from month to month, and only to those with lines', async () => {
    await open(small);
    expect(button('No later month')?.getAttribute('aria-disabled')).toBe('true');
    await press(button('No later month'));
    expect(heading()).toBe('All lines');
    expect(lines()).toHaveLength(7);
    await press(button('Back to November 2026'));
    expect(lines()).toHaveLength(1);
    expect(button('No earlier month')?.getAttribute('aria-disabled')).toBe('true');
    await type(document.querySelector('.finance-month select'), '2026-12');
    expect(lines()).toHaveLength(7);
  });

  it('gives stars to what a model said, and to nothing else', async () => {
    await open(small);
    const starred = lines().filter((line) => line.querySelector('.ai-stars'));
    expect(starred.map((line) => text(line.querySelector('.row-title')))).toEqual(['Corner Cup Coffee']);
    expect(text(starred[0]?.querySelector('.ai'))).toBe('Restaurants');
    expect(document.querySelectorAll('.ai-stars')).toHaveLength(1);
  });

  it('says once what the stars mean, and only where there are some', async () => {
    const words = 'The stars mark what our model guessed. Open a line to change it.';
    await open({ ...small, rows: small.rows.map((one) => ({ ...one, companyBy: 'model', categoryBy: 'model' })) });
    expect(text(document.querySelector('.finance')).split(words)).toHaveLength(2);
    await press(lines()[1]);
    expect(text(document.querySelector('.finance')).split(words)).toHaveLength(2);
    await type(document.querySelector('.finance-choice > select[aria-label=Category]'), 'none');
    expect(text(document.querySelector('.finance'))).not.toContain(words);
  });

  it('marks money that came in, and says nothing where nobody knows the company', async () => {
    await open(small);
    const pay = lines().find((line) => text(line).startsWith('Brightwater'));
    expect(text(pay?.querySelector('.finance-number'))).toBe('+$2,148.36');
    const riddle = lines()[0]!;
    expect(text(riddle)).toMatch(/^Zqx Holdings.*\$22\.00$/i);
    expect(riddle.querySelector('.tag')).toBeNull();
  });
});

describe('what a chart or a filter shows', () => {
  it('leads from a box to its lines and back', async () => {
    // As wide as the card is on a computer.
    const wide = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(702);
    await open(small);
    await press(boxOf('Entertainment'));
    expect(heading()).toBe('All lines');
    expect(reading()).toBe('Entertainment $36.00 2% of what went out, 2 payments');
    await press(button('Show these lines'));
    expect(heading()).toBe('Entertainment');
    expect(lines()).toHaveLength(2);
    expect(document.activeElement?.id).toBe('finance-lines');
    expect(text(document.querySelector('.finance-head [role=status]'))).toBe('2 lines, $36.00');
    await press(button('Show all lines'));
    expect(heading()).toBe('All lines');
    expect(lines()).toHaveLength(7);
    wide.mockRestore();
  });

  it('leads from every box to lines that add up to it', async () => {
    await open(small);
    expect(boxes().length).toBeGreaterThan(3);
    for (const at of boxes().keys()) {
      await press(boxes()[at]);
      const amount = reading().match(/\$[\d,.]+/)![0];
      await press(button('Show these lines'));
      expect(text(document.querySelector('.finance-head [role=status]'))).toContain(amount);
      await press(button('Show all lines'));
    }
  });

  it('shows another chart after a press on its name, and has it again the next time', async () => {
    await open(small);
    await press(button('Chart: Where it went'));
    const names = [...document.querySelectorAll<HTMLElement>('[role=option]')];
    expect(names.map(text)).toEqual(['Where it went', 'In and out', 'Over time', 'Money flow', 'Day by day']);
    await press(names[3]);
    expect(document.querySelector('[role=listbox]')).toBeNull();
    expect(text(document.querySelector('#finance-chart'))).toBe('Money flow');
    expect(boxes()).toHaveLength(0);
    await act(async () => root.render(null));
    await open();
    expect(text(document.querySelector('#finance-chart'))).toBe('Money flow');
    expect(now()).toBe(small);
  });

  it('finds by words and by category, and leaves the account to the row at the top', async () => {
    await open(small);
    await type(document.querySelector('input[type=search]'), 'netflix');
    expect(lines()).toHaveLength(1);
    await press(button('Show all lines'));
    await type(document.querySelector('.finance-choice > select[aria-label=Category]'), 'Housing');
    expect(lines()).toHaveLength(1);
    await type(document.querySelector('input[type=search]'), 'netflix');
    expect(host.textContent).toContain('No line fits.');
    expect([...document.querySelectorAll('.finance-tools select')].map((one) => one.getAttribute('aria-label'))).toEqual(['Category']);
  });
});

describe('the colour of a category', () => {
  const dots = (part: Element | null | undefined) => [...(part?.querySelectorAll('.dot') ?? [])].map((dot) => `${dot.getAttribute('data-hue')} ${dot.getAttribute('data-step')}`);
  const lineOf = (name: string) => lines().find((line) => text(line).startsWith(name));

  it('stands as a dot in front of the category of a line, and a line without one has no dot', async () => {
    await open({ ...small, rows: [...small.rows, row('x1', '2026-12-03', 'ZQX', -100)] });
    expect(dots(lineOf('Corner Cup'))).toEqual(['orange 2']);
    expect(dots(lineOf('Netflix'))).toEqual(['purple 2']);
    expect(dots(lineOf('Zqx') ?? lineOf('ZQX'))).toEqual([]);
  });

  it('stands in front of the heading when all lines below have that category', async () => {
    await open(small);
    const head = () => document.querySelector('#finance-lines');
    expect(dots(head())).toEqual([]);
    await type(document.querySelector('.finance-choice > select[aria-label=Category]'), 'Housing');
    expect([heading(), dots(head())]).toEqual(['Housing', ['green 0']]);
    await press(button('Show all lines'));
    await press(boxes().find((one) => one.getAttribute('aria-label')!.startsWith('Housing')));
    await press(button('Show these lines'));
    expect([heading(), dots(head())]).toEqual(['Housing', ['green 0']]);
    await type(document.querySelector('input[type=search]'), 'x');
    await press(button('Show all lines'));
    await press(document.querySelector<HTMLElement>('.finance-sum button'));
    expect(dots(head())).toEqual([]);
  });
});

describe('an opened line', () => {
  const openCoffee = async () => {
    await open(small);
    await press(lines().find((line) => text(line).startsWith('Corner Cup')));
  };

  it('has the words of the bank, the account, and how often it was there', async () => {
    await openCoffee();
    const more = text(document.querySelector('.finance-more'));
    expect(more).toContain('SQ *CORNER CUP COFFEE AUSTIN TX');
    expect(more).toContain('Bank account ··4417');
    await press(button('2 times, $9.50 in all'));
    expect(heading()).toBe('Corner Cup Coffee in 2026');
    expect(lines()).toHaveLength(2);
  });

  it('learns another category for every line of the merchant, and takes it back', async () => {
    await openCoffee();
    await type(field('Category'), 'Entertainment');
    const coffee = () => now().rows.filter(({ description }) => description.includes('CORNER CUP'));
    expect(coffee().map(({ category }) => category)).toEqual(['Entertainment', 'Entertainment']);
    expect(coffee().every(({ categoryBy }) => categoryBy !== 'model')).toBe(true);
    expect(now().rules).toHaveLength(1);
    expect(said()).toBe('Entertainment, also for 1 other line');
    await press(button('Undo'));
    expect(coffee().map(({ category }) => category)).toEqual(['Restaurants', 'Restaurants']);
    expect(now().rules).toEqual([]);
  });

  it('can be called Immigration, which stands beside the other offices in the menu', async () => {
    await openCoffee();
    const options = [...(field('Category') as HTMLSelectElement).options].map(({ value }) => value);
    expect([...options].sort()).toEqual([...CATEGORIES].sort());
    expect(options[options.indexOf('Government & Taxes') + 1]).toBe('Immigration');
    await type(field('Category'), 'Immigration');
    const line = lines().find((one) => text(one).startsWith('Corner Cup'))!;
    expect(text(line)).toContain('Immigration');
    expect(line.querySelector('.dot')?.getAttribute('data-hue')).toBe('red');
    expect(boxes().map((one) => one.getAttribute('aria-label')).join()).toContain('Immigration $4.50');
  });

  it('saves a name and a note when somebody is done with the field', async () => {
    await openCoffee();
    const [company, note] = [field('Company'), field('Your note')];
    await type(company, 'Corner Cup');
    expect(now().rows.find(({ id }) => id === 'd2')?.company).toBe('Corner Cup Coffee');
    await leave(company);
    expect(now().rows.find(({ id }) => id === 'd2')).toMatchObject({ company: 'Corner Cup', companyBy: 'you' });
    await type(note, 'with Ann');
    await leave(note);
    expect(now().rows.find(({ id }) => id === 'd2')?.note).toBe('with Ann');
  });

  it('lets a wrong name from the list be put right once, also for the lines of the next file', async () => {
    const wrong = by('Valley Electric', 'Bills & Utilities', 'list');
    const bill = (id: string, date: string) => row(id, date, 'CEDAR VALLEY ELECTRIC BILL PMT PPD ID: 0000024680', -11820, wrong);
    guesses = async (all) => all.map(({ description }) => (description.includes('CEDAR VALLEY') ? { company: 'Valley Electric', companyBy: 'list' } : {}));
    await open({ ...small, rows: [bill('p1', '2025-04-21'), bill('p2', '2025-05-21')] });
    await press(lines()[0]);
    await type(field('Company'), 'Cedar Valley Electric');
    await leave(field('Company'));
    expect(now().rows.map(({ company }) => company)).toEqual(['Cedar Valley Electric', 'Cedar Valley Electric']);
    expect(said()).toBe('Cedar Valley Electric, also for 1 other line');

    await choose('chase.csv', SAMPLE);
    await press(button(/^Import [\d,]+ lines$/));
    const bills = now().rows.filter(({ description }) => description.includes('CEDAR VALLEY'));
    expect(bills.length).toBeGreaterThan(2);
    expect(new Set(bills.map(({ company }) => company))).toEqual(new Set(['Cedar Valley Electric']));
  });

  it('takes a wrong name out of this line, so that the words of the bank stand there again', async () => {
    await openCoffee();
    await type(field('Company'), '  ');
    await leave(field('Company'));
    const line = now().rows.find(({ id }) => id === 'd2');
    expect(line?.company).toBeUndefined();
    expect(line?.companyBy).toBe('you');
    expect(now().rows.find(({ id }) => id === 'n1')?.company).toBe('Corner Cup Coffee');
    expect(said()).toBe('Company taken out');
  });

  it('saves what was typed when the page goes away in the middle', async () => {
    await openCoffee();
    await type(field('Your note'), 'half a thought');
    await act(async () => root.render(null));
    await settle();
    expect(now().rows.find(({ id }) => id === 'd2')?.note).toBe('half a thought');
  });
});

describe('things to look at', () => {
  it('says nothing about two small tickets for the same film', async () => {
    await open(small);
    expect(document.querySelector('.finance-check')).toBeNull();
  });

  it('shows a payment that looks taken twice, without stars, until somebody says it is fine', async () => {
    await open({ ...small, rows: small.rows.map((one) => (one.company === 'Regal' ? { ...one, amount: -4820 } : one)) });
    const look = document.querySelector('.finance-check');
    expect(text(look)).toContain('Regal, twice $48.20');
    expect(look?.querySelector('.ai')).toBeNull();
    await press(look?.querySelector('.finance-line'));
    expect(lines()).toHaveLength(2);
    await press(button(/^This is fine: Regal/));
    expect(document.querySelector('.finance-check')).toBeNull();
    expect(now().rows.filter(({ fine }) => fine?.includes('duplicate')).map(({ id }) => id)).toEqual(['d5', 'd6']);
    await press(button('Undo'));
    expect(document.querySelector('.finance-check')).not.toBeNull();
  });

  /** Half a year of one account: in December each of the four new flags has a reason. */
  const counted = (): FinanceData => {
    const each = (id: string, day: string, description: string, amounts: number[], more: Partial<Transaction>) =>
      amounts.map((amount, at) => row(`${id}${at + 1}`, `2026-${String(13 - amounts.length + at).padStart(2, '0')}-${day}`, description, amount, more));
    return {
      ...small,
      rows: [
        row('first', '2026-07-01', 'H-E-B #388 AUSTIN TX', -5066, by('H-E-B', 'Groceries', 'list')),
        ...each('n', '12', 'NETFLIX.COM', [-1549, -1549, -1549, -1799], by('Netflix', 'Subscriptions', 'list')),
        ...each('c', '14', 'CLOUD NINE STORAGE', [-99, -999], by('Cloud Nine Storage', 'Subscriptions', 'list')),
        ...each('g', '05', 'IRONWOOD FITNESS CLUB MEMBERSHIP', [-3499, -3499], by('Ironwood Fitness', 'Personal Care & Fitness', 'list')),
        ...each('f', '30', 'MONTHLY SERVICE FEE', [-1200, -1200, -1200], { category: 'Fees & Interest', categoryBy: 'list' })
      ].sort((a, b) => (a.date < b.date ? -1 : 1))
    };
  };
  const looked = () => [...document.querySelectorAll('.finance-check')].map((one) => text(one.querySelector('.row-words')));
  const PRICE = 'Netflix, now $17.99 It was $15.49 until November. That is $30.00 more a year';
  const FULL = 'Cloud Nine Storage, now $9.99 It began at $0.99 on Nov 14. The full price came on Dec 14';
  const NEW = 'Ironwood Fitness, new $34.99 every month since Nov 5. It has come twice so far';
  const FEES = 'Bank fees, $36.00 in three months A monthly service fee of $12.00, three times';

  it('shows a new price, a full price, a new charge and the fees, three of them at first', async () => {
    await open(counted());
    expect(looked()).toEqual([PRICE, FULL, NEW]);
    await press(button('Show all 4'));
    expect(looked()).toEqual([PRICE, FULL, NEW, FEES]);
    expect(document.querySelector('.finance-check .ai')).toBeNull();
    // each of them leads to all of its lines, whatever month they are from
    await press([...document.querySelectorAll('.finance-check .finance-line')].at(-1));
    expect([heading(), lines().length]).toEqual(['Bank fees', 3]);
  });

  it('keeps each of them away for good once it is fine, and brings it back with Undo', async () => {
    await open(counted());
    const marks = () => now().rows.flatMap(({ id, fine }) => (fine ? [`${id} ${fine.join()}`] : []));
    for (const [name, left, saved] of [
      [/^This is fine: Netflix/, [FULL, NEW, FEES], ['n4 price']],
      [/^This is fine: Cloud Nine/, [NEW, FEES], ['n4 price', 'c2 price']],
      [/^This is fine: Ironwood/, [FEES], ['g1 new', 'g2 new', 'n4 price', 'c2 price']]
    ] as const) {
      await press(button(name));
      expect(looked()).toEqual(left);
      expect(marks().sort()).toEqual([...saved].sort());
    }
    await press(button(/^This is fine: Bank fees/));
    expect(said()).toBe('Bank fees are fine');
    expect(document.querySelector('.finance-found')).toBeNull();
    await press(button('Undo'));
    expect(looked()).toEqual([FEES]);
  });

  it('shows them in the month they belong to, and only what the chosen account has', async () => {
    const data = counted();
    const isMoved = ({ id }: Transaction) => id.startsWith('n') || id.startsWith('first');
    await open({ ...data, rows: [...data.rows.map((one) => (isMoved(one) ? { ...one, accountId: 'b' } : one)), row('start', '2026-07-02', 'H-E-B #388 AUSTIN TX', -4000)] });
    expect(looked()).toHaveLength(3);
    await press(button('Back to November 2026'));
    expect(looked()).toEqual([]);
    await press(button('On to December 2026'));
    await press(button('Credit card', document.querySelector('.finance-which')!));
    expect(looked()).toEqual([PRICE]);
  });
});

describe('what comes back', () => {
  it('names each charge of the month, leads to its lines, and has a place for its reminder', async () => {
    const months = ['08', '09', '10', '11', '12'];
    const rows = months.map((month) => row(month, `2026-${month}-12`, 'NETFLIX.COM', -1549, by('Netflix', 'Subscriptions', 'list')));
    await open({ ...small, rows });
    expect(document.querySelector('.finance-costs')).toBeNull();
    await press(button('Repeating charges in December'));
    const costs = [...document.querySelectorAll('.finance-costs li')];
    expect(costs.map((cost) => text(cost.querySelector('button')))).toEqual(['Netflix taken Dec 12 $15.49']);
    expect(costs[0]?.querySelector('[data-reminder=Netflix]')).not.toBeNull();
    await press(costs[0]?.querySelector('button'));
    expect(heading()).toBe('Netflix');
    expect(lines()).toHaveLength(5);
  });
});

describe('imports and accounts', () => {
  it('takes one import out again, after a question', async () => {
    await open(small);
    await press(button('More'));
    await press(button('Imports and accounts'));
    expect(host.textContent).toContain('8 lines from Nov 3 to Dec 20, 2026');
    await press(button('Remove this import: december.csv'));
    expect(now()).toBe(small);
    await press(button('Remove'));
    expect(now().rows).toHaveLength(0);
    // The account of the file goes with it. The other one never had this file and stays.
    expect(now().accounts.map(({ id }) => id)).toEqual(['b']);
    expect(said()).toBe('Removed 8 lines');
    await press(button('Undo'));
    expect(now().rows).toHaveLength(8);
    expect(now().accounts.map(({ id }) => id)).toContain('a');
  });

  it('leaves the lines that another file also has, says so, and counts only what went', async () => {
    const later = { id: 'j', accountId: 'a', fileName: 'winter.csv', at: 2, lines: 1, from: '2026-12-01', to: '2026-12-31', read: true, readBy: GUESSER_VERSION };
    const both: FinanceData = {
      ...small,
      imports: [...small.imports, later],
      rows: [...small.rows.map((one) => (one.id === 'd1' ? { ...one, note: 'for the flat', alsoIn: ['j'] } : one)), row('own', '2026-12-30', 'ONLY IN WINTER', -100, { importId: 'j' })]
    };
    await open(both);
    await press(button('More'));
    await press(button('Imports and accounts'));
    await press(button('Remove this import: december.csv'));
    expect(text(document.querySelector('.finance-answers span'))).toBe('Remove its lines and what you wrote about them? Lines that another file also has stay.');
    await press(button('Remove'));
    expect(now().rows.map(({ id, importId, note }) => [id, importId, note])).toEqual([['d1', 'j', 'for the flat'], ['own', 'j', undefined]]);
    expect(said()).toBe('Removed 7 lines');
    expect(host.textContent).toContain('2 lines from Dec 1 to Dec 31, 2026');
    // Now no other file has them, so the question does not say it any more.
    await press(button('Remove this import: winter.csv'));
    expect(text(document.querySelector('.finance-answers span'))).toBe('Remove its lines and what you wrote about them?');
    await press(button('Undo'));
    expect(now().rows.map(({ id }) => id).sort()).toEqual(both.rows.map(({ id }) => id).sort());
    expect(now().rows.find(({ id }) => id === 'd1')).toEqual(both.rows.find(({ id }) => id === 'd1'));
    expect(now().imports).toEqual(expect.arrayContaining(both.imports));
  });

  it('gives an account another name', async () => {
    await open(small);
    await press(button('More'));
    await press(button('Imports and accounts'));
    await type(field('Account ··4417'), 'Everyday');
    await leave(field('Account ··4417'));
    expect(now().accounts[0]?.name).toBe('Everyday');
  });
});

describe('the keyboard goes on when the pressed button is gone', () => {
  const at = () => nameOf(document.activeElement!);
  /** As a key does it: the button has the keyboard when it is pressed. */
  const key = async (name: string | RegExp) => {
    const one = button(name);
    one?.focus();
    expect(document.activeElement).toBe(one);
    await press(one);
  };

  it('through the question before an import is removed, to the next file and to the words that none is left', async () => {
    const second = { ...small.imports[0]!, id: 'j', accountId: 'b', fileName: 'card.csv', at: 2 };
    await open({ ...small, imports: [...small.imports, second], rows: small.rows.map((one) => (one.accountId === 'b' ? { ...one, importId: 'j' } : one)) });
    await press(button('More'));
    await press(button('Imports and accounts'));
    await key('Remove this import: december.csv');
    expect(at()).toBe('Keep');
    await key('Keep');
    expect(at()).toBe('Remove this import: december.csv');
    await key('Remove this import: december.csv');
    await key('Remove');
    expect(at()).toBe('Remove this import: card.csv');
    await key('Remove this import: card.csv');
    await key('Remove');
    expect(at()).toBe('Imports and accounts');
    expect(text(document.activeElement)).toBe('No statement was imported yet.');
  });

  it('stays on the question when the import could not be removed', async () => {
    await open(small);
    await press(button('More'));
    await press(button('Imports and accounts'));
    await key('Remove this import: december.csv');
    canSave = false;
    await key('Remove');
    expect(at()).toBe('Remove');
    expect(said()).toBe('Could not be saved on this device. Nothing was changed.');
    expect(now()).toBe(small);
  });

  it('from a payment that is fine to the next one, and then to what comes below', async () => {
    const twice = (id: string, name: string, date: string) => [1, 2].map((n) => row(id + n, date, `${name} AUSTIN TX`, -4820, by(name, 'Shopping', 'list')));
    await open({ ...small, rows: [...twice('x', 'Harbor Outfitters', '2026-12-19'), ...twice('y', 'Lakewood Books', '2026-12-11')] });
    expect(document.querySelectorAll('.finance-check')).toHaveLength(2);
    await key(/^This is fine: /);
    expect(at()).toMatch(/^This is fine: /);
    await key(/^This is fine: /);
    expect(document.activeElement?.className).toBe('finance-card');
  });

  it('to the first line that was not there before, and back to the heading', async () => {
    const many = Array.from({ length: 60 }, (_, n) => row(`m${n}`, `2026-12-${String(28 - Math.floor(n / 10)).padStart(2, '0')}`, `SHOP ${'ABCDEFGHIJ'[n % 10]}`, -100 - n));
    await open({ ...small, rows: many });
    expect(lines()).toHaveLength(30);
    await key('Show all 60 lines');
    expect(lines()).toHaveLength(60);
    expect(document.activeElement).toBe(lines()[30]);
    await type(document.querySelector('.finance-choice > select[aria-label=Category]'), 'none');
    await key('Show all lines');
    expect(at()).toBe('All lines');
  });

  it('to the question about a backup, which is read out, and away from it again', async () => {
    await open(small);
    await choose('finance.json', JSON.stringify(small));
    const question = document.activeElement!;
    expect(nameOf(question)).toBe('Restore a backup');
    expect(text(document.getElementById(question.getAttribute('aria-describedby')!))).toMatch(/^This backup has 8 lines .* It replaces the 8 lines that are here now/);
    canSave = false;
    await key('Replace');
    expect(text(document.querySelector('.finance-restore [role=alert]'))).toBe('Could not be saved on this device. Nothing was changed.');
    expect(at()).toBe('Replace');
    await key('Cancel');
    expect(at()).toBe('Finance');
  });
});

describe('what cannot be saved', () => {
  it('stays in the field, and leaving the field again saves it', async () => {
    await open(small);
    await press(lines()[1]);
    const note = field('Your note') as HTMLInputElement;
    canSave = false;
    await type(note, 'for the flat');
    await leave(note);
    expect(said()).toBe('Could not be saved on this device. Nothing was changed.');
    expect(note.value).toBe('for the flat');
    expect(now()).toBe(small);
    canSave = true;
    await leave(note);
    expect(now().rows.some((one) => one.note === 'for the flat')).toBe(true);
  });

  it('is asked for again when the companies were read but could not be saved', async () => {
    guesses = async (all) => { canSave = false; return all.map(() => ({ company: 'Shop', companyBy: 'model' })); };
    await open();
    await choose('checking.csv', SAMPLE);
    await press(button(`Import ${LINES} lines`));
    expect(status()).toBe('Companies and categories could not be saved on this device.');
    guesses = async (all) => all.map(() => ({ company: 'Shop', companyBy: 'model' }));
    canSave = true;
    await press(button('Try again'));
    expect(status()).toBe('All lines are read.');
    expect(now().rows.every(({ company }) => company === 'Shop')).toBe(true);
  });
});

it('draws a day with far too many lines in parts', async () => {
  await open({ ...small, rows: Array.from({ length: 2000 }, (_, n) => row(`m${n}`, '2026-12-12', 'SHOP', -100 - n)) });
  expect(lines()).toHaveLength(100);
  expect(button('Show all 2,000 lines')).toBeTruthy();
});

describe('what is saved but cannot be read', () => {
  const newer = { version: 2, books: [] };
  const alert = () => text(document.querySelector('[role=alert] .notice-text'));
  const openNewer = () => open(newer as unknown as FinanceData);

  it('is said in words, and nothing can be imported over it', async () => {
    await openNewer();
    expect(alert()).toMatch(/^Your saved statements cannot be read right now\. Nothing was deleted\./);
    expect(document.querySelector('.finance-empty')).toBeNull();
    expect(button(/Import/)).toBeUndefined();
    expect(button('More')).toBeUndefined();
    // A file that is dropped on the page is not taken either.
    const file = { name: 'a.csv', size: SAMPLE.length, arrayBuffer: async () => new TextEncoder().encode(SAMPLE).buffer };
    const drop = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'], files: [file] } });
    await act(async () => document.dispatchEvent(drop));
    await settle();
    expect(drop.defaultPrevented).toBe(true);
    expect(dialog()).toBeNull();
    expect(saved.get(KEY)).toBe(newer);
  });

  it('can be deleted after a question, and then Finance begins anew', async () => {
    await openNewer();
    const key = async (name: string) => { button(name)!.focus(); await press(button(name)); };
    await key('Delete them');
    expect(alert()).toMatch(/This cannot be undone\.$/);
    expect(document.activeElement).toBe(button('Keep it'));
    await key('Keep it');
    expect(document.activeElement).toBe(button('Delete them'));
    expect(saved.get(KEY)).toBe(newer);

    await key('Delete them');
    isFull = true;
    await key('Delete everything');
    expect(said()).toBe('That did not work. Nothing was deleted');
    expect(saved.get(KEY)).toBe(newer);
    isFull = false;
    await key('Delete everything');
    expect(saved.has(KEY)).toBe(false);
    expect(said()).toBe('All finance data is deleted');
    expect(button('Import statement')).toBeTruthy();
    expect(nameOf(document.activeElement!)).toBe('Finance');
  });
});

describe('statements that were imported without an account', () => {
  const offer = () => button('Move them');
  const signIn = () => setActiveUserScopeId('aaaaaaaa-0000-4000-8000-000000000001');

  it('are offered to somebody who signed in, without a word of what is in them, and move with one press', async () => {
    guest = small;
    signIn();
    await open();
    const page = text(document.querySelector('.finance'));
    expect(page).toContain('They are never uploaded.');
    expect(page).toContain('without an account are still in this browser');
    expect(page).not.toMatch(/4417|december|Checking|\$|8/);
    isFull = true;
    offer()!.focus();
    await press(offer());
    expect(text(document.querySelector('.finance-empty [role=alert]'))).toBe('Could not be saved on this device. Nothing was changed.');
    expect(guest).toBe(small);
    isFull = false;
    await press(offer());
    expect(lines()).toHaveLength(7);
    expect(now().rows).toEqual(small.rows);
    expect(guest).toBeUndefined();
    expect(said()).toBe('Statements moved');
    expect(nameOf(document.activeElement!)).toBe('Finance');
  });

  it('are not offered to a guest, to somebody with statements of their own, or when there are none', async () => {
    guest = small;
    await open();
    expect(offer()).toBeUndefined();
    signIn();
    await open(small);
    expect(lines()).toHaveLength(7);
    expect(offer()).toBeUndefined();
    guest = undefined;
    saved.clear();
    forgetFinance();
    await act(async () => root.render(null));
    await open();
    expect(document.querySelector('.finance-empty')).not.toBeNull();
    expect(offer()).toBeUndefined();
  });
});
