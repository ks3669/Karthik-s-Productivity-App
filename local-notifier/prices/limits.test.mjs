// @vitest-environment node
import { expect, it } from 'vitest';
import { makeCodes, makeHostLimit, makeKept, makeLimits, senderOf } from './limits.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.UTC(2027, 0, 1);
const times = (count, doIt) => Array.from({ length: count }, (_, at) => doIt(at));

it('lets one sender look 12 times in 10 minutes, and again when the first look is 10 minutes old', () => {
  const limits = makeLimits();
  expect(times(12, (at) => limits.allow('ann', START + at * 1000))).toEqual(Array(12).fill(true));
  expect(limits.allow('ann', START + 12_000)).toBe(false);
  expect(limits.allow('ann', START + 10 * MINUTE - 1)).toBe(false);
  // Somebody else is not held up by it.
  expect(limits.allow('ben', START + 12_000)).toBe(true);
  expect(limits.allow('ann', START + 10 * MINUTE)).toBe(true);
  expect(limits.allow('ann', START + 10 * MINUTE)).toBe(false);
});

it('lets one sender look 60 times in a day', () => {
  const limits = makeLimits();
  expect(times(60, (at) => limits.allow('ann', START + at * 10 * MINUTE)).every(Boolean)).toBe(true);
  expect(limits.allow('ann', START + 23 * HOUR)).toBe(false);
  expect(limits.allow('ann', START + 24 * HOUR - 1)).toBe(false);
  expect(limits.allow('ann', START + 24 * HOUR)).toBe(true);
  expect(limits.allow('ann', START + 24 * HOUR)).toBe(false);
});

it('lets all senders together look 60 times in 10 minutes and 600 times in a day', () => {
  const limits = makeLimits();
  let sender = 0;
  const allow = (now) => { sender += 1; return limits.allow(`sender ${sender}`, now); };
  expect(times(60, () => allow(START)).every(Boolean)).toBe(true);
  expect(allow(START + 1)).toBe(false);
  for (let round = 1; round < 10; round += 1) expect(times(60, () => allow(START + round * 10 * MINUTE)).every(Boolean)).toBe(true);
  // That makes 600. Now only the next day helps.
  expect(allow(START + 23 * HOUR)).toBe(false);
  expect(allow(START + 24 * HOUR)).toBe(true);
});

it('does not count a look that was refused', () => {
  const limits = makeLimits();
  times(1000, () => limits.allow('ann', START));
  expect(times(48, (at) => limits.allow(`sender ${at}`, START)).every(Boolean)).toBe(true);
  expect(limits.allow('ann', START + 10 * MINUTE)).toBe(true);
});

it('remembers no sender it refused, and forgets everybody after a day', () => {
  const limits = makeLimits();
  times(5000, (at) => limits.allow(`sender ${at}`, START));
  expect(limits.senders).toBe(60);
  limits.allow('ann', START + 24 * HOUR);
  expect(limits.senders).toBe(1);
});

it('knows a sender only by a code, and every copy of the function has other codes', () => {
  const [one, other] = [makeCodes(), makeCodes()];
  expect(one('198.51.100.7')).toBe(one('198.51.100.7'));
  expect(one('198.51.100.7')).not.toBe(one('198.51.100.8'));
  expect(one('198.51.100.7')).not.toBe(other('198.51.100.7'));
  expect(one('198.51.100.7')).toMatch(/^[\w-]{43}$/);
});

it('cannot count for another copy of the function: this is what memory cannot do', () => {
  const [one, other] = [makeLimits(), makeLimits()];
  times(12, () => one.allow('ann', START));
  expect(one.allow('ann', START)).toBe(false);
  expect(other.allow('ann', START)).toBe(true);
});

it('lets one website be asked 120 times in 10 minutes, with and without www', () => {
  const mayAsk = makeHostLimit();
  expect(times(120, (at) => mayAsk(at % 2 ? 'www.shop.example' : 'shop.example', START, `sender ${at % 3}`)).every(Boolean)).toBe(true);
  expect(mayAsk('shop.example', START + 1, 'ben')).toBe(false);
  expect(mayAsk('www.shop.example', START + 1, 'ben')).toBe(false);
  expect(mayAsk('other.example', START + 1, 'ben')).toBe(true);
  expect(mayAsk('shop.example', START + 10 * MINUTE, 'ben')).toBe(true);
});

it('lets one sender use only 60 of them, so nobody can switch the look off for a company', () => {
  const mayAsk = makeHostLimit();
  expect(times(60, () => mayAsk('shop.example', START, 'ann')).every(Boolean)).toBe(true);
  expect(times(100, () => mayAsk('shop.example', START, 'ann')).some(Boolean)).toBe(false);
  expect(mayAsk('other.example', START, 'ann')).toBe(true);
  // What was refused is not counted, so the others still have their 60.
  expect(times(60, (at) => mayAsk('shop.example', START, `sender ${at % 2}`)).every(Boolean)).toBe(true);
  expect(mayAsk('shop.example', START, 'ben')).toBe(false);
  expect(mayAsk('shop.example', START + 10 * MINUTE, 'ann')).toBe(true);
});

it('takes the parts of a company for one website when it is told how', () => {
  const mayAsk = makeHostLimit((host) => host.split('.').slice(-2).join('.'));
  expect(times(120, (at) => mayAsk(`a${at}.shop.example`, START, `sender ${at % 3}`)).every(Boolean)).toBe(true);
  expect(mayAsk('b.shop.example', START, 'ben')).toBe(false);
  expect(mayAsk('shop.example', START, 'ben')).toBe(false);
  expect(mayAsk('a1.other.example', START, 'ben')).toBe(true);
});

it('keeps an answer for 10 minutes and at most 300 of them', () => {
  const kept = makeKept();
  const answer = { state: 'no-site' };
  kept.set('tunehaven', answer, START);
  expect(kept.get('tunehaven', START + 10 * MINUTE - 1)).toBe(answer);
  expect(kept.get('tunehaven', START + 10 * MINUTE)).toBe(undefined);
  times(1000, (at) => kept.set(`company ${at}`, answer, START));
  expect(kept.size).toBe(300);
  expect(kept.get('company 699', START)).toBe(undefined);
  expect(kept.get('company 700', START)).toBe(answer);
});

it.each([
  ['the address Vercel wrote', { 'x-forwarded-for': '198.51.100.7' }, '198.51.100.7'],
  ['the last one, because an outsider can only add in front', { 'x-forwarded-for': '1.2.3.4, 198.51.100.7' }, '198.51.100.7'],
  ['IPv4 written inside IPv6', { 'x-forwarded-for': '::ffff:198.51.100.7' }, '198.51.100.7'],
  ['the first half of an IPv6 address', { 'x-forwarded-for': '2001:db8:1:2:3:4:5:6' }, '2001:db8:1:2'],
  ['the same half in another spelling', { 'x-forwarded-for': '2001:0DB8:0001:0002::9' }, '2001:db8:1:2'],
  ['a half with zeros', { 'x-forwarded-for': '2001:db8::1' }, '2001:db8:0:0'],
  ['an address of zeros', { 'x-forwarded-for': '::1' }, '0:0:0:0'],
  ['no header', {}, 'unknown'],
  ['no headers at all', undefined, 'unknown'],
  ['words', { 'x-forwarded-for': 'ann' }, 'unknown'],
  ['an address with a zone', { 'x-forwarded-for': 'fe80::1%en0' }, 'unknown'],
  ['headers that anybody can write', { 'x-real-ip': '1.2.3.4', forwarded: 'for=1.2.3.4', 'x-client-ip': '1.2.3.4', 'cf-connecting-ip': '1.2.3.4' }, 'unknown']
])('knows a sender by %s', (_, headers, sender) => {
  expect(senderOf(headers)).toBe(sender);
});
