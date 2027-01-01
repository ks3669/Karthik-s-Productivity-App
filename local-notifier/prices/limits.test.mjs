// @vitest-environment node
import { expect, it } from 'vitest';
import { LIMITS, makeHostLimit, makeKept, makeLimits, senderOf } from './limits.mjs';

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

it('lets all senders together look 300 times in 10 minutes', () => {
  const limits = makeLimits();
  expect(times(300, (at) => limits.allow(`sender ${at}`, START)).every(Boolean)).toBe(true);
  expect(limits.allow('one more', START + 1)).toBe(false);
  expect(limits.allow('one more', START + 10 * MINUTE)).toBe(true);
});

it('does not count a look that was refused', () => {
  const limits = makeLimits();
  times(1000, () => limits.allow('ann', START));
  expect(times(288, (at) => limits.allow(`sender ${at}`, START)).every(Boolean)).toBe(true);
  expect(limits.allow('ann', START + 10 * MINUTE)).toBe(true);
});

it('remembers no sender it refused, and forgets everybody after a day', () => {
  const limits = makeLimits();
  times(5000, (at) => limits.allow(`sender ${at}`, START));
  expect(limits.senders).toBe(LIMITS.all.most);
  limits.allow('ann', START + 24 * HOUR);
  expect(limits.senders).toBe(1);
});

it('keeps senders apart from copy to copy only by a code that is made new each time', () => {
  const [one, other] = [makeLimits(), makeLimits()];
  times(12, () => one.allow('ann', START));
  // This is what memory cannot do: the other copy knows nothing about it.
  expect(one.allow('ann', START)).toBe(false);
  expect(other.allow('ann', START)).toBe(true);
  expect(JSON.stringify(one)).not.toContain('ann');
});

it('lets one host be asked 60 times in 10 minutes, with and without www', () => {
  const mayAsk = makeHostLimit();
  expect(times(60, (at) => mayAsk(at % 2 ? 'www.shop.example' : 'shop.example', START)).every(Boolean)).toBe(true);
  expect(mayAsk('shop.example', START + 1)).toBe(false);
  expect(mayAsk('www.shop.example', START + 1)).toBe(false);
  expect(mayAsk('other.example', START + 1)).toBe(true);
  expect(mayAsk('shop.example', START + 10 * MINUTE)).toBe(true);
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
