import { describe, expect, it } from 'vitest';
import { guessesFor, inOrder, keyOf, linksIn } from './pages.mjs';

const FRONT = 'https://www.fernwood.example/';
const picked = (links, from = FRONT) => inOrder(linksIn({ links: links.map(([href, words = '']) => ({ href, words })) }, from), new Set()).map(({ url }) => url.replace('https://www.fernwood.example', ''));

describe('which links of a page are worth a look', () => {
  it('takes pages for a group first, then discounts, then prices', () => {
    expect(picked([['/premium', 'Premium'], ['/pricing', 'Pricing'], ['/offers', 'Offers'], ['/educators', 'Educators'], ['/student-discount', 'Students']]))
      .toEqual(['/student-discount', '/educators', '/offers', '/pricing', '/premium']);
  });

  it('goes by the words of a link when its address says nothing', () => {
    expect(picked([['/p/4711', 'Military discount'], ['/p/4712', 'Our story']])).toEqual(['/p/4711']);
  });

  it('leaves out news, work, sign-in, files and what a school has for its students', () => {
    expect(picked([['/blog/student-discounts'], ['/careers/students'], ['/login?next=/student', 'Student plan'], ['/military-offer.pdf', 'Military offer'], ['/student-stories', 'Student stories'], ['/sports/college-football', 'College football'],
      ['https://mycareer.fernwood.example/military', 'Military']])).toEqual([]);
  });

  it('puts an article with a long name behind the pages that sell', () => {
    expect(picked([['/tips/four-reasons-your-student-needs-a-better-lamp'], ['/plans']])).toEqual(['/plans', '/tips/four-reasons-your-student-needs-a-better-lamp']);
  });

  it('stays with the company, on any of its hosts, and always asks safely', () => {
    expect(picked([['https://shop.fernwood.example/student'], ['http://www.fernwood.example/military'], ['https://fernwood.example.evil.example/student'], ['https://www.other.example/student'],
      ['mailto:student@fernwood.example'], ['javascript:student()'], ['https://www.fernwood.example:8443/students'], ['https://[bad/student']]))
      .toEqual(['https://shop.fernwood.example/student', '/military']);
  });

  it('leaves out other countries, except the one it began in', () => {
    expect(picked([['/de/student'], ['/fr-fr/student'], ['/en-us/student'], ['/us/students']])).toEqual(['/en-us/student', '/us/students']);
    expect(picked([['/uk/student'], ['/de/student']], `${FRONT}uk/`)).toEqual(['/uk/student']);
  });

  it('takes two links to one page for one', () => {
    expect(picked([['/student/?utm_source=footer', 'Students'], ['/student', 'Students'], ['/Student#top', 'Students']])).toEqual(['/student/']);
    expect(keyOf('https://fernwood.example/plans/index.html')).toBe(keyOf('https://www.fernwood.example/plans'));
  });
});

describe('links that do not say "discount"', () => {
  it.each([
    ['help with money', ['/p/1', 'Lifeline'], ['/p/2', 'Bill payment assistance'], ['/p/3', 'Low-income program'], ['/p/4', 'Reduced fares'], ['/p/5', 'Museums for All'], ['/community-access-pass', 'Community']],
    ['an age', ['/p/1', '55+ plans'], ['/p/2', '60 and over'], ['/p/3', 'Older adults'], ['/p/4', 'Golden pass']],
    ['work that cares for others', ['/healthcare', 'Healthcare'], ['/heroes', 'Heroes'], ['/p/3', 'Those who serve']],
    ['what something costs', ['/fares', 'Fares'], ['/tuition', 'Tuition'], ['/p/3', 'Fees and dues']]
  ])('are worth a look when they name %s', (_, ...links) => {
    expect(picked(links).sort()).toEqual(links.map(([href]) => href).sort());
  });
  it('are not when they name another kind of help', () => {
    expect(picked([['/p/1', 'Roadside assistance'], ['/p/2', 'Travel assistance'], ['/p/3', 'Size 55 lamps'], ['/p/4', 'Get early access']])).toEqual([]);
  });
});

describe('what the front page leads to', () => {
  const GUESSED = 3.5;
  const ranks = (links, isFront = true) => linksIn({ links: links.map(([href, words]) => ({ href, words })) }, FRONT, isFront).map(({ url, rank }) => [url.replace('https://www.fernwood.example', ''), rank < GUESSED]);
  const many = Array.from({ length: 20 }, (_, at) => [`/lamps/${at}`, `Lamp ${at}`]);
  it('goes before an address that nobody links to', () => {
    expect(ranks([['/visit', 'Visit'], ['/programs', 'Programs'], ...many])).toEqual([['/visit', true], ['/programs', true]]);
    expect(ranks([['/visit', 'Visit'], ...many], false)).toEqual([['/visit', false]]);
  });
  it('does so for three pages when there are many links, so that a guess still has its turn', () => {
    expect(ranks([['/visit', 'Visit'], ['/programs', 'Programs'], ['/events', 'Events'], ['/schools', 'Schools'], ...many]).filter(([, isFirst]) => isFirst)).toHaveLength(3);
  });
  it('does not when it stands on another host, whose rules would cost a call of their own', () => {
    expect(ranks([['https://tickets.fernwood.example/visit', 'Visit'], ...many]).every(([, isFirst]) => !isFirst)).toBe(true);
  });
});

/** Real front pages have 15 to 40 links, and a look has eight pages. */
describe('the order on a front page with many links', () => {
  const many = Array.from({ length: 20 }, (_, at) => [`/lamps/${at}`, `Lamp ${at}`]);
  const order = (...links) => {
    const found = linksIn({ links: [...many, ...links].map(([href, words]) => ({ href, words })) }, FRONT, true);
    return inOrder([...found, ...guessesFor([FRONT], found)], new Set()).map(({ url }) => url.replace('https://www.fernwood.example', ''));
  };
  it('has the answers to usual questions first, and the help after the best guesses', () => {
    expect(order(['/help', 'Help'], ['/faq', 'FAQ']).slice(0, 4)).toEqual(['/faq', '/student', '/military', '/help']);
  });
  it('has the pages of a trade behind the best guesses, and each takes the place of a weak one', () => {
    expect(order(['/loans', 'Personal loans'], ['/auto', 'Auto'])).toEqual(['/student', '/military', '/students', '/discounts', '/pricing', '/loans', '/auto', '/education']);
  });
  it('lets no more than three pages of a trade go before the last guess', () => {
    expect(order(['/loans', 'Loans'], ['/auto', 'Auto'], ['/mortgages', 'Mortgages'], ['/classes', 'Classes']).slice(-2)).toEqual(['/education', '/classes']);
  });
  it.each([['Zoo for Everyone', 'Zoo for children'], ['Fernwood Connect', "Let's connect"], ['Save', 'Save your work'], ['Coupons', 'Coupling'], ['Reduced Fees', 'Reduced Noise'], ['Frontline Unlimited', 'Skyline Unlimited']])('has "%s" before all guesses, and "%s" nowhere', (words, others) => {
    expect(order(['/p/1', words])[0]).toBe('/p/1');
    expect(order(['/p/1', others])).not.toContain('/p/1');
  });
});

it('a page called "Community Discount" is no place to talk', () => {
  expect(picked([['/community', 'Community Discount']])).toEqual(['/community']);
  expect(picked([['/community', 'Community']])).toEqual([]);
});

describe('pages that are guessed', () => {
  const paths = (picks) => picks.map(({ url }) => url);

  it('looks on the host that was asked first before the one it was sent on to', () => {
    const picks = paths(inOrder(guessesFor(['https://www.tunehaven.example/', 'https://play.tunehaven.example/home'], []), new Set()));
    expect(picks.indexOf('https://www.tunehaven.example/student')).toBe(0);
    expect(picks.indexOf('https://play.tunehaven.example/student')).toBeGreaterThan(picks.indexOf('https://www.tunehaven.example/students'));
  });

  it('guesses no page that a link leads to already', () => {
    const links = linksIn({ links: [{ href: '/college', words: 'Students' }, { href: '/plans-and-pricing', words: 'Plans' }] }, FRONT);
    expect(paths(guessesFor([FRONT], links)).map((url) => new URL(url).pathname)).toEqual(['/military', '/discounts', '/education']);
  });

  it('guesses no second page for students once one was read', () => {
    const rest = paths(inOrder(guessesFor([FRONT], []), new Set([keyOf(`${FRONT}student`)]), [`${FRONT}us/student/`]));
    expect(rest.some((url) => url.includes('student'))).toBe(false);
    expect(rest).toContain(`${FRONT}pricing`);
  });
});
