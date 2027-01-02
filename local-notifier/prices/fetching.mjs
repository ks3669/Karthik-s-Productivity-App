import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { pipeline } from 'node:stream';
import tls from 'node:tls';
import zlib from 'node:zlib';

/**
 * How long and how large anything may be. The time until the answer begins is for all hops together, without the time in
 * which the reader makes up its mind about the next address: for that it has `mindMs` each time. `bytes` is the
 * size of a page after unpacking. `rawBytes` is all that may come over one connection, as it comes: an answer can also
 * go on for ever without giving a single letter of a page. `notes` are answers that only say "the real one comes later".
 * `wrapping` is what may come around the page: a page that is sent one letter at a time has more of it than letters, and
 * every piece costs work.
 */
export const PAGE = { beginMs: 4000, mindMs: 4000, bodyMs: 4000, bytes: 1_500_000, rawBytes: 4_000_000, wrapping: 200_000, notes: 10, hops: 3, address: 2000 };

const KINDS = ['text/html', 'application/xhtml+xml', 'text/plain', 'application/json'];
const SENT_ON = [301, 302, 303, 307, 308];

/** All that a site learns about us. Nothing here says who asked, or for which app. */
const HEADERS = {
  'User-Agent': 'price-page-check/1.0',
  Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8',
  'Accept-Language': 'en-US,en',
  'Accept-Encoding': 'gzip, deflate, br'
};

const UNPACK = new Map([
  ['gzip', zlib.createGunzip],
  ['x-gzip', zlib.createGunzip],
  ['deflate', zlib.createInflate],
  ['br', zlib.createBrotliDecompress]
]);

/** IPv4 addresses that are not a machine of the open internet. */
const CLOSED = new net.BlockList();
for (const [from, bits] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], // private
  ['100.64.0.0', 10], // shared by the customers of one provider
  ['127.0.0.0', 8], // this machine itself
  ['169.254.0.0', 16], // link-local, and the cloud's own 169.254.169.254
  ['192.0.0.0', 24], ['192.88.99.0', 24], ['198.18.0.0', 15], // protocols, old tunnels, speed tests
  ['192.0.2.0', 24], ['198.51.100.0', 24], ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], ['240.0.0.0', 4], // multicast, reserved, broadcast
  ['168.63.129.16', 32] // looks public, and is a service inside another cloud
]) CLOSED.addSubnet(from, bits, 'ipv4');

/**
 * For IPv6 it is the other way round: only the one range for the open internet is let in. So everything outside it is
 * refused without a name here: ::1, private, link-local, multicast, and IPv4 written inside IPv6 (::ffff:, NAT64).
 */
const OPEN6 = new net.BlockList();
OPEN6.addSubnet('2000::', 3, 'ipv6');
const CLOSED6 = new net.BlockList();
for (const [from, bits] of [
  ['2001::', 23], // protocols, and Teredo, which carries an IPv4 address inside
  ['2002::', 16], // 6to4, which carries one too
  ['2001:db8::', 32], ['3fff::', 20] // documentation
]) CLOSED6.addSubnet(from, bits, 'ipv6');

/** Why there is no answer, when asking again would give the same. */
class Final extends Error {}
/** The same for failures that Node names: no such name, a wrong certificate, an answer that is no HTTP or is packed wrongly. */
const FINAL_CODE = /^(?:ENOTFOUND|HPE_\w+|Z_DATA_ERROR)$|CERT|LEAF_SIGNATURE/;
const isFinal = (error) => error instanceof Final || FINAL_CODE.test(error?.code ?? '');

/** True only for the address of a machine on the open internet. */
export function isPublic(address) {
  switch (net.isIP(address)) {
    case 4: return !CLOSED.check(address, 'ipv4');
    case 6: return OPEN6.check(address, 'ipv6') && !CLOSED6.check(address, 'ipv6');
    default: return false;
  }
}

/**
 * An address that may be asked, or null. Only https on its usual port, without a name and password, and only a host
 * that is a name with a dot. `URL` turns every spelling of a machine's address (2130706433, 0x7f.1) into numbers with
 * dots first, and a name never ends in a number.
 */
export function openUrl(address, from) {
  let url;
  try {
    url = new URL(address, from);
  } catch {
    return null;
  }
  const isFine = url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    url.href.length <= PAGE.address && url.hostname.length <= 253 &&
    /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/.test(url.hostname);
  if (!isFine) return null;
  url.hash = '';
  return url;
}

/**
 * Where an answer sends us on to, or null. Many sites still write 'http://' there and answer with https as well. So that
 * is asked instead: nothing is ever asked without https.
 */
function nextUrl(location, from) {
  let url;
  try {
    url = new URL(location, from);
  } catch {
    return null;
  }
  if (url.protocol === 'http:') url.protocol = 'https:';
  return openUrl(url.href);
}

/**
 * The look-up that the connection itself uses. The address is checked here and nowhere earlier, because a name can
 * answer with a public address once and with a private one a moment later. What is checked is what is connected to.
 * One private address among several is enough to refuse the name.
 */
const lookUpPublic = (lookUp) => (host, options, done) => {
  lookUp(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    if (!found?.length || !found.every(({ address }) => isPublic(address))) return done(new Final('Not a public address'));
    return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
  });
};

/**
 * Calls `giveUp` as soon as more comes over a connection than any page needs. The page itself is read through the pieces
 * it gives back. So it knows how much of everything was page, and how much only came around it.
 */
function watch(request, giveUp) {
  let answer;
  let notes = 0;
  let size = 0;
  let taken = 0;
  request.on('information', () => {
    notes += 1;
    if (notes > PAGE.notes) giveUp(new Final('Too many notes'));
  });
  request.on('response', (begun) => { answer = begun; });
  request.on('socket', (socket) => socket.on('data', (chunk) => {
    size += chunk.length;
    const ofThePage = taken + (answer?.readableLength ?? 0);
    if (size > PAGE.rawBytes || size - ofThePage > PAGE.wrapping) giveUp(new Final('Too much'));
  }));
  return async function* pieces() {
    for await (const piece of answer) {
      taken += piece.length;
      yield piece;
    }
  };
}

/** Asks one address once. It gives the beginning of the answer, and `pieces` to read the rest of it. */
function askOnce(url, { lookUp, connect, signal, giveUp }) {
  return new Promise((done, failed) => {
    // With its own connection no shared agent is used, so no proxy from the environment either. And the site must
    // prove who it is, whatever the environment says about that.
    const createConnection = () => {
      const socket = connect({
        host: url.hostname, port: 443, servername: url.hostname, rejectUnauthorized: true,
        ALPNProtocols: ['http/1.1'], lookup: lookUpPublic(lookUp)
      });
      // A connection can still fail after we are done with it. Without a listener that would stop the whole program.
      socket.on('error', () => {});
      return socket;
    };
    // Without an agent Node takes port 80 for the usual one and would write ':80' behind the host's name.
    const request = https.request(url, { method: 'GET', headers: HEADERS, signal, createConnection, port: 443, defaultPort: 443 });
    const pieces = watch(request, giveUp);
    request.on('response', (answer) => done({ answer, pieces }));
    request.on('error', (error) => {
      failed(error);
      // It can also break after the answer has begun.
      giveUp(error);
    });
    request.on('close', () => failed(new Error('No answer')));
    request.end();
  });
}

/** A time that can stand still for a while. At its end it calls `ring`. */
function makeClock(ms, ring) {
  let left = ms;
  let since;
  let timer;
  return {
    run() {
      since = performance.now();
      timer = setTimeout(ring, Math.max(0, left));
    },
    hold() {
      clearTimeout(timer);
      left -= performance.now() - since;
    }
  };
}

/**
 * Asks the reader whether we may go on to an address: it knows the rules of each host for programs, or reads them now.
 * Only a clear yes in time is one. So two hosts that wait for each other's rules cannot hold us up for long.
 */
async function isAllowed(url, { mayFollow, signal }) {
  let timer;
  const noAnswer = new Promise((done) => {
    timer = setTimeout(() => done(false), PAGE.mindMs);
    signal.addEventListener('abort', () => done(false), { once: true });
  });
  try {
    return await Promise.race([mayFollow(url.href), noAnswer]) === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks an address and goes along when it sends us on. Every hop is checked in full again, and the reader is asked first.
 * When it says no, `forbidden` is the address that was not asked.
 */
async function follow(first, tools) {
  let url = openUrl(first);
  for (let hop = 0; url; hop += 1) {
    if (!tools.mayAsk(url.hostname)) break;
    const { answer, pieces } = await askOnce(url, tools);
    if (!SENT_ON.includes(answer.statusCode)) return { answer, pieces, url };
    answer.destroy();
    url = answer.headers.location ? nextUrl(answer.headers.location, url) : null;
    if (!url || hop === PAGE.hops) break;
    tools.clock.hold();
    const isFine = await isAllowed(url, tools);
    if (tools.signal.aborted) throw tools.signal.reason;
    if (!isFine) return { forbidden: url };
    tools.clock.run();
  }
  throw new Final('Refused');
}

/**
 * The bytes of an answer, unpacked, up to the limit. `isCut` is true when there was more. Leaving the loop closes the
 * answer, so what comes after the limit is neither read nor unpacked: a small packed answer can unpack to gigabytes.
 */
async function bytesOf({ answer, pieces }) {
  const packing = String(answer.headers['content-encoding'] || 'identity').trim().toLowerCase();
  const unpack = UNPACK.get(packing);
  if (!unpack && packing !== 'identity') throw new Final('Unknown packing');

  const whole = unpack ? pipeline(pieces, unpack(), () => {}) : pieces();
  const chunks = [];
  let left = PAGE.bytes;
  for await (const chunk of whole) {
    chunks.push(chunk.subarray(0, left));
    if (chunk.length > left) return { bytes: Buffer.concat(chunks), isCut: true };
    left -= chunk.length;
  }
  return { bytes: Buffer.concat(chunks), isCut: false };
}

/**
 * The letters of a page. An unknown alphabet is read as UTF-8, like a page that names none. Of a cut page, a last
 * letter that is only there in half is left out: `stream` says that more would follow, and nothing does.
 */
function textOf({ bytes, isCut }, contentType) {
  const named = /;\s*charset\s*=\s*"?([\w-]{1,40})/i.exec(contentType)?.[1] ?? 'utf-8';
  let letters;
  try {
    letters = new TextDecoder(named);
  } catch {
    letters = new TextDecoder();
  }
  return letters.decode(bytes, { stream: isCut });
}

/**
 * Asks pages of the open internet for the look at price pages, and never an address inside a network. There is no
 * setting for that check. What a test may put in is only the lowest level: who looks a name up, and who opens the
 * connection. No cookie is kept or sent.
 *
 * Besides the address, `get` takes what the server needs: a `signal` that ends it early, and `mayAsk(host)`, which is
 * asked before every request and can say no. And it takes what the reader needs: `mayFollow(address)`, which is asked
 * before we go on to where a site sends us, so that no page is asked before the rules of its host were read. Without it
 * we go on to nowhere. A no gives `status` 0 with that address and `forbidden: true`.
 *
 * @param {{ lookUp?: typeof dns.lookup, connect?: (options: object) => net.Socket }} [transport]
 * @returns {import('./look.mjs').Get}  Asks one address. It never throws: no answer is `status` 0. A page that says
 *   404 or 403 keeps its `status` and has no text. A page over the limit gives its first part and says `cut: true`, so
 *   nobody takes its last sentence for a whole one. Only the size does this: a page that is too slow is no answer.
 *   No answer says `again: true` when asking again may give one: it came too late, the connection broke, or the name
 *   could not be looked up just now.
 */
export function makeGet({ lookUp = dns.lookup, connect = tls.connect } = {}) {
  return async (address, { signal, mayAsk = () => true, mayFollow = () => false } = {}) => {
    const stop = new AbortController();
    const clock = makeClock(PAGE.beginMs, () => stop.abort());
    const bodyClock = makeClock(PAGE.bodyMs, () => stop.abort());
    const ended = signal ? AbortSignal.any([stop.signal, signal]) : stop.signal;
    try {
      clock.run();
      const last = await follow(address, { lookUp, connect, mayAsk, mayFollow, clock, signal: ended, giveUp: (why) => stop.abort(why) });
      if (last.forbidden) return { status: 0, url: last.forbidden.href, type: '', text: '', forbidden: true };
      const { answer, pieces, url } = last;
      const contentType = String(answer.headers['content-type'] || '');
      const type = contentType.split(';')[0].trim().toLowerCase();
      const status = answer.statusCode;
      if (status < 200 || status > 299) return { status, url: url.href, type, text: '' };
      if (!KINDS.includes(type)) throw new Final('Not a page');
      clock.hold();
      bodyClock.run();
      const body = await bytesOf({ answer, pieces });
      // A page that names no length ends when the connection does. So one that we gave up, or that broke, looks whole.
      if (ended.aborted) throw ended.reason;
      return { status, url: url.href, type, text: textOf(body, contentType), ...(body.isCut && { cut: true }) };
    } catch (error) {
      // When we hung up ourselves, Node only says that the connection is gone. The reason is the one we gave.
      const why = stop.signal.aborted ? stop.signal.reason : error;
      return { status: 0, url: String(address), type: '', text: '', ...(!isFinal(why) && { again: true }) };
    } finally {
      clock.hold();
      bodyClock.hold();
      // Whatever is still open is closed: the rest of a page that was too large, or one that nobody wants.
      stop.abort();
    }
  };
}
