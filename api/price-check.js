import { isSameOriginRequest } from '../local-notifier/authGuard.mjs';
import { isAnswer, isAsk, isLooked } from '../local-notifier/prices/answer.mjs';
import { takeOneLook } from '../local-notifier/prices/ceiling.mjs';
import { makeGet } from '../local-notifier/prices/fetching.mjs';
import { LIMITS, makeCodes, makeHostLimit, makeKept, makeLimits, senderOf } from '../local-notifier/prices/limits.mjs';
import { lookFor } from '../local-notifier/prices/look.mjs';
import { companyOf } from '../local-notifier/prices/names.mjs';

// One look altogether, whatever the reader does. In the last second nothing new is asked, so the reader can still
// answer with what it has.
const MOST_CALLS = 14;
// A page that sends us on needs more than one request. All of them count, and so does every host they go to. Honest
// sites often send every address on once, so the reader's twelve pages can need 24.
const MOST_REQUESTS = 30;
const MOST_HOSTS = 6;
const ASKING_MS = 11_000;
const LOOK_MS = 12_000;

const LATER = { state: 'later' };

const get = makeGet();
const codeOf = makeCodes();
const limits = makeLimits();
// All hosts of one company are one website here: 'a.shop.example' and 'www.shop.example' share one limit.
const mayAskHost = makeHostLimit(companyOf);
const kept = makeKept();
/** Looks that are running now, each with who began it. Who asks for the same company meanwhile gets the same answer. */
const running = new Map();

/** What was asked, or null if anything about it is not as the app sends it. */
function askIn(req) {
  let ask;
  try {
    // On Vercel, reading `body` itself fails when it is no JSON.
    ask = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    return null;
  }
  return isAsk(ask) ? ask : null;
}

/** What an answer is kept under. A name and a website never share one, whatever somebody calls a company. */
const keyOf = ({ name, site }) => (site ? `site ${site}` : `name ${name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')}`);

/**
 * Lets the reader look, within a number of requests and a time. `mayGiveMore` is true when a page did not come and could
 * come the next time, or was still on its way when the reader had finished. A look that has used up its requests would end the same way again, so that is no reason.
 */
async function lookWithin(ask, sender) {
  const stop = new AbortController();
  const hosts = new Set();
  let calls = 0;
  let requests = 0;
  let open = 0;
  let mayGiveMore = false;
  let isHostFull = false;
  const mayAsk = (host) => {
    if (requests >= MOST_REQUESTS || (!hosts.has(host) && hosts.size >= MOST_HOSTS)) return false;
    requests += 1;
    hosts.add(host);
    const isFine = mayAskHost(host, Date.now(), sender);
    isHostFull ||= !isFine;
    return isFine;
  };
  // Of what the reader passes along, only its own question counts. It cannot change the limits.
  const counted = async (url, options) => {
    calls += 1;
    open += 1;
    const isLate = stop.signal.aborted;
    const page = isLate || calls > MOST_CALLS
      ? { status: 0, url: String(url), type: '', text: '', ...(isLate && { again: true }) }
      : await get(url, { signal: stop.signal, mayAsk, mayFollow: options?.mayFollow });
    open -= 1;
    mayGiveMore ||= page.again === true;
    return page;
  };

  const timers = [setTimeout(() => stop.abort(), ASKING_MS)];
  const tooLong = new Promise((_, failed) => {
    timers.push(setTimeout(() => failed(new Error('Too long')), LOOK_MS));
  });
  try {
    // The reader has no clock. The day tells it which offers are over.
    const today = new Date().toISOString().slice(0, 10);
    const looked = await Promise.race([lookFor(ask, { get: counted, today }), tooLong]);
    return { looked, mayGiveMore: mayGiveMore || open > 0, isHostFull };
  } finally {
    timers.forEach(clearTimeout);
    // A page the reader did not wait for is not asked any longer.
    stop.abort();
  }
}

/**
 * Looks once and keeps the answer, unless the next look may find more. First the database counts the look. Without a
 * clear yes from there, no website is asked.
 */
async function look(ask, key, sender) {
  const room = await takeOneLook();
  if (room === 'failed') throw new Error('Not counted');
  if (room !== 'on') return LATER;
  const { looked, mayGiveMore, isHostFull } = await lookWithin(ask, sender);
  if (!isLooked(looked)) throw new Error('Not an answer');
  if (isHostFull) return LATER;
  const now = Date.now();
  const wasRead = looked.state === 'found' || looked.state === 'nothing';
  const answer = wasRead ? { ...looked, read: new Date(now).toISOString() } : looked;
  if (!mayGiveMore) kept.set(key, answer, now);
  return answer;
}

/** True when a new look would be one too many at this moment, for this sender or altogether. */
const isBusy = (sender) => running.size >= LIMITS.atOnce.all ||
  [...running.values()].filter((one) => one.sender === sender).length >= LIMITS.atOnce.sender;

/** The answer for one sender: a kept one, or a new look when the limits allow it. */
async function answerFor(ask, sender) {
  const key = keyOf(ask);
  const now = Date.now();
  const known = kept.get(key, now);
  if (known) return known;
  if (!running.has(key) && isBusy(sender)) return LATER;
  if (!limits.allow(sender, now)) return LATER;
  if (!running.has(key)) running.set(key, { sender, answer: look(ask, key, sender).finally(() => running.delete(key)) });
  return running.get(key).answer;
}

/**
 * Looks at a company's own price pages for a lower price for a group of people. The question is only the company's
 * name, or the address of its website when a person typed one. So an outsider can choose any host: what keeps that
 * from leading inside a network is the check in `fetching.mjs`, at the moment of connecting.
 *
 * It is for everybody, also without an account, so it reads no cookie and no sign-in. All that it saves is that there
 * was one look more today (`ceiling.mjs`). It writes nothing to a log, also not when something fails.
 *
 * Vercel has records of its own that we cannot empty: for a short time its dashboard can show the owner of the site
 * which websites a function has called. The name of a company can be guessed from that, but not who asked.
 */
export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const refuse = (status, error) => { res.status(status).json({ error }); };

  if (req.method !== 'POST') return refuse(405, 'Method not allowed');
  if (!isSameOriginRequest(req)) return refuse(403, 'Cross-site request denied');
  const ask = askIn(req);
  if (!ask) return refuse(400, 'Invalid name or website');

  try {
    const answer = await answerFor(ask, codeOf(senderOf(req.headers)));
    if (!isAnswer(answer)) return refuse(500, 'Internal server error');
    res.status(answer.state === 'later' ? 429 : 200).json(answer);
  } catch {
    refuse(500, 'Internal server error');
  }
}
