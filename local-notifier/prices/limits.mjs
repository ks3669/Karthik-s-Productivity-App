import { createHmac, randomBytes } from 'node:crypto';
import net from 'node:net';
import { BoundedTtlCache } from '../ttlCache.mjs';

/**
 * The limits for looks at price pages. All of it is in memory only, and the time is passed in.
 *
 * What this cannot do: every running copy of the function counts for itself and begins at zero. When many people ask
 * at once, Vercel starts more copies, and each of them allows the full number again. So this stops one person or one
 * broken program, and it slows down somebody who means harm. The fixed upper limit for the whole site is the number of
 * looks in a day, which the database counts (`ceiling.mjs`).
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const LIMITS = {
  // The database allows 60 looks a day for everybody together. One sender gets a third of them at most, in this copy.
  sender: [{ most: 12, ms: 10 * MINUTE }, { most: 20, ms: DAY }],
  // All senders together, in this copy. The database allows far fewer in a day, unless its number is raised.
  all: [{ most: 60, ms: 10 * MINUTE }, { most: 600, ms: DAY }],
  // Looks that run at the same moment: altogether, because each can hold several pages in memory, and for one sender,
  // so that nobody fills all places with slow ones.
  atOnce: { all: 10, sender: 2 },
  // Requests to one website, by all looks together. Otherwise somebody could send many names that lead to one site, or
  // own a site that sends us on to somebody else's. One sender may use only a part of them, or one alone could switch
  // the look off for a company. That part must hold at least two full looks: 'Amazon Prime' and 'Amazon Music' are two
  // lines on a statement and one website.
  host: { most: 120, ofSender: 60, ms: 10 * MINUTE },
  kept: { most: 300, ms: 10 * MINUTE }
};
const SWEEP_MS = 10 * MINUTE;

const countSince = (moments, ms, now) => moments.filter((at) => now - at < ms).length;
const isFull = (moments, { most, ms }, now) => countSince(moments, ms, now) >= most;

/** Moments by key. Keys that have been quiet for the longest time that counts are forgotten. */
function makeMoments(longestMs) {
  const byKey = new Map();
  let sweptAt = -Infinity;
  return {
    of: (key) => byKey.get(key) ?? [],
    add(key, now) {
      if (now - sweptAt >= SWEEP_MS) {
        sweptAt = now;
        for (const [one, moments] of byKey) if (!countSince(moments, longestMs, now)) byKey.delete(one);
      }
      byKey.set(key, [...(byKey.get(key) ?? []).filter((at) => now - at < longestMs), now]);
    },
    get size() { return byKey.size; }
  };
}

/** Turns a sender into a code that nobody can turn back: the salt is made now and is gone with this copy. */
export function makeCodes() {
  const salt = randomBytes(32);
  return (sender) => createHmac('sha256', salt).update(sender).digest('base64url');
}

/**
 * How many looks a sender, and all senders together, may start. Only a look that is allowed is counted. So the limit
 * for all is also the limit for how many senders are remembered.
 */
export function makeLimits() {
  const bySender = makeMoments(DAY);
  let all = [];
  return {
    /** True when this sender may look now. It counts the look. */
    allow(sender, now) {
      all = all.filter((at) => now - at < DAY);
      if (LIMITS.all.some((limit) => isFull(all, limit, now)) || LIMITS.sender.some((limit) => isFull(bySender.of(sender), limit, now))) return false;
      all.push(now);
      bySender.add(sender, now);
      return true;
    },
    get senders() { return bySender.size; }
  };
}

/**
 * How often one website may be asked, by all senders and by one of them. `keyOf` says which hosts are one website: by
 * itself it knows only that 'www.' makes no second one.
 */
export function makeHostLimit(keyOf = (host) => host.replace(/^www\./, '')) {
  const { most, ofSender, ms } = LIMITS.host;
  const moments = makeMoments(ms);
  return (host, now, sender) => {
    const all = keyOf(host);
    const own = `${sender} ${all}`;
    if (isFull(moments.of(all), { most, ms }, now) || isFull(moments.of(own), { most: ofSender, ms }, now)) return false;
    moments.add(all, now);
    moments.add(own, now);
    return true;
  };
}

/** Answers by name, for ten minutes, so one company is not read again and again. */
export function makeKept() {
  const answers = new BoundedTtlCache({ maxEntries: LIMITS.kept.most, ttlMs: LIMITS.kept.ms });
  return {
    get: (key, now) => answers.get(key, now),
    set: (key, answer, now) => answers.set(key, answer, undefined, now),
    get size() { return answers.size; }
  };
}

/** The first half of an IPv6 address, written one way only. */
function firstHalf(address) {
  // `URL` writes every spelling the same way, and always with hexadecimal groups.
  const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::');
  const before = head ? head.split(':') : [];
  const after = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? [] : Array(8 - before.length - after.length).fill('0');
  return [...before, ...zeros, ...after].slice(0, 4).join(':');
}

/**
 * Who asks, from the one header that Vercel's documentation calls safe: Vercel writes `x-forwarded-for` itself and
 * throws away what came from outside, "to prevent IP spoofing" (vercel.com/docs/headers/request-headers, read on
 * 2027-01-01). Should there ever be several addresses in it, the last one counts: an outsider can only add in front.
 * One connection often has a whole half of IPv6 addresses for itself, so that half is one sender. Everybody whose
 * address is missing or unreadable is one sender together.
 */
export function senderOf(headers) {
  const last = String(headers?.['x-forwarded-for'] ?? '').split(',').at(-1).trim();
  const address = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(last)?.[1] ?? last;
  if (net.isIPv4(address)) return address;
  return net.isIPv6(address) && !address.includes('%') ? firstHalf(address) : 'unknown';
}
