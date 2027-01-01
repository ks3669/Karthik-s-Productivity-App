// @vitest-environment node
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reader = vi.hoisted(() => ({ lookFor: vi.fn() }));
const fetching = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../local-notifier/prices/look.mjs', () => reader);
vi.mock('../local-notifier/prices/fetching.mjs', async (original) => ({
  ...await original(), makeGet: () => (...asked) => fetching.get(...asked)
}));

const NOW = Date.UTC(2027, 0, 1, 22, 19, 30);
const examples = JSON.parse(readFileSync('local-notifier/prices/answers.examples.json', 'utf8'));
const nothing = { state: 'nothing', site: 'lingopath.example', pages: 2 };
const found = examples.looked.good.find(({ state }) => state === 'found');
const LATER = { status: 429, body: { state: 'later' } };
const FAILED = { status: 500, body: { error: 'Internal server error' } };
const page = (url) => ({ status: 200, url, type: 'text/html', text: 'hi' });

let handler;
async function send(body, { method = 'POST', headers = {}, from = '198.51.100.7' } = {}) {
  const seen = { headers: {}, answers: 0 };
  const res = {
    setHeader: (name, value) => { seen.headers[name] = value; },
    status: (status) => { seen.status = status; return res; },
    json: (json) => { seen.body = json; seen.answers += 1; }
  };
  const all = { host: 'app.example', origin: 'https://app.example', 'x-forwarded-for': from, ...headers };
  const req = typeof body === 'function' ? Object.defineProperty({ method, headers: all }, 'body', { get: body }) : { method, headers: all, body };
  await handler(req, res);
  // Whatever happened: one answer, and no browser or server between may keep it.
  expect(seen.answers).toBe(1);
  expect(seen.headers).toEqual({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  return seen;
}
const ask = (name, more) => send({ name }, more);

const logs = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'dir'];
const pipes = ['stdout', 'stderr'];
let written;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
  // A new copy of the function, as Vercel starts one: nothing is counted and nothing is kept yet.
  vi.resetModules();
  ({ default: handler } = await import('../api/price-check.js'));
  reader.lookFor.mockReset().mockResolvedValue(nothing);
  fetching.get.mockReset().mockImplementation(async (url) => page(url));
  logs.forEach((name) => vi.spyOn(console, name));
  written = pipes.map((name) => vi.spyOn(process[name], 'write'));
});
afterEach(() => {
  // No question and no failure may leave a trace in the server's log.
  logs.forEach((name) => expect(console[name]).not.toHaveBeenCalled());
  written.forEach((write) => expect(write).not.toHaveBeenCalled());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('what the price check answers', () => {
  it.each(examples.looked.good.map((looked) => [looked.state, looked]))('passes on %s, with the moment when pages were read', async (state, looked) => {
    reader.lookFor.mockResolvedValue(looked);
    const wasRead = state === 'found' || state === 'nothing';
    expect(await ask('Tunehaven')).toMatchObject({ status: 200, body: wasRead ? { ...looked, read: '2027-01-01T22:19:30.000Z' } : looked });
    expect(reader.lookFor).toHaveBeenCalledWith({ name: 'Tunehaven' }, { get: expect.any(Function) });
  });

  it('takes the moment at the end of the look', async () => {
    reader.lookFor.mockImplementation(async () => { vi.setSystemTime(NOW + 5000); return nothing; });
    expect((await ask('Lingopath')).body.read).toBe('2027-01-01T22:19:35.000Z');
  });

  it('takes the body as words too', async () => {
    expect((await send('{"name":"Lingopath"}')).status).toBe(200);
  });
});

describe('what it refuses before it looks', () => {
  afterEach(() => {
    expect(reader.lookFor).not.toHaveBeenCalled();
    expect(fetching.get).not.toHaveBeenCalled();
  });

  it.each(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS', 'post', undefined])('the method %s', async (method) => {
    expect(await ask('Tunehaven', { method: method ?? '' })).toMatchObject({ status: 405, body: { error: 'Method not allowed' } });
  });

  it.each([
    { origin: 'https://elsewhere.example' }, { origin: 'https://app.example.elsewhere.example' }, { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' }, { origin: 'https://sub.app.example', 'sec-fetch-site': 'same-site' }
  ])('a page of another site: %j', async (headers) => {
    expect(await ask('Tunehaven', { headers })).toMatchObject({ status: 403, body: { error: 'Cross-site request denied' } });
  });

  it.each([
    [undefined], [null], [''], ['{'], ['"Tunehaven"'], [7], [[]], [[{ name: 'Tunehaven' }]], [{}], [Buffer.from('{"name":"Tunehaven"}')],
    [{ name: '' }], [{ name: 'T' }], [{ name: 7 }], [{ name: ['Tunehaven'] }], [{ name: ' Tunehaven' }], [{ name: 'a'.repeat(61) }],
    [{ name: 'Tunehaven 48213' }], [{ name: 'https://10.0.0.1/' }], [{ name: 'tunehaven.example/student' }], [{ name: 'a@b' }], [{ name: 'Tune\nhaven' }],
    [{ name: 'Tunehaven', amount: 11.99 }], [{ name: 'Tunehaven', group: 'students' }], [{ name: 'Tunehaven', site: 'tunehaven.example' }],
    // Not decided yet, so no address of a website either.
    [{ site: 'tunehaven.example' }], [{ site: '127.0.0.1' }]
  ])('the body %j', async (body) => {
    expect(await send(body)).toMatchObject({ status: 400, body: { error: 'Invalid name' } });
  });

  it('a body that Vercel cannot read', async () => {
    expect((await send(() => { throw new Error('Invalid JSON'); })).status).toBe(400);
  });
});

it('looks at no cookie and no sign-in', async () => {
  const headers = new Proxy({ host: 'app.example', origin: 'https://app.example' }, {
    get(all, name) {
      if (/cookie|authorization/i.test(String(name))) throw new Error('not for us');
      return all[name];
    },
    ownKeys() { throw new Error('not all of them either'); }
  });
  const res = { setHeader: () => {}, status: (status) => { res.seen = status; return res; }, json: () => {} };
  await handler({ method: 'POST', headers, body: { name: 'Tunehaven' } }, res);
  expect(res.seen).toBe(200);
});

describe('one look', () => {
  it('asks 14 pages at most, whatever the reader wants', async () => {
    let pages;
    reader.lookFor.mockImplementation(async (_, { get }) => {
      pages = await Promise.all(Array.from({ length: 200 }, (__, at) => get(`https://lingopath.example/${at}`)));
      return nothing;
    });
    expect((await ask('Lingopath')).status).toBe(200);
    expect(fetching.get).toHaveBeenCalledTimes(14);
    expect(pages[13]).toEqual(page('https://lingopath.example/13'));
    expect(pages[14]).toEqual({ status: 0, url: 'https://lingopath.example/14', type: '', text: '' });
  });

  it('ends every open page after 11 seconds, and takes what the reader has then', async () => {
    fetching.get.mockImplementation((url, { signal }) => new Promise((done) => {
      signal.addEventListener('abort', () => done({ status: 0, url, type: '', text: '' }));
    }));
    reader.lookFor.mockImplementation(async (_, { get }) => {
      await get('https://lingopath.example/slow');
      expect((await get('https://lingopath.example/next')).status).toBe(0);
      return nothing;
    });
    const answer = ask('Lingopath');
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await answer).toMatchObject({ status: 200, body: nothing });
    expect(fetching.get).toHaveBeenCalledTimes(1);
  });

  it('is given up after 12 seconds when the reader never stops', async () => {
    let signal;
    fetching.get.mockImplementation((url, more) => { signal = more.signal; return new Promise(() => {}); });
    reader.lookFor.mockImplementation((_, { get }) => get('https://lingopath.example/'));
    let isOver = false;
    const answer = ask('Lingopath').finally(() => { isOver = true; });
    await vi.advanceTimersByTimeAsync(11_999);
    expect(isOver).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await answer).toMatchObject(FAILED);
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no page open that the reader did not wait for', async () => {
    let signal;
    let late;
    fetching.get.mockImplementation((url, more) => { signal = more.signal; return new Promise(() => {}); });
    reader.lookFor.mockImplementation(async (_, { get }) => {
      void get('https://lingopath.example/');
      late = get;
      return nothing;
    });
    expect((await ask('Lingopath')).status).toBe(200);
    expect(signal.aborted).toBe(true);
    // And a reader that comes back later gets nothing any more.
    expect((await late('https://lingopath.example/')).status).toBe(0);
    expect(fetching.get).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['fails', () => Promise.reject(new Error('Tunehaven'))],
    ['fails at once', () => { throw new Error('Tunehaven'); }],
    ['says nothing', async () => undefined],
    ['says later, which only the limits may', async () => ({ state: 'later' })],
    ['says itself when it was', async () => ({ ...nothing, read: '2020-01-01T00:00:00.000Z' })]
  ])('gives no details when the reader %s', async (_, read) => {
    reader.lookFor.mockImplementation(read);
    expect(await ask('Tunehaven')).toMatchObject(FAILED);
  });

  it.each([
    ...examples.looked.bad.map(({ why, looked }) => [why, looked]),
    ['a link to another site', { ...found, offers: [{ ...found.offers[0], link: 'https://elsewhere.example/' }] }],
    ['a link that runs something', { ...found, offers: [{ ...found.offers[0], link: 'javascript:alert(1)' }] }]
  ])('lets nothing out that is not agreed: %s', async (_, looked) => {
    reader.lookFor.mockResolvedValue(looked);
    expect(await ask('Tunehaven')).toMatchObject(FAILED);
  });
});

describe('the limits', () => {
  const many = async (count, more = () => ({})) => {
    const answers = [];
    for (let at = 0; at < count; at += 1) answers.push((await ask(`Company ${at}`, more(at))).status);
    return answers;
  };

  it('let one sender look 12 times in 10 minutes', async () => {
    expect(await many(12)).toEqual(Array(12).fill(200));
    expect(await ask('One more')).toMatchObject(LATER);
    expect(reader.lookFor).toHaveBeenCalledTimes(12);
    expect((await ask('One more', { from: '198.51.100.8' })).status).toBe(200);
    vi.setSystemTime(NOW + 600_000);
    expect((await ask('One more again')).status).toBe(200);
  });

  it('cannot be passed by a header that the sender writes', async () => {
    await many(12);
    for (const headers of [{ 'x-forwarded-for': '1.2.3.4, 198.51.100.7' }, { 'x-real-ip': '1.2.3.4' }, { 'x-vercel-forwarded-for': '1.2.3.4' }, { forwarded: 'for=1.2.3.4' }]) {
      expect(await ask('One more', { headers })).toMatchObject(LATER);
    }
  });

  it('let all senders together look 300 times in 10 minutes', async () => {
    const from = (at) => ({ from: `198.51.100.${at % 250}` });
    expect((await many(300, from)).every((status) => status === 200)).toBe(true);
    expect(await ask('One more', { from: '203.0.113.1' })).toMatchObject(LATER);
    expect(reader.lookFor).toHaveBeenCalledTimes(300);
  });

  it('let ten looks run at the same moment', async () => {
    let finish;
    const gate = new Promise((done) => { finish = done; });
    reader.lookFor.mockImplementation(async () => { await gate; return nothing; });
    const open = Array.from({ length: 10 }, (_, at) => ask(`Company ${at}`, { from: `198.51.100.${at}` }));
    expect(await ask('One more', { from: '203.0.113.1' })).toMatchObject(LATER);
    finish();
    expect((await Promise.all(open)).map(({ status }) => status)).toEqual(Array(10).fill(200));
    expect((await ask('One more', { from: '203.0.113.1' })).status).toBe(200);
  });

  it('let one website be asked 60 times in 10 minutes, whatever names lead to it', async () => {
    let reached = 0;
    fetching.get.mockImplementation(async (url, { mayAsk }) => {
      if (!mayAsk(new URL(url).hostname)) return { status: 0, url, type: '', text: '' };
      reached += 1;
      return page(url);
    });
    reader.lookFor.mockImplementation(async (_, { get }) => {
      await Promise.all(Array.from({ length: 14 }, (__, at) => get(`https://victim.example/${at}`)));
      return nothing;
    });
    expect(await many(5)).toEqual([200, 200, 200, 200, 429]);
    expect(reached).toBe(60);
    // The look that was cut short is not kept: later it is done again.
    vi.setSystemTime(NOW + 600_000);
    expect((await ask('Company 4')).status).toBe(200);
  });
});

describe('the kept answers', () => {
  it('read one company once in 10 minutes and say when that was', async () => {
    await ask('Lingopath');
    vi.setSystemTime(NOW + 599_999);
    expect(await ask('LINGOPATH', { from: '203.0.113.1' })).toMatchObject({ status: 200, body: { ...nothing, read: '2027-01-01T22:19:30.000Z' } });
    expect(reader.lookFor).toHaveBeenCalledTimes(1);
    vi.setSystemTime(NOW + 600_000);
    expect((await ask('Lingopath')).body.read).toBe('2027-01-01T22:29:30.000Z');
    expect(reader.lookFor).toHaveBeenCalledTimes(2);
  });

  it('are given also to a sender who may not look any more', async () => {
    for (let at = 0; at < 12; at += 1) await ask(`Company ${at}`);
    expect((await ask('Company 0')).status).toBe(200);
    expect(await ask('Company 12')).toMatchObject(LATER);
  });

  it('are shared by people who ask at the same moment', async () => {
    let finish;
    reader.lookFor.mockImplementation(() => new Promise((done) => { finish = () => done(nothing); }));
    const both = [ask('Lingopath'), ask('lingopath', { from: '203.0.113.1' })];
    finish();
    expect((await Promise.all(both)).map(({ status }) => status)).toEqual([200, 200]);
    expect(reader.lookFor).toHaveBeenCalledTimes(1);
  });

  it('are never a failure', async () => {
    reader.lookFor.mockRejectedValueOnce(new Error('no'));
    expect((await ask('Lingopath')).status).toBe(500);
    expect((await ask('Lingopath')).status).toBe(200);
  });

  it('are never an answer from a look that was cut short', async () => {
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (let at = 0; at < 15; at += 1) await get(`https://lingopath.example/${at}`);
      return { state: 'no-site' };
    });
    await ask('Lingopath');
    await ask('Lingopath');
    expect(reader.lookFor).toHaveBeenCalledTimes(2);
  });
});

it('never reaches a machine inside, with the real way of asking pages', async () => {
  const { makeGet } = await vi.importActual('../local-notifier/prices/fetching.mjs');
  const inside = net.createServer(() => { inside.reached = true; });
  await new Promise((done) => { inside.listen(0, '127.0.0.1', done); });
  const lookUp = (_, __, done) => setImmediate(done, null, [{ address: '127.0.0.1', family: 4 }]);
  const get = makeGet({ lookUp, connect: (options) => net.connect({ ...options, port: inside.address().port }) });
  fetching.get.mockImplementation(get);
  const pages = [];
  reader.lookFor.mockImplementation(async (_, tools) => {
    for (const url of ['https://inside.example/', 'https://127.0.0.1/', 'https://localhost/', 'http://inside.example/']) pages.push(await tools.get(url));
    return { state: 'no-site' };
  });
  expect(await ask('Inside')).toMatchObject({ status: 200, body: { state: 'no-site' } });
  expect(pages.map(({ status }) => status)).toEqual([0, 0, 0, 0]);
  expect(inside.reached).toBe(undefined);
  await new Promise((done) => { inside.close(done); });
});

it('may run for 20 seconds on the server, longer than one look', () => {
  expect(JSON.parse(readFileSync('vercel.json', 'utf8')).functions['api/price-check.js']).toEqual({ maxDuration: 20 });
});
