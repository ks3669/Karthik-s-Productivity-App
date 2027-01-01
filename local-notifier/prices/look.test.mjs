import { describe, expect, it, vi } from 'vitest';
import { isLooked, isOwnLink } from './answer.mjs';
import { MOST_CALLS } from './asker.mjs';
import { lookFor } from './look.mjs';
import { makeList, makeWeb } from './madeUp/web.mjs';

const OPEN = { text: 'User-agent: *\nDisallow:' };
const page = (title, body) => ({ text: `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>` });

/** Looks in a made-up internet, and checks what must be true of every look. */
async function look(ask, places, mayAskList) {
  const { asked, get, endOf } = makeWeb(places);
  const looked = await lookFor(typeof ask === 'string' ? { name: ask } : ask, { get, mayAskList });
  expect(isLooked(looked)).toBe(true);
  expect(asked.length).toBeLessThanOrEqual(MOST_CALLS);
  expect(new Set(asked).size).toBe(asked.length);
  // The rules of a host come before its pages. They are known as well when another host sent on to them.
  for (const [at, url] of asked.entries()) {
    const { host, pathname } = new URL(url);
    if (pathname !== '/robots.txt' && host !== 'www.wikidata.org') expect(asked.slice(0, at).flatMap((one) => [one, endOf(one)])).toContain(`https://${host}/robots.txt`);
  }
  for (const { link } of looked.offers ?? []) expect(isOwnLink(link, looked.site)).toBe(true);
  return { looked, asked };
}

/** Companies here end in '.example', which nobody can own. 'name.com' is what the reader asks, so it sends on. */
const at = (slug, home, more = {}) => ({
  [`https://www.${slug}.com/robots.txt`]: OPEN,
  [`https://www.${slug}.com/`]: home,
  ...Object.fromEntries(Object.entries(more).map(([path, place]) => [`https://www.${slug}.com${path}`, place]))
});

describe('a look at price pages', () => {
  it('finds the student page on the host asked first, though the front page sends on to a player', async () => {
    const { looked, asked } = await look({ site: 'tunehaven.example' }, {
      'https://tunehaven.example/robots.txt': { to: 'https://www.tunehaven.example/robots.txt' },
      'https://www.tunehaven.example/robots.txt': OPEN,
      'https://play.tunehaven.example/robots.txt': OPEN,
      'https://support.tunehaven.example/robots.txt': OPEN,
      'https://tunehaven.example/': { to: 'https://play.tunehaven.example/' },
      'https://play.tunehaven.example/': { page: 'tunehaven-player.html' },
      'https://tunehaven.example/student': { to: 'https://www.tunehaven.example/us/student/' },
      'https://www.tunehaven.example/us/student/': { page: 'tunehaven-student.html' },
      'https://www.tunehaven.example/premium': { page: 'tunehaven-premium.html' }
    });
    expect(looked).toEqual({
      state: 'found', site: 'tunehaven.example', pages: 3,
      offers: [{
        groups: ['students'],
        said: 'Try Tunehaven Premium Student free for 1 month, just $5.99/month after that.',
        terms: 'Offer available only to students at an accredited college or university.',
        link: 'https://www.tunehaven.example/us/student/'
      }]
    });
    expect(asked.some((url) => url.includes('accounts.'))).toBe(false);
  });

  it('shows nothing of a large shop that names groups and prices everywhere', async () => {
    const offers = { page: 'bramble-offers.html' };
    const { looked } = await look('Bramble', at('bramble', { page: 'bramble-home.html' }, { '/shop/offers': offers, '/education': offers, '/business/military': offers }));
    expect(looked).toEqual({ state: 'nothing', site: 'bramble.com', pages: 4 });
  });

  it('finds the one true offer on a page full of prices, and only on pages of the company', async () => {
    const { looked, asked } = await look('The Glasshouse Museum', at('glasshousemuseum', { page: 'glasshouse-home.html' }, { '/visit/tickets': { page: 'glasshouse-tickets.html' } }));
    expect(looked.offers).toEqual([{
      groups: ['seniors', 'military'],
      said: 'Visitors aged 65 and over and veterans save 25% on a day ticket.',
      terms: 'Seniors and veterans must show a valid ID at the desk.',
      link: 'https://www.glasshousemuseum.com/visit/tickets'
    }]);
    expect(asked.some((url) => /another|careers|\.pdf/.test(url))).toBe(false);
  });
});

describe('the rules of a site', () => {
  it('says that a site refuses when its rules forbid everything, and asks no page of it', async () => {
    const { looked, asked } = await look('Reelbox', { 'https://www.reelbox.com/robots.txt': { text: 'User-agent: *\nDisallow: /' }, 'https://www.reelbox.com/': page('Reelbox', 'Students save 50%.') });
    expect(looked).toEqual({ state: 'refuses', site: 'reelbox.com' });
    expect(asked.filter((url) => url.startsWith('https://www.reelbox.com'))).toEqual(['https://www.reelbox.com/robots.txt']);
  });

  it('reads on where rules with a star forbid only some pages, and never asks those', async () => {
    const rules = { text: 'User-agent: *\nDisallow: /*?q=\nDisallow: /private*\nDisallow: /*/print$' };
    const { looked, asked } = await look('Fernwood Books', {
      ...at('fernwoodbooks', { page: 'fernwood-home.html' }, { '/educators': { page: 'fernwood-educators.html' } }), 'https://www.fernwoodbooks.com/robots.txt': rules
    });
    expect(looked.offers).toEqual([{ groups: ['teachers'], said: 'Teachers get 20% off books for their classroom.', terms: 'Educators must verify their school email once a year.', link: 'https://www.fernwoodbooks.com/educators' }]);
    expect(asked.some((url) => /private|\?q=/.test(url))).toBe(false);
  });

  it('leaves out a page that it was sent on to where the rules forbid it', async () => {
    const { looked } = await look('Fernwood Books', {
      ...at('fernwoodbooks', page('Fernwood Books', '<a href="/student">Students</a>'), { '/student': { to: 'https://club.fernwoodbooks.com/student' } }),
      'https://club.fernwoodbooks.com/robots.txt': { text: 'User-agent: *\nDisallow: /' },
      'https://club.fernwoodbooks.com/student': page('Students', '<p>Students save 50% on all books.</p>')
    });
    expect(looked).toEqual({ state: 'nothing', site: 'fernwoodbooks.com', pages: 1 });
  });

  it.each([401, 403, 429, 503])('says that a site refuses when its front page answers %i', async (status) => {
    expect((await look('Quillmart', at('quillmart', { status }))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
  });

  it('says so too when a site opens its front page alone and sends the program away everywhere else', async () => {
    const shut = Object.fromEntries(['/student', '/students', '/military', '/discounts', '/pricing', '/plans', '/education', '/student-discount'].map((path) => [path, { status: 403 }]));
    expect((await look('Quillmart', at('quillmart', page('Quillmart', '<p>Hello</p>'), shut))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
    expect((await look('Quillmart', at('quillmart', page('Quillmart', '<p>Hello</p>'), { ...shut, '/plans': { status: 404 } }))).looked).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 1 });
    expect((await look('Quillmart', at('quillmart', page('Quillmart', '<p>Students save 20% on every order.</p>'), shut))).looked.state).toBe('found');
  });

  it('knows a page that only asks whether somebody is human', async () => {
    expect((await look('Quillmart', at('quillmart', page('Just a moment...', 'Checking your browser')))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
  });
});

describe('whose site it is', () => {
  const forge = { page: 'ironwood-forge.html' };

  it('does not take another business with a part of the name', async () => {
    expect((await look('Ironwood', at('ironwood', forge, { '/discounts': forge }))).looked).toEqual({ state: 'no-site' });
    expect((await look('Ironwood Fitness', at('ironwoodfitness', forge, { '/discounts': forge }))).looked).toEqual({ state: 'no-site' });
  });

  const club = { id: 'Q11', label: 'Ironwood', description: 'American chain of climbing gyms', sites: ['https://www.ironwoodclub.example/'] };
  const atClub = {
    'https://www.ironwoodclub.example/robots.txt': OPEN,
    'https://www.ironwoodclub.example/': { page: 'ironwood-club.html' },
    'https://www.ironwoodclub.example/membership': page('Membership - Ironwood', '<p>Veterans and students save 15% on a year.</p>')
  };

  it('goes where the open list says when the guess is somebody else, past a tree and a song', async () => {
    const list = makeList('Ironwood', [{ id: 'Q9', label: 'ironwood', description: 'species of tree' }, { id: 'Q10', label: 'Ironwood', description: 'song by a band' }, club]);
    const { looked } = await look('Ironwood', { ...at('ironwood', forge), ...list, ...atClub }, true);
    expect(looked).toMatchObject({ state: 'found', site: 'ironwoodclub.example', offers: [{ groups: ['military', 'students'] }] });
  });

  it('believes the open list and not a page of exactly the same name', async () => {
    const same = page('Ironwood', '<p>Veterans save 10% on every gate.</p>');
    const { looked } = await look('Ironwood', { ...at('ironwood', same), ...makeList('Ironwood', [club]), ...atClub }, true);
    expect(looked.site).toBe('ironwoodclub.example');
  });

  it('keeps a page that says the name when the list knows it only as a second name of a company that does not', async () => {
    const list = makeList('Ironwood', [{ id: 'Q12', label: 'Ironwood Pharma', aliases: ['Ironwood'], description: 'American company', sites: ['https://www.ironwoodpharma.example/'] }]);
    const pharma = { 'https://www.ironwoodpharma.example/robots.txt': OPEN, 'https://www.ironwoodpharma.example/': page('Ironwood Pharma | Medicines', '') };
    const { looked } = await look('Ironwood', { ...at('ironwood', { page: 'ironwood-club.html' }), ...list, ...pharma }, true);
    expect(looked.site).toBe('ironwood.com');
  });

  it('asks the list about a page that could not say its name, because it sent the program away', async () => {
    const { looked } = await look('Ironwood', { ...at('ironwood', { status: 403 }), ...makeList('Ironwood', [club]), ...atClub }, true);
    expect(looked.site).toBe('ironwoodclub.example');
  });

  it('asks nothing of the open list as long as that is not allowed', async () => {
    const same = page('Ironwood', '<p>Veterans save 10% on every gate.</p>');
    const { looked, asked } = await look('Ironwood', { ...at('ironwood', same), ...makeList('Ironwood', [club]), ...atClub });
    expect(asked.some((url) => url.includes('wikidata'))).toBe(false);
    expect(looked).toMatchObject({ state: 'found', site: 'ironwood.com' });
  });

  it('never takes a page at a place that many companies share', async () => {
    const list = makeList('Ironwood', [{ ...club, sites: ['https://www.facebook.com/ironwood'] }]);
    const { looked, asked } = await look('Ironwood', { ...list, 'https://www.facebook.com/robots.txt': OPEN, 'https://www.facebook.com/ironwood': page('Ironwood', '') }, true);
    expect(looked).toEqual({ state: 'no-site' });
    expect(asked.some((url) => url.includes('facebook.com/'))).toBe(false);
  });

  it('takes the website in English and no longer one that has ended', async () => {
    const more = (language) => ({ qualifiers: { P407: [{ datavalue: { value: { id: language } } }] } });
    const list = makeList('Ironwood', [{ ...club, sites: [{ url: 'https://www.ironwood.it/', more: more('Q652') }, { url: 'https://old.ironwood.example/', more: { rank: 'preferred', qualifiers: { P582: [{}] } } }, { url: 'https://www.ironwoodclub.example/', more: more('Q1860') }] }]);
    expect((await look('Ironwood', { ...list, ...atClub }, true)).looked.site).toBe('ironwoodclub.example');
  });

  it('goes to the company itself and not to where its people sign in', async () => {
    const list = makeList('Fernwood 24', [{ id: 'Q13', label: 'Fernwood 24', description: 'subscription to books', sites: [{ url: 'https://app.fern.example/', more: { rank: 'preferred' } }, 'https://www.fernwood.example/24'] }]);
    const places = {
      'https://www.fernwood24.com/robots.txt': OPEN, 'https://www.fernwood24.com/': { to: 'https://app.fern.example/' }, 'https://app.fern.example/robots.txt': OPEN, 'https://app.fern.example/': page('Fernwood 24', 'Sign in'),
      'https://www.fernwood.example/robots.txt': OPEN, 'https://www.fernwood.example/24': page('Fernwood 24 | Plans', '<p>Students save 20% on a year.</p>'), ...list
    };
    expect((await look('Fernwood 24', places, true)).looked).toMatchObject({ state: 'found', site: 'fernwood.example' });
  });

  it('asks the company behind a plus that has no site of its own', async () => {
    expect((await look('Quillmart+', at('quillmart', page('Quillmart', '<p>Students save 20% on a year.</p>')))).looked).toMatchObject({ state: 'found', site: 'quillmart.com' });
    expect((await look('Quillmart+', at('quillmart', page('Quill and Mart Lawyers', '<p>Students save 20%.</p>')))).looked).toEqual({ state: 'no-site' });
  });

  it('does not take an address that is for sale, or one that was sent on to a seller', async () => {
    expect((await look('Ironwood Fitness', at('ironwoodfitness', page('ironwoodfitness.com is for sale', '<p>Ironwood Fitness</p>')))).looked).toEqual({ state: 'no-site' });
    const sold = { 'https://www.ironwoodfitness.com/robots.txt': OPEN, 'https://www.ironwoodfitness.com/': { to: 'https://www.hugedomains.com/ironwood' }, 'https://www.hugedomains.com/robots.txt': OPEN, 'https://www.hugedomains.com/ironwood': page('Ironwood Fitness', '') };
    expect((await look('Ironwood Fitness', sold)).looked).toEqual({ state: 'no-site' });
  });

  it('tries another ending for a name that nobody else has by chance, and not for a common word', async () => {
    const there = (host, title) => ({ [`https://www.${host}/robots.txt`]: OPEN, [`https://www.${host}/`]: page(title, '<p>Seniors save 20% on a day ticket.</p>') });
    expect((await look('Fernwood Zoo', there('fernwoodzoo.org', 'Fernwood Zoo'))).looked).toMatchObject({ state: 'found', site: 'fernwoodzoo.org' });
    expect((await look('Ironwood', there('ironwood.org', 'Ironwood'))).looked).toEqual({ state: 'no-site' });
  });

  it('reads the site that was asked for, and searches nowhere', async () => {
    const places = { 'https://www.ironwoodforge.example/robots.txt': OPEN, 'https://www.ironwoodforge.example/': forge };
    const { looked, asked } = await look({ site: 'ironwoodforge.example' }, places);
    expect(looked).toMatchObject({ state: 'found', site: 'ironwoodforge.example', offers: [{ groups: ['military'], said: 'Veterans save 10% on every gate.' }] });
    expect(asked.some((url) => url.includes('wikidata'))).toBe(false);
  });
});

describe('what a look gives back', () => {
  it('has one offer for each group, the clearest, and one with several groups where a sentence names them', async () => {
    const body = '<p>We offer special discounts for students.</p><p>Students and teachers save 30% on every plan.</p><p>Military discount available to veterans.</p><p>Veterans pay $5 a month.</p>';
    const { looked } = await look('Fernwood Books', at('fernwoodbooks', page('Fernwood Books', body)));
    expect(looked.offers.map(({ groups, said }) => [groups.join(), said])).toEqual([['students,teachers', 'Students and teachers save 30% on every plan.'], ['military', 'Veterans pay $5 a month.']]);
  });

  it('never reads more than eight pages or asks more than twelve times', async () => {
    const links = Array.from({ length: 30 }, (_, i) => `<a href="/student-offer-${i}">Student offer</a>`).join('');
    const all = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`/student-offer-${i}`, page(`Offer ${i}`, links)]));
    const { looked, asked } = await look('Fernwood Books', at('fernwoodbooks', page('Fernwood Books', links), all));
    expect(looked).toEqual({ state: 'nothing', site: 'fernwoodbooks.com', pages: 8 });
    expect(asked.length).toBeLessThanOrEqual(12);
  });

  it('counts a page once, though two addresses lead to it', async () => {
    const home = page('Fernwood Books', '<a href="/student">Students</a><a href="/college">College</a>');
    const student = { to: 'https://www.fernwoodbooks.com/offers/student' };
    const { looked } = await look('Fernwood Books', at('fernwoodbooks', home, { '/student': student, '/college': student, '/offers/student': page('Students', '<p>Students save 20% on all books.</p>') }));
    expect(looked).toMatchObject({ state: 'found', pages: 2 });
  });

  it('gives what it has when nothing answers any more', async () => {
    const { get } = makeWeb(at('fernwoodbooks', page('Fernwood Books', '<p>Students save 20% on all books.</p>')));
    let calls = 0;
    const tired = async (url) => ((calls += 1) > 2 ? { status: 0, url, type: '', text: '' } : get(url));
    expect(await lookFor({ name: 'Fernwood Books' }, { get: tired })).toMatchObject({ state: 'found', pages: 1 });
  });

  it('always answers, whatever it is asked and whatever it gets', async () => {
    const odd = [async () => { throw new Error('broken'); }, async () => undefined, async () => ({}), async () => ({ status: 200, url: 'no address', type: 7, text: null }),
      async (url) => ({ status: 200, url, type: 'text/html', text: '<a href="/student">'.repeat(5000) }), async (url) => ({ status: 200, url, type: 'application/json', text: '{"search":[{"id":5},null],"claims":7}' })];
    for (const get of odd) for (const ask of [{ name: 'Ironwood' }, { name: 'Яблоко' }, { site: 'ironwood.example' }, {}, null]) {
      expect(isLooked(await lookFor(ask, { get }))).toBe(true);
    }
  });

  it('writes nothing to a log and asks nothing by itself', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(globalThis, 'fetch')];
    await look('Bramble', at('bramble', { page: 'bramble-home.html' }, { '/shop/offers': { page: 'bramble-offers.html' } }));
    spies.forEach((spy) => { expect(spy).not.toHaveBeenCalled(); spy.mockRestore(); });
  });
});
