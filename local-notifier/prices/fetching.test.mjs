// @vitest-environment node
import http from 'node:http';
import net from 'node:net';
import { Duplex, Readable } from 'node:stream';
import zlib from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE, isPublic, makeGet, openUrl } from './fetching.mjs';

const PUBLIC = '93.184.215.14';
const noAnswer = (url) => ({ status: 0, url, type: '', text: '' });
/** No answer either, but asking again may give one. */
const notNow = (url) => ({ ...noAnswer(url), again: true });

/** One small website on this machine. Every test says what it answers. */
let answerWith;
let asked;
let arrived;
let port;
const site = http.createServer((req, res) => {
  asked.push({ host: req.headers.host, path: req.url, headers: req.headers });
  answerWith(req, res);
});
site.on('connection', () => { arrived += 1; });
site.on('clientError', (_, socket) => socket.destroy());

beforeAll(async () => {
  await new Promise((done) => { site.listen(0, '127.0.0.1', done); });
  port = site.address().port;
});
afterAll(async () => {
  site.closeAllConnections();
  await new Promise((done) => { site.close(done); });
});

const page = (text, headers = {}) => (_, res) => { res.writeHead(200, { 'content-type': 'text/html', ...headers }).end(text); };

/** The made-up names of the internet: each look-up takes the next addresses, and the last ones stay. */
let names;
let lookedUp;
const lookUp = (host, options, done) => {
  lookedUp.push(host);
  const turns = names[host];
  if (!turns) return setImmediate(done, Object.assign(new Error('unknown'), { code: 'ENOTFOUND' }));
  const addresses = turns.length > 1 ? turns.shift() : turns[0];
  return setImmediate(done, null, addresses.map((address) => ({ address, family: net.isIP(address) })));
};

/** The real socket of Node with only the port changed. If the check had a hole, the website would be reached. */
const throughTheRealSocket = (options) => net.connect({ ...options, port });
/** The same, but what has passed the check ends at the website of this test instead of the internet. */
const toTheSite = (options) => net.connect({
  ...options,
  port,
  lookup: (host, asks, done) => options.lookup(host, asks, (error) => {
    if (error) return done(error);
    return asks.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4);
  })
});

/** With a reader that says yes to every hop. What happens without one, and after a no, has its own tests. */
const get = (url, more) => makeGet({ lookUp, connect: toTheSite })(url, { mayFollow: () => true, ...more });

beforeEach(() => {
  asked = [];
  arrived = 0;
  lookedUp = [];
  names = { 'shop.example': [[PUBLIC]], 'www.shop.example': [[PUBLIC]] };
  answerWith = page('<p>Students pay less.</p>');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('which machines may be asked', () => {
  it.each([
    '0.0.0.0', '0.1.2.3', '10.0.0.1', '10.255.255.255', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.255.0.1',
    '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1',
    '198.18.0.1', '198.19.255.255', '198.51.100.7', '203.0.113.9', '224.0.0.1', '239.255.255.255', '240.0.0.1',
    '255.255.255.255', '168.63.129.16',
    '::', '::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', '::ffff:a00:1', '::ffff:8.8.8.8', '::10.0.0.1', '::ffff:0:10.0.0.1',
    '64:ff9b::a00:1', '64:ff9b::10.0.0.1', '64:ff9b:1::1', '100::1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%en0',
    'fec0::1', 'ff02::1', '2001::1', '2001:0:a00:1::', '2001:2::1', '2001:10::1', '2001:20::1', '2001:db8::1',
    '2002:a00:1::', '3fff::1', '5f00::1', '0:0:0:0:0:0:0:1',
    '', 'localhost', '2130706433', '0x7f.1', '127.1', '010.0.0.1', undefined, null
  ])('not %s', (address) => {
    expect(isPublic(address)).toBe(false);
  });

  it.each([
    PUBLIC, '8.8.8.8', '1.1.1.1', '11.0.0.1', '100.63.255.255', '100.128.0.1', '172.15.0.1', '172.32.0.1', '192.167.1.1',
    '169.253.0.1', '223.255.255.255', '168.63.129.15', '168.63.129.17', '2606:4700:4700::1111', '2001:4860:4860::8888', '2a00:1450:4001::1'
  ])('but %s', (address) => {
    expect(isPublic(address)).toBe(true);
  });
});

describe('which addresses may be asked', () => {
  it.each([
    'http://shop.example/', 'ftp://shop.example/', 'file:///etc/passwd', 'data:text/html,hi', 'javascript:alert(1)',
    'https://shop.example:8443/', 'https://shop.example:80/', 'https://ann@shop.example/', 'https://ann:word@shop.example/',
    'https://:word@shop.example/', 'https://shop.example@127.0.0.1/',
    'https://127.0.0.1/', 'https://127.1/', 'https://2130706433/', 'https://0x7f.1/', 'https://0x7f000001/', 'https://0177.0.0.1/',
    'https://017700000001/', 'https://127.0.0.1./', 'https://１２７.０.０.１/', 'https://127。0。0。1/', 'https://%31%32%37.0.0.1/',
    'https://169.254.169.254/latest/meta-data/', 'https://8.8.8.8/', 'https://[::1]/', 'https://[::ffff:10.0.0.1]/',
    'https://[fd00:ec2::254]/', 'https://[2606:4700:4700::1111]/',
    'https://localhost/', 'https://LOCALHOST/', 'https://localhost./', 'https://intranet/', 'https://shop.example./', 'https://shop..example/',
    `https://shop.example/${'a'.repeat(PAGE.address)}`, '', 'shop.example', '//shop.example/', undefined, null, 7, {}
  ])('not %s', async (url) => {
    expect(openUrl(url)).toBe(null);
    expect(await get(url)).toEqual(noAnswer(String(url)));
    expect(lookedUp).toEqual([]);
    expect(arrived).toBe(0);
  });

  it('but a name with a dot, on the usual port', () => {
    expect(openUrl('https://Shop.Example:443/Plans?a=1#top').href).toBe('https://shop.example/Plans?a=1');
    expect(openUrl('https://7-eleven.example/').hostname).toBe('7-eleven.example');
    expect(openUrl('https://münchen.example/').hostname).toBe('xn--mnchen-3ya.example');
    expect(openUrl('https://shop.xn--p1ai/').hostname).toBe('shop.xn--p1ai');
  });
});

describe('a name that leads inside', () => {
  it.each([
    ['this machine', ['127.0.0.1']],
    ['this machine, in IPv6', ['::1']],
    ['this machine, written inside IPv6', ['::ffff:127.0.0.1']],
    ['the cloud itself', ['169.254.169.254']],
    ['a private network', ['10.0.0.5']],
    ['a public address and a private one', [PUBLIC, '127.0.0.1']],
    ['nothing at all', []]
  ])('is refused by the real socket of Node when it leads to %s', async (_, addresses) => {
    names['inside.example'] = [addresses];
    expect(await makeGet({ lookUp, connect: throughTheRealSocket })('https://inside.example/')).toEqual(noAnswer('https://inside.example/'));
    expect(lookedUp).toEqual(['inside.example']);
    expect(arrived).toBe(0);
  });

  it('is refused by the connection that the server really uses', async () => {
    names['inside.example'] = [['127.0.0.1']];
    expect(await makeGet({ lookUp })('https://inside.example/')).toEqual(noAnswer('https://inside.example/'));
    expect(lookedUp).toEqual(['inside.example']);
  });

  it('gives the socket of Node one address too, when it asks for one', async () => {
    let options;
    await makeGet({ lookUp, connect: (given) => { options = given; return toTheSite(given); } })('https://shop.example/');
    const one = await new Promise((done) => { options.lookup('shop.example', { family: 0 }, (...found) => done(found)); });
    expect(one).toEqual([null, PUBLIC, 4]);
  });

  it('is looked up once for a connection, so there is no other answer between the check and the use', async () => {
    names['turning.example'] = [[PUBLIC], ['127.0.0.1']];
    expect((await get('https://turning.example/')).status).toBe(200);
    expect(lookedUp).toEqual(['turning.example']);
    // The second time it answers with a private address, and the one from before is not remembered.
    expect((await get('https://turning.example/')).status).toBe(0);
    expect(arrived).toBe(1);
  });

  it('is checked again on every hop, also on the same name', async () => {
    names['turning.example'] = [[PUBLIC], ['10.0.0.1']];
    answerWith = (_, res) => { res.writeHead(302, { location: '/next' }).end(); };
    expect((await get('https://turning.example/')).status).toBe(0);
    expect(asked.map(({ path }) => path)).toEqual(['/']);
  });

  it.each([
    ['NODE_TLS_REJECT_UNAUTHORIZED', '0'], ['HTTPS_PROXY', 'http://127.0.0.1:9'], ['NODE_USE_ENV_PROXY', '1'], ['NODE_ENV', 'development']
  ])('stays refused, and a site stays checked, whatever %s says', async (name, value) => {
    vi.stubEnv(name, value);
    names['inside.example'] = [['127.0.0.1']];
    let options;
    const connect = (given) => { options = given; return throughTheRealSocket(given); };
    expect((await makeGet({ lookUp, connect })('https://inside.example/')).status).toBe(0);
    expect(options).toMatchObject({ host: 'inside.example', port: 443, servername: 'inside.example', rejectUnauthorized: true });
    expect(arrived).toBe(0);
  });
});

describe('being sent on', () => {
  const hops = (...to) => {
    const left = [...to];
    answerWith = (req, res) => {
      if (left.length) res.writeHead(301, { location: left.shift() }).end('moved');
      else page('<p>Here.</p>')(req, res);
    };
  };

  it('goes along three times and says where it ended', async () => {
    hops('https://www.shop.example/', '/us', 'plans#all');
    expect(await get('https://shop.example/')).toEqual({ status: 200, url: 'https://www.shop.example/plans', type: 'text/html', text: '<p>Here.</p>' });
    expect(asked.map(({ host, path }) => host + path)).toEqual(['shop.example/', 'www.shop.example/', 'www.shop.example/us', 'www.shop.example/plans']);
  });

  it('does not go along a fourth time', async () => {
    hops('/1', '/2', '/3', '/4');
    expect(await get('https://shop.example/')).toEqual(noAnswer('https://shop.example/'));
    expect(asked).toHaveLength(4);
  });

  it.each([
    'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://169.254.169.254/latest/meta-data/',
    'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'http://localhost/', 'http://intranet/', 'http://inside.example/',
    'http://shop.example:8080/', 'http://ann:word@shop.example/', 'ftp://shop.example/', 'https://localhost/', 'https://intranet/', 'https://shop.example:8080/', 'https://ann:word@shop.example/', '//10.0.0.1/',
    'file:///etc/passwd', 'https://inside.example/', ''
  ])('does not go to "%s"', async (location) => {
    names['inside.example'] = [['192.168.0.1']];
    hops(location);
    expect(await get('https://shop.example/')).toEqual(noAnswer('https://shop.example/'));
    expect(asked).toHaveLength(1);
  });

  it('asks with https where a site still writes http, and counts it as a hop', async () => {
    hops('http://www.shop.example/home', 'http://shop.example:443/plans');
    const opened = [];
    const mayAsk = vi.fn(() => true);
    const connect = (options) => { opened.push(`${options.host}:${options.port}`); return toTheSite(options); };
    expect(await makeGet({ lookUp, connect })('https://shop.example/', { mayAsk, mayFollow: () => true })).toEqual({ status: 200, url: 'https://shop.example/plans', type: 'text/html', text: '<p>Here.</p>' });
    expect(opened).toEqual(['shop.example:443', 'www.shop.example:443', 'shop.example:443']);
    expect(mayAsk).toHaveBeenCalledTimes(3);
    // Only a hop: the first address is asked as it is, or not at all.
    expect(await get('http://shop.example/')).toStrictEqual(noAnswer('http://shop.example/'));
  });

  it('does not run in a circle when a site sends https back to http', async () => {
    answerWith = (_, res) => res.writeHead(301, { location: 'http://shop.example/' }).end();
    expect(await get('https://shop.example/')).toStrictEqual(noAnswer('https://shop.example/'));
    expect(asked).toHaveLength(4);
  });

  it('asks before every hop whether that host may still be asked', async () => {
    hops('https://www.shop.example/', 'https://victim.example/');
    names['victim.example'] = [[PUBLIC]];
    const mayAsk = vi.fn((host) => host !== 'victim.example');
    expect(await get('https://shop.example/', { mayAsk })).toStrictEqual(noAnswer('https://shop.example/'));
    expect(mayAsk.mock.calls.flat()).toEqual(['shop.example', 'www.shop.example', 'victim.example']);
    expect(lookedUp).not.toContain('victim.example');
  });
});

describe('the rules of a host are read before anybody is sent on to it', () => {
  const start = 'https://shop.example/';
  const forbidden = (url) => ({ status: 0, url, type: '', text: '', forbidden: true });
  const sendOn = (...to) => {
    const left = [...to];
    answerWith = (req, res) => (left.length ? res.writeHead(302, { location: left.shift() }).end() : page('<p>Here.</p>')(req, res));
  };
  beforeEach(() => {
    for (const host of ['a.example', 'b.example', 'c.example', 'victim.example']) names[host] = [[PUBLIC]];
    names['inside.example'] = [['10.0.0.1']];
  });

  it('asks the reader for each address of a chain of three, before anything is opened there', async () => {
    sendOn('http://a.example/one#top', 'https://b.example/two', '/three');
    const opened = [];
    const order = [];
    const connect = (options) => { opened.push(options.host); order.push(`open ${options.host}`); return toTheSite(options); };
    const mayFollow = async (url) => {
      order.push(`may ${url}`);
      await new Promise((done) => { setTimeout(done, 20); });
      return true;
    };
    expect(await makeGet({ lookUp, connect })(start, { mayFollow })).toStrictEqual({ status: 200, url: 'https://b.example/three', type: 'text/html', text: '<p>Here.</p>' });
    expect(order).toEqual([
      'open shop.example', 'may https://a.example/one', 'open a.example', 'may https://b.example/two', 'open b.example', 'may https://b.example/three', 'open b.example'
    ]);
  });

  it('never asks a host after a no, and says which address that was', async () => {
    sendOn('https://a.example/one', 'https://victim.example/two?x=1', '/three');
    const mayAsk = vi.fn(() => true);
    expect(await get(start, { mayAsk, mayFollow: (url) => !url.includes('victim') })).toStrictEqual(forbidden('https://victim.example/two?x=1'));
    expect(lookedUp).toEqual(['shop.example', 'a.example']);
    expect(asked.map(({ host }) => host)).toEqual(['shop.example', 'a.example']);
    // What was not asked is not counted as a request either.
    expect(mayAsk).toHaveBeenCalledTimes(2);
  });

  it('can say no to another page of the same host', async () => {
    sendOn('/private');
    expect(await get(start, { mayFollow: (url) => !url.endsWith('/private') })).toStrictEqual(forbidden('https://shop.example/private'));
    expect(asked).toHaveLength(1);
  });

  it('goes on to nowhere when there is nobody to ask', async () => {
    sendOn('https://victim.example/');
    expect(await makeGet({ lookUp, connect: toTheSite })(start)).toStrictEqual(forbidden('https://victim.example/'));
    sendOn('/home');
    expect(await makeGet({ lookUp, connect: toTheSite })(start, { mayFollow: undefined })).toStrictEqual(forbidden('https://shop.example/home'));
    expect(asked).toHaveLength(2);
    expect(lookedUp).not.toContain('victim.example');
  });

  it.each([
    ['throws', () => { throw new Error('no'); }], ['fails', () => Promise.reject(new Error('no'))], ['says nothing', () => undefined],
    ['says something else than yes', () => 'yes'], ['says 1', async () => 1], ['gives an object', () => ({ allow: true })], ['is no function', true], ['is nothing', null]
  ])('takes it for a no when the reader %s', async (_, mayFollow) => {
    sendOn('https://victim.example/');
    expect(await get(start, { mayFollow })).toStrictEqual(forbidden('https://victim.example/'));
    expect(lookedUp).toEqual(['shop.example']);
  });

  it('asks nobody about the first address, or about one that is refused anyway', async () => {
    const mayFollow = vi.fn(() => true);
    await get(start, { mayFollow });
    for (const location of ['https://127.0.0.1/', 'http://localhost/', 'https://shop.example:8080/', 'ftp://shop.example/', '']) {
      sendOn(location);
      expect(await get(start, { mayFollow })).toStrictEqual(noAnswer(start));
    }
    expect(mayFollow).not.toHaveBeenCalled();
    // And not about a fourth hop, which is never made.
    sendOn('/1', '/2', '/3', '/4');
    expect(await get(start, { mayFollow })).toStrictEqual(noAnswer(start));
    expect(mayFollow.mock.calls.flat()).toEqual(['/1', '/2', '/3'].map((path) => `https://shop.example${path}`));
  });

  it('reaches no machine inside, whatever the reader says', async () => {
    sendOn('https://inside.example/');
    expect(await makeGet({ lookUp, connect: throughTheRealSocket })('https://inside.example/', { mayFollow: () => true })).toStrictEqual(noAnswer('https://inside.example/'));
    expect(await get(start, { mayFollow: () => true })).toStrictEqual(noAnswer(start));
    expect(asked).toHaveLength(1);
  });

  it('lets the reader ask for the rules with the same get meanwhile, with hops of its own', async () => {
    const rules = { 'shop.example/': 'https://a.example/', 'a.example/': 'https://b.example/', 'b.example/': 'https://c.example/' };
    answerWith = (req, res) => {
      const { host } = req.headers;
      const isRules = req.url.startsWith('/robots.txt');
      // The rules of every host need three hops themselves.
      const hop = Number(req.url.split('?')[1] ?? 0);
      const next = isRules ? hop < 3 && `/robots.txt?${hop + 1}` : rules[host + req.url];
      if (next) res.writeHead(302, { location: next }).end();
      else page('hi')(req, res);
    };
    const read = [];
    const mayFollow = async (url) => {
      const one = await get(`https://${new URL(url).host}/robots.txt`, { mayFollow: () => true });
      read.push([one.status, one.url]);
      return one.status === 200;
    };
    expect(await get(start, { mayFollow })).toMatchObject({ status: 200, url: 'https://c.example/' });
    expect(read).toEqual(['a', 'b', 'c'].map((host) => [200, `https://${host}.example/robots.txt?3`]));
    expect(asked).toHaveLength(4 + 3 * 4);
  });
});

describe('what is sent and what is read', () => {
  it('says what kind of program it is and nothing about who asked', async () => {
    answerWith = page('hi', { 'set-cookie': 'who=ann' });
    await get('https://shop.example/');
    await get('https://shop.example/');
    expect(asked).toHaveLength(2);
    for (const { headers } of asked) {
      expect(headers).toEqual({
        host: 'shop.example', connection: 'close', 'user-agent': 'price-page-check/1.0',
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8',
        'accept-language': 'en-US,en', 'accept-encoding': 'gzip, deflate, br'
      });
    }
  });

  it.each([['gzip', zlib.gzipSync], ['x-gzip', zlib.gzipSync], ['deflate', zlib.deflateSync], ['br', zlib.brotliCompressSync], ['identity', Buffer.from]])(
    'unpacks %s', async (packing, pack) => {
      answerWith = page(pack(Buffer.from('Students pay 5 € less.')), { 'content-encoding': packing, 'content-type': 'Text/HTML; charset=UTF-8' });
      expect(await get('https://shop.example/a')).toEqual({ status: 200, url: 'https://shop.example/a', type: 'text/html', text: 'Students pay 5 € less.' });
    });

  it('reads the alphabet that the site names, and UTF-8 when it names an unknown one', async () => {
    answerWith = page(Buffer.from([0x35, 0x20, 0xa4]), { 'content-type': 'text/plain; charset="iso-8859-15"' });
    expect((await get('https://shop.example/')).text).toBe('5 €');
    answerWith = page('5 €', { 'content-type': 'text/plain; charset=klingon' });
    expect((await get('https://shop.example/')).text).toBe('5 €');
  });

  it.each(['text/html', 'application/xhtml+xml', 'text/plain', 'application/json'])('reads %s', async (type) => {
    answerWith = page('{}', { 'content-type': type });
    expect(await get('https://shop.example/')).toMatchObject({ status: 200, type, text: '{}' });
  });

  it.each(['image/png', 'application/pdf', 'application/octet-stream', 'text/javascript', 'video/mp4', 'text/html, image/png', ''])(
    'refuses the kind "%s"', async (type) => {
      answerWith = page('x', { 'content-type': type });
      expect(await get('https://shop.example/')).toEqual(noAnswer('https://shop.example/'));
    });

  it.each(['zstd', 'gzip, gzip', 'constructor', 'compress'])('refuses the packing "%s"', async (packing) => {
    answerWith = page(zlib.gzipSync('x'), { 'content-encoding': packing });
    expect((await get('https://shop.example/')).status).toBe(0);
  });

  it.each([404, 403, 401, 429, 500, 503])('tells a %s and reads nothing of its page', async (status) => {
    answerWith = (_, res) => { res.writeHead(status, { 'content-type': 'image/png' }); Readable.from(endless()).pipe(res); };
    expect(await get('https://shop.example/a')).toEqual({ status, url: 'https://shop.example/a', type: 'image/png', text: '' });
  });
});

/** Pieces of a page that never ends. */
function* endless(piece = Buffer.alloc(65_536, 'a')) {
  for (;;) yield piece;
}

describe('a site that means harm or is broken', () => {
  /** Waits until the website sees that we have hung up. */
  const hungUp = () => new Promise((done) => { site.once('connection', (socket) => socket.once('close', done)); });

  it('gives the first part of a page over the limit and says so, and only then', async () => {
    const whole = { status: 200, url: 'https://shop.example/', type: 'text/html', text: 'a'.repeat(PAGE.bytes) };
    answerWith = page('a'.repeat(PAGE.bytes));
    // `toEqual` would not see a `cut` that is there but undefined.
    expect(await get('https://shop.example/')).toStrictEqual(whole);
    answerWith = page('a'.repeat(PAGE.bytes) + 'b');
    expect(await get('https://shop.example/')).toStrictEqual({ ...whole, cut: true });
    answerWith = (_, res) => res.writeHead(206, { 'content-type': 'text/html' }).end('a'.repeat(PAGE.bytes + 1));
    expect(await get('https://shop.example/')).toStrictEqual({ ...whole, status: 206, cut: true });
  });

  it.each([['gzip', zlib.gzipSync], ['deflate', zlib.deflateSync], ['br', zlib.brotliCompressSync]])('does the same after unpacking %s', async (packing, pack) => {
    answerWith = page(pack('a'.repeat(PAGE.bytes)), { 'content-encoding': packing });
    const whole = await get('https://shop.example/');
    expect([whole.text.length, 'cut' in whole]).toEqual([PAGE.bytes, false]);
    answerWith = page(pack('a'.repeat(PAGE.bytes) + 'b'), { 'content-encoding': packing });
    expect(await get('https://shop.example/')).toStrictEqual({ ...whole, cut: true });
  });

  it('gives the first part also when the packing makes nothing smaller', async () => {
    answerWith = page(zlib.gzipSync('a'.repeat(PAGE.bytes * 1.5), { level: 0 }), { 'content-encoding': 'gzip' });
    expect(await get('https://shop.example/')).toMatchObject({ status: 200, cut: true });
  });

  it.each([
    ['one of two bytes', 'utf-8', 'é', 1], ['one of three', 'utf-8', '€', 1], ['two of three', 'utf-8', '€', 2], ['three of four', 'utf-8', '😀', 3],
    // The limit is an even number, so a letter of two bytes is never halved here, but a pair of them is.
    ['half a pair', 'utf-16le', '😀', 2]
  ])('leaves out a last letter of which only %s is there, in %s', async (_, charset, letter, kept) => {
    const packed = (text) => Buffer.from(text, charset);
    const before = Buffer.concat([packed('a'), Buffer.alloc(PAGE.bytes - kept - packed('a').length, packed('a'))]);
    answerWith = page(Buffer.concat([before, packed(letter), packed('b')]), { 'content-type': `text/html; charset=${charset}` });
    const { text, cut } = await get('https://shop.example/');
    expect(cut).toBe(true);
    expect(text.slice(-3)).toBe('aaa');
    expect(text).toHaveLength(Math.floor((PAGE.bytes - kept) / packed('a').length));
  });

  it('keeps the broken sign for a page that is broken itself and was not cut', async () => {
    answerWith = page(Buffer.from([0x61, 0xe2, 0x82]));
    expect((await get('https://shop.example/')).text).toBe('a\ufffd');
  });

  it.each([['identity', null], ['gzip', zlib.createGzip], ['deflate', zlib.createDeflate], ['br', () => zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } })]])(
    'hangs up on a page without an end, packed as %s', async (packing, pack) => {
      const gone = hungUp();
      answerWith = (_, res) => {
        res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': packing });
        const source = Readable.from(endless());
        if (pack) source.pipe(pack()).pipe(res); else source.pipe(res);
        res.on('close', () => source.destroy());
      };
      const { text, cut } = await get('https://shop.example/');
      expect([text.length, cut]).toEqual([PAGE.bytes, true]);
      await gone;
    });

  /** A made-up connection that never ends. It hands out a piece only when somebody pulls, and counts the bytes. */
  const counted = (head, piece) => {
    const seen = { pulled: 0 };
    let isAsked = false;
    const give = () => {
      seen.pulled += piece.length;
      seen.socket.push(piece);
    };
    seen.socket = new Duplex({
      read() { if (isAsked) setImmediate(() => { if (!seen.socket.destroyed) give(); }); },
      write(_, __, done) {
        if (!isAsked) {
          isAsked = true;
          if (head) seen.socket.push(head);
        }
        done();
      }
    });
    return seen;
  };
  const headOf = (packing, more = '') => `HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Encoding: ${packing}\r\n${more}\r\n`;
  const many = (text) => Buffer.from(text.repeat(Math.ceil(16_384 / text.length)));
  /** What may already be on its way through the pipes when the limit is reached. */
  const ON_ITS_WAY = 300_000;

  it.each([
    ['a huge page', 'identity', Buffer.alloc(16_384, 'a'), PAGE.bytes + ON_ITS_WAY],
    // Every piece of ten thousand bytes unpacks to ten million letters.
    ['a packed bomb', 'gzip', zlib.gzipSync(Buffer.alloc(10_000_000, 'a')), ON_ITS_WAY]
  ])('pulls nothing more of %s after the limit', async (_, packing, piece, most) => {
    const seen = counted(headOf(packing), piece);
    const { text, cut } = await makeGet({ lookUp, connect: () => seen.socket })('https://shop.example/');
    const atTheEnd = seen.pulled;
    expect([text.length, cut]).toEqual([PAGE.bytes, true]);
    expect(seen.socket.destroyed).toBe(true);
    expect(atTheEnd).toBeLessThan(most);
    await new Promise((done) => { setTimeout(done, 100); });
    expect(seen.pulled).toBe(atTheEnd);
  });

  it.each([
    // The head of a gzip file may hold a file name of any length, so this is all packing and no letter.
    ['a packed answer without a letter', Buffer.concat([Buffer.from(headOf('gzip')), Buffer.from([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3])]), many('a'), PAGE.rawBytes],
    ['packed files with nothing inside', headOf('gzip'), Buffer.concat(Array(800).fill(zlib.gzipSync(''))), PAGE.rawBytes],
    ['a page sent one letter at a time', headOf('identity', 'Transfer-Encoding: chunked\r\n'), many('1\r\na\r\n'), PAGE.wrapping * 1.2],
    ['a packed page sent one letter at a time', headOf('gzip', 'Transfer-Encoding: chunked\r\n') + 'a\r\n\x1f\x8b\x08\x08\0\0\0\0\0\x03\r\n', many('1\r\na\r\n'), PAGE.wrapping * 1.2],
    ['answers that say the real one comes later', '', many('HTTP/1.1 103 Early Hints\r\nLink: </a>\r\n\r\n'), 0],
    ['a few such answers with very long heads', '', Buffer.from(`HTTP/1.1 103 Early Hints\r\nLink: ${'a'.repeat(15_000)}\r\n\r\n`), 11 * 16_384]
  ])('hangs up for good on %s without an end', async (_, head, piece, most) => {
    const seen = counted(typeof head === 'string' ? Buffer.from(head, 'latin1') : head, piece);
    // Asking again would give the same, so it does not say `again`.
    expect(await makeGet({ lookUp, connect: () => seen.socket })('https://shop.example/')).toStrictEqual(noAnswer('https://shop.example/'));
    const atTheEnd = seen.pulled;
    expect(seen.socket.destroyed).toBe(true);
    expect(atTheEnd).toBeLessThan(most + ON_ITS_WAY / 4);
    await new Promise((done) => { setTimeout(done, 50); });
    expect(seen.pulled).toBe(atTheEnd);
  });

  it('waits for the real answer after ten that say it comes later, and not after eleven', async () => {
    const after = (notes) => (req) => req.socket.end('HTTP/1.1 103 Early Hints\r\n\r\n'.repeat(notes) + 'HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 2\r\n\r\nhi');
    answerWith = after(PAGE.notes);
    expect(await get('https://shop.example/')).toMatchObject({ status: 200, text: 'hi' });
    answerWith = after(PAGE.notes + 1);
    expect(await get('https://shop.example/')).toStrictEqual(noAnswer('https://shop.example/'));
  });

  it('takes a real page that comes in many small pieces', async () => {
    answerWith = (_, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      for (let at = 0; at < 5000; at += 1) res.write('a'.repeat(200));
      res.end();
    };
    const { status, text } = await get('https://shop.example/');
    expect([status, text.length]).toEqual([200, 1_000_000]);
  });

  it.each([
    ['hangs up before it answers', notNow, (req) => req.socket.destroy()],
    ['breaks off in the middle', notNow, (req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'content-length': 100 }); res.write('half', () => req.socket.destroy()); }],
    // Such a page ends with the connection, so a broken one could be taken for a whole one.
    ['breaks off in the middle of a page that names no length', notNow, (req) => req.socket.write('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<p>Students save 50%', () => setTimeout(() => req.socket.resetAndDestroy(), 20))],
    ['speaks no HTTP', noAnswer, (req) => req.socket.end('hello\r\n\r\n')],
    ['sends a head without an end', noAnswer, (req) => { req.socket.write('HTTP/1.1 200 OK\r\n' + `a: ${'b'.repeat(40_000)}\r\n`); }],
    ['wants to speak something else', notNow, (req) => { req.socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: upgrade\r\nUpgrade: chat\r\n\r\n'); }],
    ['packs it wrongly', noAnswer, page('not packed', { 'content-encoding': 'gzip' })],
    ['stops in the middle of the packing', notNow, page(zlib.gzipSync('a'.repeat(5000)).subarray(0, 20), { 'content-encoding': 'gzip' })]
  ])('gives no answer when the site %s', async (_, expected, answer) => {
    answerWith = answer;
    expect(await get('https://shop.example/')).toStrictEqual(expected('https://shop.example/'));
  });

  it('gives no answer for an unknown name, and when no connection opens', async () => {
    expect((await get('https://nobody.example/')).status).toBe(0);
    expect((await makeGet({ lookUp, connect: () => { throw new Error('no'); } })('https://shop.example/')).status).toBe(0);
  });
});

describe('whether asking again may give more', () => {
  const failing = (code) => (_, __, done) => setImmediate(done, Object.assign(new Error(code), { code }));
  const refusing = (code) => () => {
    const socket = new Duplex({ read() {}, write(_, __, done) { done(); } });
    setImmediate(() => socket.destroy(Object.assign(new Error(code), { code })));
    return socket;
  };
  const url = 'https://shop.example/';

  it.each([['EAI_AGAIN', notNow], ['ESERVFAIL', notNow], ['ETIMEOUT', notNow], ['ENOTFOUND', noAnswer]])('when a name is looked up and gives %s', async (code, expected) => {
    expect(await makeGet({ lookUp: failing(code), connect: toTheSite })(url)).toStrictEqual(expected(url));
  });

  it.each([
    ['ECONNREFUSED', notNow], ['ECONNRESET', notNow], ['ETIMEDOUT', notNow], ['EHOSTUNREACH', notNow],
    ['CERT_HAS_EXPIRED', noAnswer], ['DEPTH_ZERO_SELF_SIGNED_CERT', noAnswer], ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', noAnswer], ['ERR_TLS_CERT_ALTNAME_INVALID', noAnswer]
  ])('when a connection ends with %s', async (code, expected) => {
    expect(await makeGet({ lookUp, connect: refusing(code) })(url)).toStrictEqual(expected(url));
  });

  it('never for what is refused', async () => {
    names['inside.example'] = [['10.0.0.1']];
    expect(await get('https://inside.example/')).toStrictEqual(noAnswer('https://inside.example/'));
    expect(await get('https://127.0.0.1/')).toStrictEqual(noAnswer('https://127.0.0.1/'));
    answerWith = page('x', { 'content-type': 'image/png' });
    expect(await get(url)).toStrictEqual(noAnswer(url));
    answerWith = page('x', { 'content-encoding': 'zstd' });
    expect(await get(url)).toStrictEqual(noAnswer(url));
  });
});

describe('a slow site', () => {
  const until = async (isTrue) => { while (!isTrue()) await new Promise((done) => { setImmediate(done); }); };
  const state = (promise) => {
    const seen = { isOver: false };
    void promise.then((answer) => { seen.isOver = true; seen.answer = answer; });
    return seen;
  };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });

  it('has four seconds to begin', async () => {
    answerWith = () => {};
    const seen = state(get('https://shop.example/'));
    await until(() => asked.length);
    await vi.advanceTimersByTimeAsync(PAGE.beginMs - 1);
    expect(seen.isOver).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await until(() => seen.isOver);
    expect(seen.answer.status).toBe(0);
  });

  it('has these four seconds for all its hops together', async () => {
    let waiting;
    answerWith = (_, res) => { waiting = () => res.writeHead(302, { location: '/again' }).end(); };
    const seen = state(get('https://shop.example/'));
    await until(() => waiting);
    await vi.advanceTimersByTimeAsync(3000);
    waiting();
    await until(() => asked.length === 2);
    await vi.advanceTimersByTimeAsync(1000);
    await until(() => seen.isOver);
    expect(seen.answer.status).toBe(0);
  });

  it('is not held up by a reader who never answers, and a late yes changes nothing', async () => {
    answerWith = (_, res) => res.writeHead(302, { location: '/next' }).end();
    let sayYes;
    const seen = state(get('https://shop.example/', { mayFollow: () => new Promise((done) => { sayYes = () => done(true); }) }));
    await until(() => sayYes);
    await vi.advanceTimersByTimeAsync(PAGE.mindMs - 1);
    expect(seen.isOver).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await until(() => seen.isOver);
    expect(seen.answer).toStrictEqual({ status: 0, url: 'https://shop.example/next', type: '', text: '', forbidden: true });
    sayYes();
    for (let turn = 0; turn < 20; turn += 1) await new Promise((done) => { setImmediate(done); });
    expect(asked).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not pay for the time in which the reader reads the rules, but keeps what it has used itself', async () => {
    let waiting;
    answerWith = (req, res) => { waiting = () => (req.url === '/' ? res.writeHead(302, { location: '/next' }).end() : page('hi')(req, res)); };
    const slow = async (ownMs) => {
      waiting = undefined;
      asked = [];
      let sayYes;
      const seen = state(get('https://shop.example/', { mayFollow: () => new Promise((done) => { sayYes = () => done(true); }) }));
      await until(() => waiting);
      await vi.advanceTimersByTimeAsync(3000);
      waiting();
      waiting = undefined;
      await until(() => sayYes);
      await vi.advanceTimersByTimeAsync(3900);
      sayYes();
      await until(() => waiting);
      await vi.advanceTimersByTimeAsync(ownMs);
      if (!seen.isOver) waiting();
      await until(() => seen.isOver);
      return seen.answer;
    };
    expect(await slow(900)).toMatchObject({ status: 200, text: 'hi' });
    expect(await slow(1000)).toStrictEqual(notNow('https://shop.example/'));
  });

  it('is given up when the look ends while the reader still thinks, and that is no answer of the rules', async () => {
    answerWith = (_, res) => res.writeHead(302, { location: '/next' }).end();
    const stop = new AbortController();
    let isAsked = false;
    const seen = state(get('https://shop.example/', { signal: stop.signal, mayFollow: () => { isAsked = true; return new Promise(() => {}); } }));
    await until(() => isAsked);
    stop.abort();
    await until(() => seen.isOver);
    expect(seen.answer).toStrictEqual(notNow('https://shop.example/'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('has four more for its page, however it drips', async () => {
    let drip;
    answerWith = (_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); drip = () => res.write('a'); drip(); };
    const seen = state(get('https://shop.example/'));
    await until(() => vi.getTimerCount() === 1 && drip);
    for (let second = 0; second < 8 && !seen.isOver; second += 1) {
      drip();
      await new Promise((done) => { setImmediate(done); });
      await vi.advanceTimersByTimeAsync(1000);
    }
    await until(() => seen.isOver);
    // What had come until then is worth nothing: it stopped anywhere.
    expect(seen.answer).toStrictEqual(notNow('https://shop.example/'));
  });

  it.each([
    ['a page', '', Buffer.from('<p>Students save 50%')],
    ['a packed page', 'Content-Encoding: gzip\r\n', zlib.gzipSync('<p>Students save 50% in the first month only.')]
  ])('gives nothing of %s that names no length and goes silent', async (_, packing, text) => {
    // Nothing tells that more would come. So when we hang up, it looks like a page that has ended.
    let isSent = false;
    answerWith = (req) => req.socket.write(Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n${packing}\r\n`), text]), () => { isSent = true; });
    const seen = state(get('https://shop.example/'));
    await until(() => isSent);
    for (let turn = 0; turn < 50; turn += 1) await new Promise((done) => { setImmediate(done); });
    await vi.advanceTimersByTimeAsync(PAGE.beginMs + PAGE.bodyMs);
    await until(() => seen.isOver);
    expect(seen.answer).toStrictEqual(notNow('https://shop.example/'));
  });

  it('is not waited for when its name is never found', async () => {
    const seen = state(makeGet({ lookUp: () => {}, connect: toTheSite })('https://shop.example/'));
    await vi.advanceTimersByTimeAsync(PAGE.beginMs);
    await until(() => seen.isOver);
    expect(seen.answer.status).toBe(0);
  });

  it('is not waited for when the whole look has ended', async () => {
    answerWith = () => {};
    const stop = new AbortController();
    const seen = state(get('https://shop.example/', { signal: stop.signal }));
    await until(() => asked.length);
    stop.abort();
    await until(() => seen.isOver);
    expect(seen.answer).toStrictEqual(notNow('https://shop.example/'));
    expect((await get('https://shop.example/', { signal: stop.signal })).status).toBe(0);
    expect(asked).toHaveLength(1);
  });
});
