// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import { keyOf, stretchOf } from '../../../domain/finance/find';
import type { Transaction } from '../../../domain/finance/types';
import type { Only } from '../shown';
import { PriceCheck } from './PriceCheck';

const line = (id: string, description: string, amount = -1299): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date: `2026-12-${id}`, description, amount });
const rows = [
  line('05', 'IRONWOOD FITNESS'), line('07', 'TUNEHAVEN'), line('08', 'TUNEHAVEN'), line('12', 'REELBOX'), line('16', 'LINGOPATH'),
  line('20', 'Zelle payment to Katherine Walker'), line('31', 'MONTHLY SERVICE FEE')
];
const december = stretchOf('2026-12', 'month');
/** The lines of one company, as a chart or a line leads to them. */
const linesOf = (name: string): Only => {
  const key = keyOf(rows.find(({ description }) => description.includes(name.toUpperCase()))!);
  return { by: 'merchant', key, name, year: '2026' };
};

/** What was sent, and how to answer it. */
let asked: Array<{ body: unknown; signal: AbortSignal; answer: (body: unknown, status?: number, waits?: boolean) => Promise<void> }> = [];
let root: Root;
let host: HTMLElement;
const draw = (only: Only | null, key = 'ann') => act(async () => root.render(<PriceCheck key={key} rows={rows} stretch={december} only={only} />));
const open = (name: string) => draw(linesOf(name));
const words = () => (host.textContent ?? '').replace(/\s+/g, ' ').trim();
const part = () => host.querySelector<HTMLElement>('.finance-price');
const names = () => [...host.querySelectorAll('button, a')].map(({ textContent }) => textContent);
const button = (name: string) => [...host.querySelectorAll('button')].find(({ textContent }) => textContent === name)!;
/** As the keyboard does it: the button is where the person is. */
const press = (name: string) => act(async () => {
  button(name).focus();
  button(name).click();
});
const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => { setTimeout(resolve); }); });
async function look(name: string, answer: unknown, status?: number) {
  await open(name);
  await press('Look for a lower price');
  await asked.at(-1)!.answer(answer, status);
}

/**
 * Two presses within the time of a double tap count as one (`pressed.ts`), and what was pressed in the test before is
 * still known there. So each test begins some seconds after the last one, and inside a test the time runs as it is.
 */
const clock = performance.now.bind(performance);
let later = 0;

const now = () => new Date().toISOString();
const found = (more: object = {}) => ({
  state: 'found', site: 'tunehaven.example', pages: 8, read: now(), offers: [{
    groups: ['students'], said: 'Try Tunehaven Premium Student free for 1 month, just $5.99/month after that.',
    terms: 'Offer available only to students at an accredited college.', link: 'https://www.tunehaven.example/us/student/', ...more
  }]
});

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // Somebody else was here before, so nothing is known any more.
  setActiveUserScopeId('nobody');
  setActiveUserScopeId(null);
  asked = [];
  later += 5000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock() + later);
  vi.stubGlobal('fetch', (_: string, { body, signal }: RequestInit) => new Promise<Response>((resolve) => {
    asked.push({ body, signal: signal!, answer: async (said, status = 200, waits = true) => {
      resolve(new Response(JSON.stringify(said), { status }));
      if (waits) await settle();
    } });
  }));
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('stands only above the lines of one company', async () => {
  await open('Tunehaven');
  expect(words()).toBe('Look for a lower priceOnly the name “Tunehaven” leaves this device.');
  await draw({ by: 'rows', ids: ['07', '08'], name: 'Tunehaven' });
  expect(part()).toBeTruthy();
  const others: Array<Only | null> = [
    null, { by: 'out' }, { by: 'day', day: '2026-12-07' }, { by: 'rows', ids: ['07', '12'], name: 'Two of them' }, { by: 'rows', ids: [], name: 'Nothing' },
    { by: 'rows', ids: ['20'], name: 'Katherine Walker' }, { by: 'rows', ids: ['31'], name: 'Bank fee' }
  ];
  for (const only of others) {
    await draw(only);
    expect(words(), JSON.stringify(only)).toBe('');
  }
  expect(asked).toEqual([]);
});

it('asks only after a press, with the name and nothing else, and shows what the site itself says', async () => {
  await open('Tunehaven');
  expect(asked).toEqual([]);
  await press('Look for a lower price');
  expect(asked.map(({ body }) => body)).toEqual(['{"name":"Tunehaven"}']);
  expect(words()).toBe('Looking at Tunehaven’s own pages …');
  expect(part()!.querySelector('[role=status]')!.textContent).toBe('Looking at Tunehaven’s own pages …');

  await asked[0]!.answer(found());
  expect([...host.querySelectorAll('p, h3')].map(({ textContent }) => textContent)).toEqual([
    'tunehaven.example, read just now', 'For students', '“Try Tunehaven Premium Student free for 1 month, just $5.99/month after that.”',
    'Their terms: “Offer available only to students at an accredited college.”'
  ]);
  expect(part()!.querySelector('[role=status]')!.textContent).toContain('just $5.99/month');
  expect(names()).toEqual(['Open tunehaven.example/us/student', 'Look again', 'Not their site']);
  const link = host.querySelector('a')!;
  expect([link.href, link.target, link.rel]).toEqual(['https://www.tunehaven.example/us/student/', '_blank', 'noopener noreferrer']);
  // No model has decided anything.
  expect(host.querySelector('.ai, .ai-stars')).toBeNull();
});

it('shows words of a site as words, whatever is in them', async () => {
  await look('Tunehaven', found({ said: '<img src=x onerror=alert(1)> & <b>half</b> the price' }));
  expect(words()).toContain('“<img src=x onerror=alert(1)> & <b>half</b> the price”');
  expect(host.querySelector('img, b')).toBeNull();
});

it('has one pair of quiet buttons below several offers', async () => {
  const offers = [...found().offers, { groups: ['teachers', 'military'], said: 'Teachers and military get 25% off.', link: 'https://tunehaven.example/discounts' }];
  await look('Tunehaven', { ...found(), offers });
  expect([...host.querySelectorAll('h3')].map(({ textContent }) => textContent)).toEqual(['For students', 'For teachers, military and veterans']);
  expect(names()).toEqual(['Open tunehaven.example/us/student', 'Open tunehaven.example/discounts', 'Look again', 'Not their site']);
});

it('says when nothing was found, when programs are not allowed or find no words, and when there is no website', async () => {
  await look('Lingopath', { state: 'nothing', site: 'lingopath.example', pages: 8, read: now() });
  expect(words()).toBe('lingopath.example, read just nowNone of the 8 pages that were read names a lower price for students or another group of people.Look againNot their site');
  await look('Reelbox', { state: 'refuses', site: 'reelbox.example' });
  expect(words()).toBe('reelbox.example does not allow programs to read its pages.Open reelbox.exampleNot their site');
  expect(host.querySelector('a')!.href).toBe('https://reelbox.example/');
  await open('Lingopath');
  await press('Look again');
  await asked.at(-1)!.answer({ state: 'unreadable', site: 'lingopath.example' });
  expect(words()).toBe('The pages of lingopath.example can only be read in a browser.Open lingopath.exampleNot their site');
  expect(names()).toEqual(['Open lingopath.example', 'Not their site']);
  expect(host.querySelector('a')!.href).toBe('https://lingopath.example/');
  await look('Ironwood Fitness', { state: 'no-site' });
  expect(words()).toBe('No website was found for “Ironwood Fitness”.Read itOnly that address leaves this device.');
  expect(names()).toEqual(['Read it']);
});

it('says when there were too many checks, and when no answer came that can be trusted', async () => {
  await look('Tunehaven', { state: 'later' }, 429);
  expect(words()).toBe('Too many checks right now. Try again in a few minutes.Look again');
  await press('Look again');
  expect(asked.at(-1)!.body).toBe('{"name":"Tunehaven"}');
  await asked.at(-1)!.answer({ ...found(), html: '<p>a whole page</p>' });
  expect(words()).toBe('The check did not get through.Look again');
  await press('Look again');
  await asked.at(-1)!.answer(found());
  expect(words()).toContain('For students');
  // Neither of the two is an answer about the company, so none is kept.
  await look('Reelbox', { state: 'later' }, 429);
  await open('Tunehaven');
  await open('Reelbox');
  expect(names()).toEqual(['Look for a lower price']);
});

it('keeps an answer while the page is open, and says how old it is', async () => {
  vi.useFakeTimers({ now: Date.parse('2027-01-02T15:15:00.000Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  await open('Tunehaven');
  await press('Look for a lower price');
  void asked[0]!.answer({ ...found(), read: '2027-01-02T15:14:30.000Z' }, 200, false);
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(words()).toContain('tunehaven.example, read just now');
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(words()).toContain('tunehaven.example, read 1 minute ago');
  await open('Reelbox');
  await act(() => vi.advanceTimersByTimeAsync(180_000));
  await open('Tunehaven');
  expect(words()).toContain('tunehaven.example, read 4 minutes ago');
  expect(asked).toHaveLength(1);
});

it('never asks again for a company whose site is not theirs', async () => {
  await look('Tunehaven', found());
  await press('Not their site');
  expect(words()).toBe('No website was found for “Tunehaven”.Read itOnly that address leaves this device.');
  await open('Reelbox');
  await open('Tunehaven');
  expect(words()).toBe('No website was found for “Tunehaven”.Read itOnly that address leaves this device.');
  expect(asked).toHaveLength(1);
});

it('stops asking when somebody leaves the lines, and drops what comes late', async () => {
  await open('Tunehaven');
  await press('Look for a lower price');
  await open('Reelbox');
  expect(asked[0]!.signal.aborted).toBe(true);
  await asked[0]!.answer(found());
  expect(names()).toEqual(['Look for a lower price']);
  await open('Tunehaven');
  expect(names()).toEqual(['Look for a lower price']);

  await press('Look for a lower price');
  await draw(null);
  expect(asked[1]!.signal.aborted).toBe(true);
});

it('drops an answer for another account, and forgets what the one before has found', async () => {
  await look('Reelbox', { state: 'refuses', site: 'reelbox.example' });
  await open('Tunehaven');
  await press('Look for a lower price');
  // The storage changes to the next account a moment before the page does.
  setActiveUserScopeId('ben');
  await asked.at(-1)!.answer(found());
  expect(words()).not.toContain('For students');
  await draw(linesOf('Tunehaven'), 'ben');
  expect(names()).toEqual(['Look for a lower price']);
  await draw(linesOf('Reelbox'), 'ben');
  expect(names()).toEqual(['Look for a lower price']);
});

it('keeps the keyboard at the answer, unless somebody has gone on', async () => {
  await open('Tunehaven');
  await press('Look for a lower price');
  expect(document.activeElement).toBe(part());
  await asked[0]!.answer(found());
  expect(document.activeElement).toBe(part());
  await press('Look again');
  expect(document.activeElement).toBe(part());
  const elsewhere = document.body.appendChild(document.createElement('button'));
  elsewhere.focus();
  await asked[1]!.answer(found());
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
  await press('Not their site');
  expect(document.activeElement).toBe(part());
});

it('takes the address that somebody types, and sends only the name of the site', async () => {
  await look('Ironwood Fitness', { state: 'no-site' });
  expect(words()).toBe('No website was found for “Ironwood Fitness”.Read itOnly that address leaves this device.');
  const type = (typed: string) => act(async () => {
    const field = host.querySelector('input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, typed);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const many = asked.length;
  for (const typed of ['ironwood', 'pat@ironwoodfitness.example', '']) {
    await type(typed);
    expect(words()).toContain('Only that address leaves this device.');
    await press('Read it');
    expect(asked, `"${typed}" is not sent`).toHaveLength(many);
    expect(words().includes('That is not a web address.'), typed).toBe(typed !== '');
    expect(document.activeElement).toBe(host.querySelector('input'));
  }
  await type('https://www.IronwoodFitness.example/join?me=Pat');
  await press('Read it');
  expect(asked.at(-1)!.body).toBe('{"site":"ironwoodfitness.example"}');
  expect(words()).toBe('Looking at Ironwood Fitness’s own pages …');
  await asked.at(-1)!.answer({ state: 'nothing', site: 'ironwoodfitness.example', pages: 1, read: now() });
  expect(words()).toContain('The one page that was read names no lower price');
  // The same once more is the same address, also after a visit somewhere else.
  await open('Reelbox');
  await open('Ironwood Fitness');
  await press('Look again');
  expect(asked.at(-1)!.body).toBe('{"site":"ironwoodfitness.example"}');
  await asked.at(-1)!.answer({ state: 'no-site' });
  expect(host.querySelector('input')).toBeTruthy();
});
