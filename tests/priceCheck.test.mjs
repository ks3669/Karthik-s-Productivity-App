// @vitest-environment node
import { readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reader = vi.hoisted(() => ({ lookFor: vi.fn() }));
const fetching = vi.hoisted(() => ({ get: vi.fn() }));
const ceiling = vi.hoisted(() => ({ takeOneLook: vi.fn() }));
vi.mock('../local-notifier/prices/look.mjs', () => reader);
vi.mock('../local-notifier/prices/ceiling.mjs', () => ceiling);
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
  ceiling.takeOneLook.mockReset().mockResolvedValue('on');
  logs.forEach((name) => vi.spyOn(console, name));
  written = pipes.map((name) => vi.spyOn(process[name], 'write'));
});
afterEach(() => {
  // No question and no failure may leave a trace in the server's log.
  logs.forEach((name) => expect(console[name]).not.toHaveBeenCalled());
  written.forEach((write) => expect(write).not.toHaveBeenCalled());
  // And the count in the database never hears anything about a look.
  ceiling.takeOneLook.mock.calls.forEach((handed) => expect(handed).toEqual([]));
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('what the price check answers', () => {
  it.each(examples.looked.good.map((looked) => [looked.state, looked]))('passes on %s, with the moment when pages were read', async (state, looked) => {
    reader.lookFor.mockResolvedValue(looked);
    const wasRead = state === 'found' || state === 'nothing';
    expect(await ask('Tunehaven')).toMatchObject({ status: 200, body: wasRead ? { ...looked, read: '2027-01-01T22:19:30.000Z' } : looked });
    expect(reader.lookFor).toHaveBeenCalledWith({ name: 'Tunehaven' }, { get: expect.any(Function), today: '2027-01-01' });
  });

  it('takes the moment at the end of the look', async () => {
    reader.lookFor.mockImplementation(async () => { vi.setSystemTime(NOW + 5000); return nothing; });
    expect((await ask('Lingopath')).body.read).toBe('2027-01-01T22:19:35.000Z');
  });

  it('tells the reader the day of the server, in UTC', async () => {
    const days = [];
    reader.lookFor.mockImplementation(async (_, { today }) => { days.push(today); return nothing; });
    for (const moment of ['2027-01-01T23:59:59.999Z', '2027-01-02T00:00:00.000Z', '2028-02-29T12:00:00.000Z']) {
      vi.setSystemTime(new Date(moment));
      await ask('Lingopath');
      vi.setSystemTime(Date.now() + 600_000);
    }
    // The second moment is still within ten minutes of the first, so the kept answer is given there.
    expect(days).toEqual(['2027-01-01', '2028-02-29']);
    vi.setSystemTime(new Date('2028-03-01T00:00:00.000Z'));
    await ask('Tunehaven');
    expect(days.at(-1)).toBe('2028-03-01');
  });

  it('takes the body as words too', async () => {
    expect((await send('{"name":"Lingopath"}')).status).toBe(200);
  });
});

describe('what it refuses before it looks', () => {
  afterEach(() => {
    expect(ceiling.takeOneLook).not.toHaveBeenCalled();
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
    ...['', 'localhost', 'intranet', 'LOCALHOST.', '127.0.0.1', '127.0.0.1.', '127.1', '2130706433', '0x7f.1', '0x7f000001', '0177.0.0.1',
      '１２７.０.０.１', '127。0。0。1', '169.254.169.254', '8.8.8.8', '::1', '[::1]', '::ffff:10.0.0.1', '[fd00:ec2::254]',
      'https://tunehaven.example', 'http://tunehaven.example', '//tunehaven.example', 'tunehaven.example/student', 'tunehaven.example?a=1',
      'tunehaven.example#a', 'tunehaven.example:8443', 'ann@tunehaven.example', 'ann:word@tunehaven.example', 'tunehaven.example.', '.example',
      'tunehaven..example', 'www.tunehaven.example', 'Tunehaven.example', 'tune haven.example', ' tunehaven.example', 'tunehaven.example\n',
      'tunehaven.example\r\nHost: inside', 'tunehaven.example\0', `${'a'.repeat(80)}.example`, 7, null, ['tunehaven.example'], { host: 'tunehaven.example' }
    ].map((site) => [{ site }]),
    [{ site: 'tunehaven.example', amount: 11.99 }], [{ site: 'tunehaven.example', name: undefined, group: 'students' }]
  ])('the body %j', async (body) => {
    expect(await send(body)).toMatchObject({ status: 400, body: { error: 'Invalid name or website' } });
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

  it('tells the reader when a page is only the first part of one, and keeps the answer all the same', async () => {
    fetching.get.mockImplementation(async (url) => ({ ...page(url), cut: true }));
    const pages = [];
    reader.lookFor.mockImplementation(async (_, { get }) => { pages.push(await get('https://lingopath.example/')); return nothing; });
    await ask('Lingopath');
    await ask('Lingopath');
    expect(pages).toStrictEqual([{ ...page('https://lingopath.example/'), cut: true }]);
  });

  it('leaves one sender room for two full looks at one website, and not for a third', async () => {
    let sent = 0;
    fetching.get.mockImplementation(async (url, { mayAsk }) => {
      for (let hop = 0; hop < 3; hop += 1) {
        if (!mayAsk('www.amazing.example')) return { status: 0, url, type: '', text: '' };
        sent += 1;
      }
      return page(url);
    });
    // It always wants more than it may have, so each look uses all of its requests, whatever their number is.
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (let at = 0; at < 14; at += 1) await get(`https://www.amazing.example/${at}`);
      return nothing;
    });
    expect((await ask('Amazing Prime')).status).toBe(200);
    const ofOneLook = sent;
    expect((await ask('Amazing Music')).status).toBe(200);
    expect(sent).toBe(2 * ofOneLook);
    expect(await ask('Amazing Books')).toMatchObject(LATER);
    // Somebody else still has room there.
    expect((await ask('Amazing Books', { from: '203.0.113.1' })).status).toBe(200);
  });

  it('ends every open page after 11 seconds, and takes what the reader has then', async () => {
    fetching.get.mockImplementation((url, { signal }) => new Promise((done) => {
      signal.addEventListener('abort', () => done({ status: 0, url, type: '', text: '' }));
    }));
    reader.lookFor.mockImplementation(async (_, { get }) => {
      await get('https://lingopath.example/slow');
      expect(await get('https://lingopath.example/next')).toStrictEqual({ status: 0, url: 'https://lingopath.example/next', type: '', text: '', again: true });
      return nothing;
    });
    const answer = ask('Lingopath');
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await answer).toMatchObject({ status: 200, body: nothing });
    expect(fetching.get).toHaveBeenCalledTimes(1);
  });

  it('sends 30 requests at most, and being sent on counts too', async () => {
    let sent = 0;
    fetching.get.mockImplementation(async (url, { mayAsk }) => {
      for (let hop = 0; hop < 4; hop += 1) {
        if (!mayAsk('lingopath.example')) return { status: 0, url, type: '', text: '' };
        sent += 1;
      }
      return page(url);
    });
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (let at = 0; at < 14; at += 1) await get(`https://lingopath.example/${at}`);
      return nothing;
    });
    expect((await ask('Lingopath')).status).toBe(200);
    expect(sent).toBe(30);
  });

  it('may use all of its requests on one website, also as the first look of a sender', async () => {
    // Twelve pages, and the site sends every address on once: an honest look that needs 24 requests. Then one of all 30.
    for (const [name, hops, calls] of [['Lingopath', 2, 12], ['Tunehaven', 3, 10]]) {
      const pages = [];
      fetching.get.mockImplementation(async (url, { mayAsk }) => {
        for (let hop = 0; hop < hops; hop += 1) if (!mayAsk(new URL(url).hostname)) return { status: 0, url, type: '', text: '' };
        return page(url);
      });
      reader.lookFor.mockReset().mockImplementation(async (_, { get }) => {
        for (let at = 0; at < calls; at += 1) pages.push((await get(`https://${name.toLowerCase()}.example/${at}`)).status);
        return nothing;
      });
      expect((await ask(name)).status).toBe(200);
      expect(pages).toEqual(Array(calls).fill(200));
      // And it is kept.
      expect((await ask(name)).status).toBe(200);
      expect(reader.lookFor).toHaveBeenCalledTimes(1);
    }
  });

  it('goes to 6 hosts at most, and may still ask those again', async () => {
    const asked = [];
    fetching.get.mockImplementation(async (url, { mayAsk }) => {
      if (mayAsk(new URL(url).hostname)) asked.push(new URL(url).hostname);
      return page(url);
    });
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (const host of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'a', 'f', 'i']) await get(`https://${host}.example/`);
      return nothing;
    });
    await ask('Lingopath');
    expect(asked.map((host) => host[0]).join('')).toBe('abcdefaf');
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

  it('hands on the question whether a page may be followed, and nothing else that the reader says', async () => {
    const mayFollow = () => true;
    reader.lookFor.mockImplementation(async (_, { get }) => {
      await get('https://lingopath.example/', { mayFollow, mayAsk: () => true, signal: new AbortController().signal, lookUp: () => {} });
      await get('https://lingopath.example/');
      await get('https://lingopath.example/', null);
      return nothing;
    });
    expect((await ask('Lingopath')).status).toBe(200);
    const [first, second, third] = fetching.get.mock.calls.map(([, options]) => options);
    expect(Object.keys(first).sort()).toEqual(['mayAsk', 'mayFollow', 'signal']);
    expect(first.mayFollow).toBe(mayFollow);
    expect(first.mayAsk).toBe(second.mayAsk);
    expect(first.signal).toBe(second.signal);
    expect([second.mayFollow, third.mayFollow]).toEqual([undefined, undefined]);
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

  it('let one sender look 20 times in a day, and leave the rest of the day to others', async () => {
    for (let at = 0; at < 20; at += 1) {
      vi.setSystemTime(NOW + at * 60_000);
      expect((await ask(`Company ${at}`)).status).toBe(200);
    }
    for (const later of [3_600_000, 12 * 3_600_000, 24 * 3_600_000 - 1]) {
      vi.setSystemTime(NOW + later);
      expect(await ask('One more')).toMatchObject(LATER);
    }
    // What was refused took nothing from the day of everybody.
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(20);
    expect((await ask('One more', { from: '198.51.100.8' })).status).toBe(200);
    vi.setSystemTime(NOW + 24 * 3_600_000);
    expect((await ask('Another')).status).toBe(200);
  });

  it('cannot be passed by a header that the sender writes', async () => {
    await many(12);
    for (const headers of [{ 'x-forwarded-for': '1.2.3.4, 198.51.100.7' }, { 'x-real-ip': '1.2.3.4' }, { 'x-vercel-forwarded-for': '1.2.3.4' }, { forwarded: 'for=1.2.3.4' }]) {
      expect(await ask('One more', { headers })).toMatchObject(LATER);
    }
  });

  it('let all senders together look 60 times in 10 minutes and 600 times in a day', async () => {
    for (let round = 0; round < 10; round += 1) {
      vi.setSystemTime(NOW + round * 600_000);
      const answers = await many(61, (at) => ({ from: `198.51.${round}.${at}` }));
      expect(answers).toEqual([...Array(60).fill(200), 429]);
    }
    vi.setSystemTime(NOW + 23 * 3_600_000);
    expect(await ask('One more', { from: '203.0.113.1' })).toMatchObject(LATER);
    expect(reader.lookFor).toHaveBeenCalledTimes(600);
    vi.setSystemTime(NOW + 24 * 3_600_000);
    expect((await ask('One more', { from: '203.0.113.1' })).status).toBe(200);
  });

  it('let one sender have two looks at the same moment, so slow ones cannot fill all places', async () => {
    let finish;
    const gate = new Promise((done) => { finish = done; });
    reader.lookFor.mockImplementation(async () => { await gate; return nothing; });
    const open = [ask('Company 0'), ask('Company 1')];
    for (let at = 2; at < 12; at += 1) expect(await ask(`Company ${at}`)).toMatchObject(LATER);
    // Somebody else has room, and the same company again is no new look.
    open.push(ask('Company 2', { from: '203.0.113.1' }), ask('Company 0'));
    finish();
    expect((await Promise.all(open)).map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect(reader.lookFor).toHaveBeenCalledTimes(3);
    // What was refused did not count as a look either.
    expect((await ask('Company 3')).status).toBe(200);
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

  it('let one website be asked 120 times in 10 minutes, and 60 times by one sender, whatever names lead to it', async () => {
    let reached = 0;
    fetching.get.mockImplementation(async (url, { mayAsk }) => {
      if (!mayAsk(new URL(url).hostname)) return { status: 0, url, type: '', text: '' };
      reached += 1;
      return page(url);
    });
    reader.lookFor.mockImplementation(async (_, { get }) => {
      await Promise.all(Array.from({ length: 10 }, (__, at) => get(`https://victim.example/${at}`)));
      return nothing;
    });
    // One sender gets six of these looks, and the seventh one nothing more of this website.
    expect(await many(7)).toEqual([...Array(6).fill(200), 429]);
    expect(reached).toBe(60);
    expect(await many(13, (at) => ({ from: `203.0.113.${Math.floor(at / 2)}`, headers: {} })).then((all) => all.at(-1))).toBe(429);
    expect(reached).toBe(120);
    expect(await ask('One more', { from: '203.0.113.99' })).toMatchObject(LATER);
    // A look that was stopped by this is not kept: later it is done again.
    vi.setSystemTime(NOW + 600_000);
    expect((await ask('One more', { from: '203.0.113.99' })).status).toBe(200);
  });

  it('count every host of one company as one website, so new host names open no new limit', async () => {
    let reached = 0;
    fetching.get.mockImplementation(async (url, { mayAsk }) => {
      if (!mayAsk(new URL(url).hostname)) return { status: 0, url, type: '', text: '' };
      reached += 1;
      return page(url);
    });
    reader.lookFor.mockImplementation(async ({ name }, { get }) => {
      // Five hosts for each look, and other ones every time: 'a-<look>-0.shop.example' to '…-4.shop.example'.
      await Promise.all(Array.from({ length: 10 }, (__, at) => get(`https://a-${name.replace(/\W/g, '')}-${at % 5}.shop.example/${at}`)));
      return nothing;
    });
    expect(await many(7)).toEqual([...Array(6).fill(200), 429]);
    expect(reached).toBe(60);
  });
});

describe('the number of looks in a day, which the database counts', () => {
  const nobodyIsAsked = () => {
    expect(reader.lookFor).not.toHaveBeenCalled();
    expect(fetching.get).not.toHaveBeenCalled();
  };

  it('is asked once for a look, before the reader starts', async () => {
    let allow;
    ceiling.takeOneLook.mockReturnValue(new Promise((done) => { allow = () => done('on'); }));
    const answer = ask('Lingopath');
    await vi.advanceTimersByTimeAsync(2999);
    nobodyIsAsked();
    allow();
    expect((await answer).status).toBe(200);
    expect(reader.lookFor).toHaveBeenCalledTimes(1);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(1);
  });

  it.each(['resting', 'closed'])('says later when it is %s, asks nobody and keeps no answer', async (state) => {
    ceiling.takeOneLook.mockResolvedValue(state);
    expect(await ask('Lingopath')).toMatchObject(LATER);
    expect(await send({ site: 'lingopath.example' })).toMatchObject(LATER);
    nobodyIsAsked();
    ceiling.takeOneLook.mockResolvedValue('on');
    expect((await ask('Lingopath')).status).toBe(200);
  });

  it.each([
    ['failed', async () => 'failed'], ['an error', async () => { throw new Error('Tunehaven'); }], ['an error at once', () => { throw new Error('Tunehaven'); }]
  ])('fails on %s, asks nobody and keeps no answer', async (_, take) => {
    ceiling.takeOneLook.mockImplementation(take);
    expect(await ask('Tunehaven')).toMatchObject(FAILED);
    expect(await send({ site: 'tunehaven.example' })).toMatchObject(FAILED);
    nobodyIsAsked();
    ceiling.takeOneLook.mockResolvedValue('on');
    expect((await ask('Tunehaven')).status).toBe(200);
  });

  it.each([undefined, null, true, 'ON', 'yes', ['on'], { state: 'on' }])('lets nobody look when it says %j', async (strange) => {
    ceiling.takeOneLook.mockResolvedValue(strange);
    expect((await ask('Lingopath')).status).not.toBe(200);
    nobodyIsAsked();
  });

  it('is not touched by a kept answer, which is there also on a full day', async () => {
    await ask('Lingopath');
    ceiling.takeOneLook.mockClear().mockResolvedValue('resting');
    vi.setSystemTime(NOW + 599_999);
    expect(await ask('LINGOPATH', { from: '203.0.113.1' })).toMatchObject({ status: 200, body: nothing });
    expect(ceiling.takeOneLook).not.toHaveBeenCalled();
    vi.setSystemTime(NOW + 600_000);
    expect(await ask('Lingopath')).toMatchObject(LATER);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(1);
  });

  it('counts one look for everybody who asks for a company at the same moment', async () => {
    let finish;
    const gate = new Promise((done) => { finish = done; });
    reader.lookFor.mockImplementation(async () => { await gate; return nothing; });
    const all = ['Lingopath', 'lingopath', 'LINGOPATH'].map((name, at) => ask(name, { from: `203.0.113.${at}` }));
    finish();
    expect((await Promise.all(all)).map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(1);
  });

  it('is not touched by what the limits of a sender refuse', async () => {
    for (let at = 0; at < 12; at += 1) await ask(`Company ${at}`);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(12);
    for (let at = 0; at < 5; at += 1) expect(await ask(`Another ${at}`)).toMatchObject(LATER);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(12);
  });

  it('is not touched by what is too much at the same moment, for one sender and for all', async () => {
    let finish;
    const gate = new Promise((done) => { finish = done; });
    reader.lookFor.mockImplementation(async () => { await gate; return nothing; });
    const open = [ask('Company 0'), ask('Company 1')];
    expect(await ask('Company 2')).toMatchObject(LATER);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(2);
    for (let at = 2; at < 10; at += 1) open.push(ask(`Company ${at}`, { from: `203.0.113.${at}` }));
    expect(await ask('One more', { from: '203.0.113.99' })).toMatchObject(LATER);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(10);
    finish();
    await Promise.all(open);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(10);
  });

  it('has counted a look that fails, or that finds no room at the website: that is only known on the way', async () => {
    reader.lookFor.mockRejectedValueOnce(new Error('no'));
    expect(await ask('Lingopath')).toMatchObject(FAILED);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(1);
    fetching.get.mockImplementation(async (url, { mayAsk }) => (mayAsk('victim.example') ? page(url) : { status: 0, url, type: '', text: '' }));
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (let at = 0; at < 14; at += 1) await get(`https://victim.example/${at}`);
      return nothing;
    });
    for (let at = 0; at < 4; at += 1) expect((await ask(`Company ${at}`)).status).toBe(200);
    expect(await ask('Company 4')).toMatchObject(LATER);
    expect(ceiling.takeOneLook).toHaveBeenCalledTimes(6);
  });

  it('hears the same few words for every company, also with the real way of asking', async () => {
    const { takeOneLook } = await vi.importActual('../local-notifier/prices/ceiling.mjs');
    ceiling.takeOneLook.mockImplementation(takeOneLook);
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    const database = vi.fn(async () => new Response('"on"'));
    vi.stubGlobal('fetch', database);
    try {
      const headers = { cookie: 'who=ann', authorization: 'Bearer of-ann' };
      expect((await ask('Tunehaven', { headers })).status).toBe(200);
      expect((await send({ site: 'lingopath.example' }, { headers, from: '203.0.113.1' })).status).toBe(200);
      const [first, second] = database.mock.calls.map(([address, { signal: _, ...request }]) => JSON.stringify([address, request]));
      expect(database).toHaveBeenCalledTimes(2);
      expect(first).toBe(second);
      expect(first).not.toMatch(/tunehaven|lingopath|ann|203\.0|198\.51/i);
      database.mockResolvedValue(new Response('{"message":"no such function"}', { status: 404 }));
      expect(await ask('Reelbox')).toMatchObject(FAILED);
      expect(reader.lookFor).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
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
    const gate = new Promise((done) => { finish = done; });
    reader.lookFor.mockImplementation(async () => { await gate; return nothing; });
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

  it('are never from a look in which a page could come the next time', async () => {
    // A short failure of the names of the internet: nobody may hear 'no website' for ten minutes because of it.
    fetching.get.mockResolvedValueOnce({ status: 0, url: 'https://lingopath.example/', type: '', text: '', again: true });
    reader.lookFor.mockImplementation(async (_, { get }) => ((await get('https://lingopath.example/')).status ? nothing : { state: 'no-site' }));
    expect((await ask('Lingopath')).body.state).toBe('no-site');
    expect((await ask('Lingopath')).body.state).toBe('nothing');
    expect((await ask('Lingopath')).body.state).toBe('nothing');
    expect(reader.lookFor).toHaveBeenCalledTimes(2);
  });

  it('are not from a look that one page of many was missing in, or that took too long', async () => {
    fetching.get.mockImplementation(async (url) => (url.endsWith('/3') ? { status: 0, url, type: '', text: '', again: true } : page(url)));
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (let at = 0; at < 6; at += 1) await get(`https://lingopath.example/${at}`);
      return nothing;
    });
    await ask('Lingopath');
    await ask('Lingopath');
    expect(reader.lookFor).toHaveBeenCalledTimes(2);

    reader.lookFor.mockReset().mockImplementation(async (_, { get }) => {
      await vi.advanceTimersByTimeAsync(11_000);
      await get('https://slow.example/');
      return { state: 'no-site' };
    });
    await ask('Slow');
    await ask('Slow');
    expect(reader.lookFor).toHaveBeenCalledTimes(2);
  });

  it.each(['refuses', 'unreadable'])('are also %s, which says nothing about when', async (state) => {
    const looked = { state, site: 'lingopath.example' };
    reader.lookFor.mockResolvedValue(looked);
    for (const [after, looks] of [[0, 1], [599_999, 1], [600_000, 2]]) {
      vi.setSystemTime(NOW + after);
      const { status, body } = await ask('Lingopath');
      expect(status).toBe(200);
      expect(body).toStrictEqual(looked);
      expect(reader.lookFor).toHaveBeenCalledTimes(looks);
    }
  });

  it('are never from a look that ended while a page was still on its way', async () => {
    // Like rules that came so late that the reader was told no: the next time they may come.
    fetching.get.mockImplementation(() => new Promise(() => {}));
    reader.lookFor.mockImplementation(async (_, { get }) => { void get('https://lingopath.example/robots.txt'); return { state: 'refuses', site: 'lingopath.example' }; });
    await ask('Lingopath');
    await ask('Lingopath');
    expect(reader.lookFor).toHaveBeenCalledTimes(2);
  });

  it('are also from a look that got a final no, or used up its requests: the next one would end the same way', async () => {
    fetching.get.mockResolvedValue({ status: 0, url: 'https://lingopath.example/', type: '', text: '' });
    reader.lookFor.mockImplementation(async (_, { get }) => {
      for (let at = 0; at < 30; at += 1) await get(`https://lingopath.example/${at}`);
      return { state: 'no-site' };
    });
    await ask('Lingopath');
    await ask('Lingopath');
    expect(reader.lookFor).toHaveBeenCalledTimes(1);
  });
});

describe('a website and a name', () => {
  it('passes a typed address on to the reader as it is', async () => {
    expect(await send({ site: 'lingopath.example' })).toMatchObject({ status: 200, body: { ...nothing, read: '2027-01-01T22:19:30.000Z' } });
    expect(reader.lookFor).toHaveBeenCalledWith({ site: 'lingopath.example' }, { get: expect.any(Function), today: '2027-01-01' });
  });

  it('are never mixed up, and a website is kept for 10 minutes too', async () => {
    reader.lookFor.mockImplementation(async ({ name }) => (name ? { state: 'no-site' } : nothing));
    for (let round = 0; round < 2; round += 1) {
      expect((await send({ site: 'lingopath.example' })).body.state).toBe('nothing');
      // Each of these is a fine name for a company, also the ones that look like an address.
      for (const name of ['lingopath.example', 'site lingopath.example', 'name lingopath.example']) expect((await ask(name)).body.state).toBe('no-site');
    }
    expect(reader.lookFor).toHaveBeenCalledTimes(4);
    vi.setSystemTime(NOW + 600_000);
    await send({ site: 'lingopath.example' });
    expect(reader.lookFor).toHaveBeenCalledTimes(5);
  });

  it('count together for one sender', async () => {
    for (let at = 0; at < 6; at += 1) {
      expect((await ask(`Company ${at}`)).status).toBe(200);
      expect((await send({ site: `company${at}.example` })).status).toBe(200);
    }
    expect(await send({ site: 'onemore.example' })).toMatchObject(LATER);
    expect(await ask('One more')).toMatchObject(LATER);
  });
});

/** The function with its real way of asking pages. Only the internet is made up: its names, and one website behind them. */
describe.each([['a name', { name: 'Inside' }], ['a typed address', { site: 'inside.example' }]])('an outsider who tries to get inside with %s', (_, body) => {
  let site;
  let arrived;
  let answerWith;
  let addresses;
  let pages;
  const again = () => { vi.setSystemTime(Date.now() + 600_000); return send(body); };

  beforeEach(async () => {
    arrived = [];
    pages = [];
    answerWith = (req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('hi');
    site = http.createServer((req, res) => { arrived.push(req.headers.host + req.url); answerWith(req, res); });
    await new Promise((done) => { site.listen(0, '127.0.0.1', done); });
    const { makeGet } = await vi.importActual('../local-notifier/prices/fetching.mjs');
    const lookUp = (host, options, done) => {
      const turns = addresses[host] ?? (host.endsWith('.victim.example') ? [['93.184.215.14']] : undefined);
      if (!turns) return setImmediate(done, new Error('unknown'));
      const now = turns.length > 1 ? turns.shift() : turns[0];
      return setImmediate(done, null, now.map((address) => ({ address, family: net.isIP(address) })));
    };
    // Whatever passes the check ends at the website here. So if there were a hole, something would arrive.
    const connect = (options) => net.connect({
      ...options,
      port: site.address().port,
      lookup: (host, asks, done) => options.lookup(host, asks, (error) => {
        if (error) return done(error);
        return asks.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4);
      })
    });
    fetching.get.mockImplementation(makeGet({ lookUp, connect }));
    // A reader that trusts what it is told: it asks the home page and one more.
    reader.lookFor.mockImplementation(async (asked, { get }) => {
      const host = asked.site ?? `${asked.name.toLowerCase()}.example`;
      for (const path of ['', 'student']) pages.push(await get(`https://${host}/${path}`, { mayFollow: () => true }));
      return pages.at(-2).status === 200 ? { state: 'nothing', site: host, pages: 1 } : { state: 'no-site' };
    });
  });
  afterEach(async () => {
    site.closeAllConnections();
    await new Promise((done) => { site.close(done); });
  });

  it.each([
    ['this machine', ['127.0.0.1']], ['this machine in IPv6', ['::1']], ['this machine written inside IPv6', ['::ffff:127.0.0.1']],
    ['the cloud itself', ['169.254.169.254']], ['the cloud itself in IPv6', ['fd00:ec2::254']], ['a private network', ['10.0.0.5']],
    ['a private network through NAT64', ['64:ff9b::a00:5']], ['a public address and a private one', ['93.184.215.14', '192.168.1.1']]
  ])('finds no website when the host leads to %s', async (__, leadsTo) => {
    addresses = { 'inside.example': [leadsTo] };
    expect(await send(body)).toMatchObject({ status: 200, body: { state: 'no-site' } });
    expect(pages.map(({ status }) => status)).toEqual([0, 0]);
    expect(arrived).toEqual([]);
  });

  it('gets the very same answer for a host with nothing behind it', async () => {
    addresses = { 'inside.example': [['10.0.0.5']] };
    const inside = await send(body);
    addresses = {};
    expect(await again()).toEqual(inside);
    expect(inside.body).toEqual({ state: 'no-site' });
  });

  it('gets nothing more when the host answers public first and private after', async () => {
    addresses = { 'inside.example': [['93.184.215.14'], ['127.0.0.1']] };
    expect((await send(body)).body).toMatchObject({ state: 'nothing', pages: 1 });
    expect(pages.map(({ status }) => status)).toEqual([200, 0]);
    expect(arrived).toEqual(['inside.example/']);
    expect((await again()).body).toEqual({ state: 'no-site' });
    expect(arrived).toHaveLength(1);
  });

  it.each([
    'https://private.example/', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://169.254.169.254/latest/meta-data/',
    'https://localhost/', 'http://private.example/', 'http://127.0.0.1/', 'http://inside.example:8080/', 'https://inside.example:8443/', 'file:///etc/passwd'
  ])('is not sent on to %s', async (location) => {
    addresses = { 'inside.example': [['93.184.215.14']], 'private.example': [['172.16.0.9']] };
    answerWith = (req, res) => res.writeHead(302, { location }).end();
    expect((await send(body)).body).toEqual({ state: 'no-site' });
    expect(arrived).toEqual(['inside.example/', 'inside.example/student']);
  });

  it('cannot turn a look into many requests to somebody else', async () => {
    addresses = { 'inside.example': [['93.184.215.14']] };
    let next = 0;
    answerWith = (req, res) => { next += 1; res.writeHead(302, { location: `https://a${next}.victim.example/` }).end(); };
    reader.lookFor.mockImplementation(async (asked, { get }) => {
      await Promise.all(Array.from({ length: 14 }, (__, at) => get(`https://inside.example/${at}`, { mayFollow: () => true })));
      return { state: 'no-site' };
    });
    // Twelve looks at once and one after the other, each with another question, as the sender of them would try it.
    const ways = Array.from({ length: 12 }, (__, at) => send(body.site ? { site: `a${at}.victim.example` } : { name: `Inside ${'abcdefghijkl'[at]}` }));
    await Promise.all(ways);
    expect(reader.lookFor).toHaveBeenCalledTimes(2);
    expect(arrived.length).toBeLessThanOrEqual(60);
    // At most 6 hosts for a look: the one that was asked, and five of the other one.
    expect(new Set(arrived.map((one) => one.split('/')[0]).filter((host) => host.endsWith('victim.example'))).size).toBeLessThanOrEqual(10);
  });

  /** A reader that reads the rules of a host before it lets anybody go there. These hosts forbid everything or nothing. */
  const careful = async (asked, { get }) => {
    const host = asked.site ?? `${asked.name.toLowerCase()}.example`;
    const rules = new Map();
    const mayFollow = async (url) => {
      const { host: next } = new URL(url);
      if (!rules.has(next)) rules.set(next, get(`https://${next}/robots.txt`));
      return !(await rules.get(next)).text.includes('Disallow: /');
    };
    for (let at = 0; at < 3; at += 1) pages.push(await get(`https://${host}/${at}`, { mayFollow }));
    return { state: 'refuses', site: 'inside.example' };
  };

  it('is never sent on to a host whose rules forbid it: only the rules are read there, and once', async () => {
    addresses = { 'inside.example': [['93.184.215.14']] };
    reader.lookFor.mockImplementation(careful);
    answerWith = (req, res) => {
      if (req.url === '/robots.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end(req.headers.host.startsWith('no.') ? 'User-agent: *\nDisallow: /' : 'User-agent: *\nAllow: /');
      const next = { 'inside.example': 'https://yes.victim.example/', 'yes.victim.example': 'https://no.victim.example/secret' }[req.headers.host];
      return res.writeHead(302, { location: next }).end();
    };
    expect((await send(body)).body).toEqual({ state: 'refuses', site: 'inside.example' });
    expect(pages).toEqual(Array(3).fill({ status: 0, url: 'https://no.victim.example/secret', type: '', text: '', forbidden: true }));
    expect(arrived.filter((one) => one.startsWith('no.'))).toEqual(['no.victim.example/robots.txt']);
    // Two requests for each page, and the rules of two hosts: all of it counts as sent.
    expect(arrived).toHaveLength(3 * 2 + 2);
    // A no from the rules is final, so the answer is kept.
    await send(body);
    expect(reader.lookFor).toHaveBeenCalledTimes(1);
  });

  it('pays for the rules from the same budget', async () => {
    addresses = { 'inside.example': [['93.184.215.14']] };
    let next = 0;
    answerWith = (req, res) => {
      if (req.url === '/robots.txt') return res.writeHead(200, { 'content-type': 'text/plain' }).end('');
      next += 1;
      return res.writeHead(302, { location: `https://a${next}.victim.example/` }).end();
    };
    reader.lookFor.mockImplementation(async (asked, { get }) => {
      const mayFollow = async (url) => (await get(`https://${new URL(url).host}/robots.txt`)).status === 200;
      for (let at = 0; at < 14; at += 1) pages.push(await get(`https://inside.example/${at}`, { mayFollow }));
      return { state: 'no-site' };
    });
    expect((await send(body)).status).toBe(200);
    expect(arrived.length).toBeLessThanOrEqual(30);
    expect(new Set(arrived.map((one) => one.split('/')[0])).size).toBeLessThanOrEqual(6);
    expect(fetching.get.mock.calls.length).toBe(14);
  });

  it('is asked with https where a site still sends on to http', async () => {
    addresses = { 'inside.example': [['93.184.215.14']] };
    answerWith = (req, res) => (req.url === '/home' ? res.writeHead(200, { 'content-type': 'text/html' }).end('hi') : res.writeHead(301, { location: 'http://inside.example/home' }).end());
    expect((await send(body)).body).toMatchObject({ state: 'nothing', pages: 1 });
    expect(pages.map(({ url }) => url)).toEqual(['https://inside.example/home', 'https://inside.example/home']);
  });

  it('does reach an open website, so the refusals above are no accident', async () => {
    addresses = { 'inside.example': [['93.184.215.14']] };
    expect((await send(body)).body).toEqual({ state: 'nothing', site: 'inside.example', pages: 1, read: '2027-01-01T22:19:30.000Z' });
    expect(arrived).toEqual(['inside.example/', 'inside.example/student']);
  });
});

it('may run for 20 seconds on the server, longer than one look', () => {
  expect(JSON.parse(readFileSync('vercel.json', 'utf8')).functions['api/price-check.js']).toEqual({ maxDuration: 20 });
});
