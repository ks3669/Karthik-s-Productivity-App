import { isSameOriginRequest } from '../local-notifier/authGuard.mjs';
import { isAnswer, isAsk, isLooked } from '../local-notifier/prices/answer.mjs';
import { makeGet } from '../local-notifier/prices/fetching.mjs';
import { LIMITS, makeHostLimit, makeKept, makeLimits, senderOf } from '../local-notifier/prices/limits.mjs';
import { lookFor } from '../local-notifier/prices/look.mjs';

// One look altogether, whatever the reader does. In the last second nothing new is asked, so the reader can still
// answer with what it has.
const MOST_CALLS = 14;
const ASKING_MS = 11_000;
const LOOK_MS = 12_000;

const LATER = { state: 'later' };

const get = makeGet();
const limits = makeLimits();
const mayAskHost = makeHostLimit();
const kept = makeKept();
/** Looks that are running now. Who asks for the same company meanwhile gets the same answer. */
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

/** Lets the reader look, within a number of calls and a time. `isUnfinished` is true when it did not get all it asked for. */
async function lookWithin(ask) {
  const stop = new AbortController();
  let calls = 0;
  let isUnfinished = false;
  let isHostFull = false;
  const mayAsk = (host) => {
    const isFine = mayAskHost(host, Date.now());
    isHostFull ||= !isFine;
    return isFine;
  };
  const counted = async (url) => {
    calls += 1;
    if (calls > MOST_CALLS || stop.signal.aborted) {
      isUnfinished = true;
      return { status: 0, url: String(url), type: '', text: '' };
    }
    const page = await get(url, { signal: stop.signal, mayAsk });
    isUnfinished ||= stop.signal.aborted;
    return page;
  };

  const timers = [setTimeout(() => stop.abort(), ASKING_MS)];
  const tooLong = new Promise((_, failed) => {
    timers.push(setTimeout(() => failed(new Error('Too long')), LOOK_MS));
  });
  try {
    const looked = await Promise.race([lookFor(ask, { get: counted }), tooLong]);
    return { looked, isUnfinished, isHostFull };
  } finally {
    timers.forEach(clearTimeout);
    // A page the reader did not wait for is not asked any longer.
    stop.abort();
  }
}

/** Looks once and keeps the answer, unless something was missing: then the next press may have more luck. */
async function look(ask, key) {
  const { looked, isUnfinished, isHostFull } = await lookWithin(ask);
  if (!isLooked(looked)) throw new Error('Not an answer');
  if (isHostFull) return LATER;
  const now = Date.now();
  const wasRead = looked.state === 'found' || looked.state === 'nothing';
  const answer = wasRead ? { ...looked, read: new Date(now).toISOString() } : looked;
  if (!isUnfinished) kept.set(key, answer, now);
  return answer;
}

/** The answer for one sender: a kept one, or a new look when the limits allow it. */
async function answerFor(ask, sender) {
  const key = keyOf(ask);
  const now = Date.now();
  const known = kept.get(key, now);
  if (known) return known;
  if (!running.has(key) && running.size >= LIMITS.atOnce) return LATER;
  if (!limits.allow(sender, now)) return LATER;
  if (!running.has(key)) running.set(key, look(ask, key).finally(() => running.delete(key)));
  return running.get(key);
}

/**
 * Looks at a company's own price pages for a lower price for a group of people. The question is only the company's
 * name, or the address of its website when a person typed one. So an outsider can choose any host: what keeps that
 * from leading inside a network is the check in `fetching.mjs`, at the moment of connecting. It is for everybody, also without an account, so it reads no cookie and no sign-in. It saves nothing and
 * writes nothing to a log, also not when something fails.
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
    const answer = await answerFor(ask, senderOf(req.headers));
    if (!isAnswer(answer)) return refuse(500, 'Internal server error');
    res.status(answer.state === 'later' ? 429 : 200).json(answer);
  } catch {
    refuse(500, 'Internal server error');
  }
}
