import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUPS, MOST, isAnswer, isAsk, isLooked, isName, isOwnLink, isSite } from './answer.mjs';

const examples = JSON.parse(readFileSync(new URL('./answers.examples.json', import.meta.url), 'utf8'));

describe('what a look at price pages may answer', () => {
  it.each(examples.good.map((answer) => [answer.state, answer]))('takes a made-up answer of the kind %s', (_, answer) => {
    expect(isAnswer(answer)).toBe(true);
  });

  it.each(examples.bad.map(({ why, answer }) => [why, answer]))('refuses %s', (_, answer) => {
    expect(isAnswer(answer)).toBe(false);
  });

  it('has an example of every kind of answer', () => {
    expect([...new Set(examples.good.map(({ state }) => state))].sort()).toEqual(['found', 'later', 'no-site', 'nothing', 'refuses', 'unreadable']);
  });

  it('takes every group, and a sentence and a count at their limits', () => {
    const offer = (group) => ({ groups: [group], said: 'x'.repeat(MOST.said), link: 'https://t.example/a' });
    expect(GROUPS.every((group) => isLooked({ state: 'found', site: 't.example', pages: MOST.pages, offers: [offer(group)] }))).toBe(true);
    expect(isLooked({ state: 'found', site: 't.example', pages: 1, offers: [{ ...offer('students'), said: 'x'.repeat(MOST.said + 1) }] })).toBe(false);
    expect(isLooked({ state: 'found', site: 't.example', pages: 1, offers: [{ ...offer('students'), terms: 'x'.repeat(MOST.said + 1) }] })).toBe(false);
  });

  it.each(examples.looked.good.map((looked) => [looked.state, looked]))('takes from the reader a made-up %s', (_, looked) => {
    expect(isLooked(looked)).toBe(true);
    // The server adds the moment. Without it, what was found or not found may not leave.
    expect(isAnswer(looked)).toBe(['refuses', 'unreadable', 'no-site'].includes(looked.state));
  });

  it.each(examples.looked.bad.map(({ why, looked }) => [why, looked]))('refuses from the reader: %s', (_, looked) => {
    expect(isLooked(looked)).toBe(false);
  });

  it('takes a moment with and without parts of a second', () => {
    const nothing = { state: 'nothing', site: 't.example', pages: 2 };
    expect(isAnswer({ ...nothing, read: '2027-01-01T22:19:30Z' })).toBe(true);
    expect(isAnswer({ ...nothing, read: new Date(0).toISOString() })).toBe(true);
    expect(isAnswer({ ...nothing, read: '2027-01-01 22:19:30' })).toBe(false);
    expect(isAnswer({ ...nothing, read: 1798841970000 })).toBe(false);
  });

  it('knows which links belong to a site', () => {
    expect(isOwnLink('https://www.spotify.com/us/student/', 'spotify.com')).toBe(true);
    expect(isOwnLink('https://spotify.com/', 'spotify.com')).toBe(true);
    expect(isOwnLink('https://spotify.com.evil.example/', 'spotify.com')).toBe(false);
    expect(isOwnLink('https://evilspotify.com/', 'spotify.com')).toBe(false);
    expect(isOwnLink('https://spotify.com:8443/', 'spotify.com')).toBe(false);
    expect(isOwnLink(`https://spotify.com/${'a'.repeat(MOST.link)}`, 'spotify.com')).toBe(false);
    expect(isOwnLink(undefined, 'spotify.com')).toBe(false);
  });
});

describe('what may be asked', () => {
  it.each(examples.asks.good.map((ask) => [JSON.stringify(ask), ask]))('takes %s', (_, ask) => {
    expect(isAsk(ask)).toBe(true);
  });

  it.each(examples.asks.bad.map(({ why, ask }) => [why, ask]))('refuses %s', (_, ask) => {
    expect(isAsk(ask)).toBe(false);
  });

  it('takes a name and a site at their limits and nothing longer', () => {
    expect(isName('a'.repeat(MOST.name))).toBe(true);
    expect(isName('a'.repeat(MOST.name + 1))).toBe(false);
    expect(isSite(`${'a'.repeat(MOST.site - 4)}.com`)).toBe(false);
    expect(isSite(`${'a'.repeat(60)}.com`)).toBe(true);
  });

  it('takes four digits in a row in a name, and never five', () => {
    expect(isName('Studio 1234')).toBe(true);
    expect(isName('Studio 12345')).toBe(false);
  });
});
