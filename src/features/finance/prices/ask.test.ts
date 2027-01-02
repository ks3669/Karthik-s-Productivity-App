import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import examples from '../../../../local-notifier/prices/answers.examples.json';
import { askForPrices } from './ask';
import type { Ask } from './types';

const sent: Array<[string, RequestInit]> = [];
let answer: (init: RequestInit) => Promise<Response>;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Promise.resolve(new Response(JSON.stringify(body), { status, headers }));
const ask = (what: Ask, signal = new AbortController().signal) => askForPrices(what, signal);
const NOTHING = { state: 'nothing', site: 'lingopath.example', pages: 8, read: '2027-01-01T22:19:30.000Z' };

beforeEach(() => {
  sent.length = 0;
  answer = () => json({ state: 'no-site' });
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    sent.push([url, init]);
    return answer(init);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sends the name of the company and nothing else', async () => {
  // Whatever else hangs on it stays here.
  await ask({ name: 'Tunehaven' });
  expect(sent).toHaveLength(1);
  const [url, { signal, ...init }] = sent[0]!;
  expect(url).toBe('/api/price-check');
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(init).toEqual({ method: 'POST', credentials: 'omit', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: '{"name":"Tunehaven"}' });
});

it('sends nothing that is no company, and no more than was agreed on', async () => {
  for (const what of [{ name: 'Acme 12345678' }, { name: 'pat@acme.example' }, { name: '' }, { name: 'Tunehaven', amount: 1299 }, {}] as Ask[])
    expect(await ask(what)).toBeNull();
  expect(sent).toEqual([]);
});

it('sends a typed address only as the bare name of a site', async () => {
  expect(await ask({ site: 'ironwoodfitness.example' })).toEqual({ state: 'no-site' });
  expect(sent[0]![1].body).toBe('{"site":"ironwoodfitness.example"}');
  expect(await ask({ site: 'https://ironwoodfitness.example/join' })).toBeNull();
  expect(sent).toHaveLength(1);
});

it('hands on every good answer, and nothing for a bad one', async () => {
  for (const good of examples.good) {
    answer = () => json(good, good.state === 'later' ? 429 : 200);
    expect(await ask({ name: 'Tunehaven' })).toEqual(good);
  }
  for (const { why, answer: bad } of examples.bad) {
    answer = () => json(bad);
    expect(await ask({ name: 'Tunehaven' }), why).toBeNull();
  }
});

it('has nothing when the server fails, sends a page, or cannot be reached', async () => {
  const problems: Array<() => Promise<Response>> = [
    () => json({ error: 'Not now' }, 500), () => json({ state: 'no-site' }, 500), () => json({ error: 'No' }, 403), () => Promise.resolve(new Response('<html>')),
    () => Promise.reject(new TypeError('Failed to fetch'))
  ];
  for (const problem of problems) {
    answer = problem;
    expect(await ask({ name: 'Tunehaven' })).toBeNull();
  }
});

it('says too many checks for every 429, also when the host in front of our server sends it without an answer of ours', async () => {
  const tooMany: Array<() => Promise<Response>> = [
    () => Promise.resolve(new Response('Too many', { status: 429 })), () => Promise.resolve(new Response(null, { status: 429 })),
    () => json({ state: 'found' }, 429), () => json({ state: 'later' }, 429)
  ];
  for (const one of tooMany) {
    answer = one;
    expect(await ask({ name: 'Tunehaven' })).toEqual({ state: 'later' });
  }
  // The same words with another number are no such answer.
  answer = () => json({ state: 'later' }, 503);
  expect(await ask({ name: 'Tunehaven' })).toBeNull();
});

/** A server that never answers, as long as nobody gives up. */
const never = ({ signal }: RequestInit) => new Promise<Response>((_, reject) => { signal!.addEventListener('abort', () => reject(signal!.reason)); });

it('gives up when somebody leaves, and after half a minute', async () => {
  answer = never;
  const leave = new AbortController();
  const first = ask({ name: 'Tunehaven' }, leave.signal);
  leave.abort();
  expect(await first).toBeNull();
  // Somebody who has left before it began sends nothing at all.
  expect(await ask({ name: 'Tunehaven' }, leave.signal)).toBeNull();
  expect(sent).toHaveLength(1);

  vi.useFakeTimers();
  let isOver = false;
  const second = ask({ name: 'Tunehaven' }).then((one) => { isOver = true; return one; });
  await vi.advanceTimersByTimeAsync(29_000);
  expect(isOver).toBe(false);
  await vi.advanceTimersByTimeAsync(1_500);
  expect(await second).toBeNull();
});

it('counts from the clock of the server when the one of this device goes wrong', async () => {
  vi.useFakeTimers({ now: Date.parse('2027-01-02T09:00:00.000Z'), toFake: ['Date'] });
  // It is 22:23:30 at the server, and the pages were read four minutes before.
  answer = () => json(NOTHING, 200, { date: 'Fri, 01 Jan 2027 22:23:30 GMT' });
  expect(await ask({ name: 'Lingopath' })).toEqual({ ...NOTHING, read: '2027-01-02T08:56:00.000Z' });
  // The server writes whole seconds, so its own clock can seem to be a moment behind.
  answer = () => json(NOTHING, 200, { date: 'Fri, 01 Jan 2027 22:19:29 GMT' });
  expect(await ask({ name: 'Lingopath' })).toEqual({ ...NOTHING, read: '2027-01-02T09:00:00.000Z' });
  answer = () => json(NOTHING, 200, { date: 'no time' });
  expect(await ask({ name: 'Lingopath' })).toEqual(NOTHING);
});
