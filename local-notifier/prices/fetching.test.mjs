// @vitest-environment node
import http from 'node:http';
import net from 'node:net';
import { Duplex, Readable } from 'node:stream';
import zlib from 'node:zlib';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE, isPublic, makeGet, openUrl } from './fetching.mjs';

const PUBLIC = '93.184.215.14';
const noAnswer = (url) => ({ status: 0, url, type: '', text: '' });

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

const get = (url, more) => makeGet({ lookUp, connect: toTheSite })(url, more);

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
    '255.255.255.255',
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
    '169.253.0.1', '223.255.255.255', '2606:4700:4700::1111', '2001:4860:4860::8888', '2a00:1450:4001::1'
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
    'http://shop.example/', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://169.254.169.254/latest/meta-data/',
    'https://localhost/', 'https://intranet/', 'https://shop.example:8080/', 'https://ann:word@shop.example/', '//10.0.0.1/',
    'file:///etc/passwd', 'https://inside.example/', ''
  ])('does not go to "%s"', async (location) => {
    names['inside.example'] = [['192.168.0.1']];
    hops(location);
    expect(await get('https://shop.example/')).toEqual(noAnswer('https://shop.example/'));
    expect(asked).toHaveLength(1);
  });

  it('asks before every hop whether that host may still be asked', async () => {
    hops('https://www.shop.example/', 'https://victim.example/');
    names['victim.example'] = [[PUBLIC]];
    const mayAsk = vi.fn((host) => host !== 'victim.example');
    expect((await get('https://shop.example/', { mayAsk })).status).toBe(0);
    expect(mayAsk.mock.calls.flat()).toEqual(['shop.example', 'www.shop.example', 'victim.example']);
    expect(lookedUp).not.toContain('victim.example');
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
  const counted = (packing, piece) => {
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
          seen.socket.push(`HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Encoding: ${packing}\r\n\r\n`);
        }
        done();
      }
    });
    return seen;
  };
  /** What may already be on its way through the pipes when the limit is reached. */
  const ON_ITS_WAY = 300_000;

  it.each([
    ['a huge page', 'identity', Buffer.alloc(16_384, 'a'), PAGE.bytes + ON_ITS_WAY],
    // Every piece of ten thousand bytes unpacks to ten million letters.
    ['a packed bomb', 'gzip', zlib.gzipSync(Buffer.alloc(10_000_000, 'a')), ON_ITS_WAY]
  ])('pulls nothing more of %s after the limit', async (_, packing, piece, most) => {
    const seen = counted(packing, piece);
    const { text, cut } = await makeGet({ lookUp, connect: () => seen.socket })('https://shop.example/');
    const atTheEnd = seen.pulled;
    expect([text.length, cut]).toEqual([PAGE.bytes, true]);
    expect(seen.socket.destroyed).toBe(true);
    expect(atTheEnd).toBeLessThan(most);
    await new Promise((done) => { setTimeout(done, 100); });
    expect(seen.pulled).toBe(atTheEnd);
  });

  it('hangs up on a packed answer that goes on and on and never gives a letter', async () => {
    const gone = hungUp();
    answerWith = (_, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
      // The head of a gzip file may hold a file name of any length.
      res.write(Buffer.from([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3]));
      const source = Readable.from(endless());
      source.pipe(res);
      res.on('close', () => source.destroy());
    };
    expect((await get('https://shop.example/')).status).toBe(0);
    await gone;
  });

  it.each([
    ['hangs up before it answers', (req) => req.socket.destroy()],
    ['breaks off in the middle', (req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'content-length': 100 }); res.write('half', () => req.socket.destroy()); }],
    ['speaks no HTTP', (req) => req.socket.end('hello\r\n\r\n')],
    ['sends a head without an end', (req) => { req.socket.write('HTTP/1.1 200 OK\r\n' + `a: ${'b'.repeat(40_000)}\r\n`); }],
    ['wants to speak something else', (req) => { req.socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: upgrade\r\nUpgrade: chat\r\n\r\n'); }],
    ['packs it wrongly', page('not packed', { 'content-encoding': 'gzip' })],
    ['stops in the middle of the packing', page(zlib.gzipSync('a'.repeat(5000)).subarray(0, 20), { 'content-encoding': 'gzip' })]
  ])('gives no answer when the site %s', async (_, answer) => {
    answerWith = answer;
    expect(await get('https://shop.example/')).toEqual(noAnswer('https://shop.example/'));
  });

  it('gives no answer for an unknown name, and when no connection opens', async () => {
    expect((await get('https://nobody.example/')).status).toBe(0);
    expect((await makeGet({ lookUp, connect: () => { throw new Error('no'); } })('https://shop.example/')).status).toBe(0);
  });
});

describe('a slow site', () => {
  const until = async (isTrue) => { while (!isTrue()) await new Promise((done) => { setImmediate(done); }); };
  const state = (promise) => {
    const seen = { isOver: false };
    void promise.then((answer) => { seen.isOver = true; seen.answer = answer; });
    return seen;
  };
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });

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
    expect(seen.answer).toStrictEqual(noAnswer('https://shop.example/'));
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
    expect(seen.answer.status).toBe(0);
    expect((await get('https://shop.example/', { signal: stop.signal })).status).toBe(0);
    expect(asked).toHaveLength(1);
  });
});
