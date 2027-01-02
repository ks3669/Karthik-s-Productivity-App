import { describe, expect, it } from 'vitest';
import { readRules, rulesFrom } from './rules.mjs';

const may = (rules, path) => readRules(rules.join('\n'))(`https://www.fernwood.example${path}`);

describe('the rules of a site for programs', () => {
  it('forbids everything with a lonely slash', () => {
    expect(may(['User-agent: *', 'Disallow: /'], '/')).toBe(false);
    expect(may(['User-agent: *', 'Disallow: /'], '/student')).toBe(false);
  });

  it('does not take a rule with a star for the whole site', () => {
    const rules = ['User-agent: *', 'Disallow: /*?sort=', 'Disallow: /*/private/'];
    expect(may(rules, '/')).toBe(true);
    expect(may(rules, '/student')).toBe(true);
    expect(may(rules, '/books?sort=price')).toBe(false);
    expect(may(rules, '/a/b/private/c')).toBe(false);
  });

  it('reads a rule without its stroke as if it had one', () => {
    expect(may(['User-agent: *', 'Disallow: student'], '/student/plans')).toBe(false);
    expect(may(['User-agent: *', 'Disallow: student'], '/my/student')).toBe(true);
    expect(may(['User-agent: *', 'Disallow: /', 'Allow: student'], '/student')).toBe(true);
    expect(may(['User-agent: *', 'Disallow: *student'], '/my/student')).toBe(false);
  });

  it('lets only the rules themselves be read in any case', () => {
    expect(may(['User-agent: *', 'Disallow: /'], '/robots.txt')).toBe(true);
    expect(may(['User-agent: *', 'Disallow: /'], '/robots.txt?a')).toBe(false);
  });

  it('takes a dollar sign for the end', () => {
    const rules = ['User-agent: *', 'Disallow: /*.pdf$', 'Disallow: /$'];
    expect(may(rules, '/offer.pdf')).toBe(false);
    expect(may(rules, '/offer.pdf?page=2')).toBe(true);
    expect(may(rules, '/')).toBe(false);
    expect(may(rules, '/plans')).toBe(true);
  });

  it('lets the longer rule win, and the allowing one when both are equally long', () => {
    expect(may(['User-agent: *', 'Disallow: /shop', 'Allow: /shop/student'], '/shop/student')).toBe(true);
    expect(may(['User-agent: *', 'Allow: /shop', 'Disallow: /shop/student'], '/shop/student')).toBe(false);
    expect(may(['User-agent: *', 'Disallow: /plans', 'Allow: /plans'], '/plans')).toBe(true);
  });

  it('follows a group for our own name and then no other', () => {
    const rules = ['User-agent: *', 'Disallow: /', '', 'User-agent: Price-Page-Check/1.0', 'Disallow: /private'];
    expect(may(rules, '/student')).toBe(true);
    expect(may(rules, '/private/a')).toBe(false);
    expect(may(['User-agent: price-page-check', 'Disallow: /', '', 'User-agent: *', 'Disallow:'], '/')).toBe(false);
  });

  it('keeps several names over one group together, and puts groups of one name together', () => {
    const rules = ['User-agent: otherbot', 'User-agent: *', 'Disallow: /a', '', 'User-agent: lastbot', 'Disallow: /', '', 'User-agent: *', 'Disallow: /b'];
    expect(may(rules, '/a')).toBe(false);
    expect(may(rules, '/b')).toBe(false);
    expect(may(rules, '/c')).toBe(true);
  });

  it('does not give one program the rules of the next after an empty rule', () => {
    expect(may(['User-agent: *', 'Disallow:', 'User-agent: otherbot', 'Disallow: /'], '/')).toBe(true);
  });

  it('reads through comments, capitals, odd line ends and lines about other things', () => {
    const rules = '\uFEFF# hello\r\nUSER-AGENT: * # all\r\nCrawl-delay: 5\r\nSitemap: https://www.fernwood.example/map.xml\r\ndisallow: /Search # no';
    expect(readRules(rules)('https://www.fernwood.example/Search?q=a')).toBe(false);
    expect(readRules(rules)('https://www.fernwood.example/search')).toBe(true);
  });

  it.each(['Useragent: *', 'User agent: *', 'USER-AGENTS:*', '\u00EF\u00BB\u00BFUser-agent: *', '  User-agent :  *  '])('understands who is meant by: %s', (line) => {
    expect(readRules(`${line}\nDisallow: /student`)('https://fernwood.example/student')).toBe(false);
  });

  it('knows the same address in another way of writing', () => {
    expect(may(['User-agent: *', 'Disallow: /%7Eanna', 'Disallow: /caf%c3%a9'], '/~anna')).toBe(false);
    expect(may(['User-agent: *', 'Disallow: /café'], '/caf%C3%A9')).toBe(false);
  });

  it('forbids nothing when there are no rules or a page came instead of them', () => {
    expect(may([''], '/student')).toBe(true);
    expect(may(['<!doctype html><html><body>Not found</body></html>'], '/student')).toBe(true);
  });

  it('asks nothing where the rules could not be read', () => {
    const at = (status) => rulesFrom({ status, text: 'User-agent: *\nDisallow: /x' })('https://www.fernwood.example/');
    expect([200, 404, 403].map(at)).toEqual([true, true, true]);
    expect([0, 429, 500, 503].map(at)).toEqual([false, false, false, false]);
  });

  it('is done at once with a rule made of stars', () => {
    const began = performance.now();
    expect(may(['User-agent: *', `Disallow: /${'*a'.repeat(400)}*b`], `/${'a'.repeat(2000)}`)).toBe(true);
    expect(performance.now() - began).toBeLessThan(500);
  });

  it('reads only whole lines of a file that was cut off', () => {
    const text = 'User-agent: *\nDisallow: /private\nDisallow: /';
    expect(rulesFrom({ status: 200, text })('https://fernwood.example/student')).toBe(false);
    expect(['/student', '/private'].map((path) => rulesFrom({ status: 200, text, cut: true })(`https://fernwood.example${path}`))).toEqual([true, false]);
  });

  it('is done at once with a file that was made to keep it busy', () => {
    const lines = (count, line) => Array.from({ length: count }, (_, i) => `Disallow: ${line}${i}`).join('\n');
    const files = [lines(5_000, `/${'*a'.repeat(40)}`), lines(5_000, `/*${'a'.repeat(80)}`), `Disallow${' '.repeat(490_000)}x`, `Disallow: ${'a '.repeat(240_000)}x`, `Disallow: a${`${' '.repeat(3_000)}a`.repeat(160)}`, '\n'.repeat(490_000), `Disallow: /${'%61'.repeat(160_000)}`];
    for (const file of files) {
      const began = performance.now();
      const mayRead = rulesFrom({ status: 200, text: `User-agent: *\n${file}` });
      for (let i = 0; i < 60; i++) mayRead(`https://fernwood.example/${'a'.repeat(200)}${i}`);
      // Each takes less than a twentieth of a second on a usual machine. The first of them took more than one second.
      expect(performance.now() - began, file.slice(0, 40)).toBeLessThan(500);
    }
  });

  it('asks nothing where there are more rules than can be checked, and reads as much of a file as the standard asks for', () => {
    const many = (count) => readRules(`User-agent: *\n${Array.from({ length: count }, (_, i) => `Disallow: /a${i}/`).join('\n')}`);
    expect(many(4_000)('https://fernwood.example/student')).toBe(true);
    expect(many(4_000)('https://fernwood.example/a3999/x')).toBe(false);
    expect(many(6_000)('https://fernwood.example/student')).toBe(false);
    const long = `User-agent: *\n${'# a note\n'.repeat(50_000)}Disallow: /student\n${'# a note\n'.repeat(50_000)}Disallow: /plans\n`;
    expect(['/student', '/plans'].map((path) => rulesFrom({ status: 200, text: long })(`https://fernwood.example${path}`))).toEqual([false, true]);
  });
});
