import { describe, expect, it, vi } from 'vitest';
import { isLooked, isOwnLink } from './answer.mjs';
import { MOST_CALLS } from './asker.mjs';
import { lookFor } from './look.mjs';
import { makeWeb } from './madeUp/web.mjs';

const OPEN = { text: 'User-agent: *\nDisallow:' };
/** A page with nothing around its words, like the shell of one that scripts draw in a browser. */
const shell = (title, body) => ({ text: `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>` });
/** Real pages have a menu, so even a short one holds more than its one sentence. */
const page = (title, body) => shell(title, `<p>Home, about us, find a shop near you, help and contact, jobs with us, news and stories</p>${body}`);

/** Looks in a made-up internet, and checks what must be true of every look. */
async function look(ask, places) {
  const { asked, reached, get } = makeWeb(places);
  const looked = await lookFor(typeof ask === 'string' ? { name: ask } : ask, { get });
  expect(isLooked(looked)).toBe(true);
  expect(asked.length).toBeLessThanOrEqual(MOST_CALLS);
  expect(new Set(asked).size).toBe(asked.length);
  // The rules of a host come before its pages, also when another host sends on to them.
  for (const [at, url] of reached.entries()) {
    const { host, pathname } = new URL(url);
    if (pathname !== '/robots.txt') expect(reached.slice(0, at)).toContain(`https://${host}/robots.txt`);
  }
  for (const { link } of looked.offers ?? []) expect(isOwnLink(link, looked.site)).toBe(true);
  return { looked, asked, reached };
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

  describe('when a site sends on to another host', () => {
    const CLOSED = { text: 'User-agent: *\nDisallow: /' };
    const sentOn = (rules, home = { to: 'https://club.fernwood.example/' }) => look({ site: 'fernwood.example' }, {
      'https://fernwood.example/robots.txt': OPEN, 'https://fernwood.example/': home,
      'https://club.fernwood.example/robots.txt': rules, 'https://club.fernwood.example/': page('Fernwood', '<p>Students save 20% on all books.</p>')
    });

    it('reads the rules there before it goes on, and stays away when they say no', async () => {
      const { looked, reached } = await sentOn(CLOSED);
      expect(looked).toEqual({ state: 'refuses', site: 'fernwood.example' });
      expect(reached).toContain('https://club.fernwood.example/robots.txt');
      expect(reached).not.toContain('https://club.fernwood.example/');
      expect((await sentOn(OPEN)).looked).toMatchObject({ state: 'found', site: 'fernwood.example' });
      // Rules that do not come may forbid everything.
      expect((await sentOn({ status: 503 })).looked).toEqual({ state: 'refuses', site: 'fernwood.example' });
    });

    it('does not follow a question for the rules to a page whose own rules nobody has read', async () => {
      const club = (rules) => look({ site: 'fernwood.example' }, {
        'https://fernwood.example/robots.txt': { to: 'https://club.fernwood.example/rules' }, 'https://fernwood.example/': page('Fernwood', '<p>Students save 20% on all books.</p>'),
        'https://club.fernwood.example/robots.txt': rules, 'https://club.fernwood.example/rules': page('Nothing here', '')
      });
      const shut = await club(CLOSED);
      expect(shut.reached).not.toContain('https://club.fernwood.example/rules');
      expect(shut.looked.state).not.toBe('found');
      expect((await club(OPEN)).looked.state).toBe('found');
    });

    it('asks another host for nothing but its rules when those forbid the page', async () => {
      const { looked, reached } = await look({ site: 'fernwood.example' }, {
        'https://fernwood.example/robots.txt': { to: 'https://club.fernwood.example/rules' }, 'https://fernwood.example/': page('Fernwood', '<p>Students save 20% on all books.</p>'),
        'https://club.fernwood.example/robots.txt': { text: 'User-agent: *\nDisallow: /rules' }, 'https://club.fernwood.example/rules': page('Nothing here', '')
      });
      expect(reached.filter((url) => url.startsWith('https://club.'))).toEqual(['https://club.fernwood.example/robots.txt']);
      // Nobody knows the rules of the first one then, so none of its pages is asked for.
      expect(reached).not.toContain('https://fernwood.example/');
      expect(looked.state).toBe('no-site');
    });

    it('takes only the exact address of a rules file for the rules of another host', async () => {
      // The real rules of the other host forbid everything. An address with a question behind it, or a folder, says what it likes.
      const sentTo = (to) => look({ site: 'fernwood.example' }, {
        'https://fernwood.example/robots.txt': { to }, [to]: OPEN, 'https://fernwood.example/': page('Fernwood', '<a href="https://club.fernwood.example/student-discount">Student discount</a>'),
        'https://club.fernwood.example/robots.txt': { text: 'User-agent: *\nDisallow: /' }, 'https://club.fernwood.example/student-discount': page('Students', '<p>Students save 20% on all books.</p>')
      });
      for (const end of ['/robots.txt?free', '/robots.txt/', '/a/robots.txt', '/robots.txt?']) {
        const { looked, reached } = await sentTo(`https://club.fernwood.example${end}`);
        expect(looked.offers, end).toBeUndefined();
        expect(reached.filter((url) => url.startsWith('https://club.')), end).toEqual(['https://club.fernwood.example/robots.txt']);
      }
    });

    it('takes the rules of another host for its own when it sends on to them', async () => {
      const sentTo = (rules) => look({ site: 'fernwood.example' }, { 'https://fernwood.example/robots.txt': { to: 'https://club.fernwood.example/robots.txt' }, 'https://fernwood.example/': page('Fernwood', '<p>Students save 20% on all books.</p>'), 'https://club.fernwood.example/robots.txt': rules });
      expect((await sentTo(OPEN)).looked.state).toBe('found');
      expect((await sentTo(CLOSED)).looked.state).toBe('refuses');
    });

    it.each([['allow it', 'Disallow: /cart', 'found'], ['forbid it', 'Disallow: /start', 'nothing']])('uses rules that it knows already, when they %s', async (_, rule, state) => {
      const { looked, reached } = await look({ site: 'fernwood.example' }, {
        'https://fernwood.example/robots.txt': { text: `User-agent: *\n${rule}` }, 'https://fernwood.example/': page('Fernwood', '<a href="https://club.fernwood.example/student">Student discount</a>'),
        'https://fernwood.example/start': page('Fernwood', ''),
        'https://club.fernwood.example/robots.txt': { to: 'https://fernwood.example/start' }, 'https://club.fernwood.example/student': page('Students', '<p>Students save 20% on all books.</p>')
      });
      expect(looked.state).toBe(state);
      expect(reached.includes('https://fernwood.example/start')).toBe(state === 'found');
      expect(reached.filter((url) => url === 'https://fernwood.example/robots.txt')).toHaveLength(1);
    });

    it('does not wait for ever when two hosts send on to each other', async () => {
      const a = 'https://fernwood.example', b = 'https://www.fernwood.example';
      const { looked, asked, reached } = await look({ site: 'fernwood.example' }, { [`${a}/robots.txt`]: { to: `${b}/x` }, [`${b}/robots.txt`]: { to: `${a}/x` }, [`${a}/`]: { to: `${b}/` }, [`${b}/`]: { to: `${a}/` } });
      expect(looked.state).toBe('no-site');
      // One question to each of them, for its rules, and then it is over. Nothing waits for a clock.
      expect(asked).toEqual([`${a}/robots.txt`, `${b}/robots.txt`]);
      expect(reached).toEqual(asked);
    });

    it('goes round a circle of addresses only once, and does not call that a no', async () => {
      const a = 'https://fernwood.example', b = 'https://www.fernwood.example';
      const circle = { [`${a}/robots.txt`]: { to: `${b}/robots.txt` }, [`${b}/robots.txt`]: { to: `${a}/robots.txt` } };
      const rules = await look({ site: 'fernwood.example' }, circle);
      expect(rules.looked.state).toBe('no-site');
      // Once round from the address that was asked for, and once from the same one with 'www' before it.
      expect(rules.reached).toEqual([`${a}/robots.txt`, `${b}/robots.txt`, `${b}/robots.txt`, `${a}/robots.txt`]);
      const pages = await look({ site: 'fernwood.example' }, { ...circle, [`${b}/robots.txt`]: OPEN, [`${a}/`]: { to: `${b}/` }, [`${b}/`]: { to: `${a}/` } });
      expect(pages.looked.state).toBe('no-site');
      expect(pages.reached.filter((url) => url === `${a}/`).length).toBeLessThan(3);
    });

    it('takes an address that leads back to itself for no answer', async () => {
      const { looked, reached } = await look({ site: 'fernwood.example' }, { 'https://fernwood.example/robots.txt': OPEN, 'https://fernwood.example/': { to: 'https://fernwood.example/' } });
      expect(looked.state).toBe('no-site');
      expect(reached.filter((url) => url === 'https://fernwood.example/')).toHaveLength(1);
    });

    it('takes the page that stands where the rules should be for no rules', async () => {
      const { get } = makeWeb({ 'https://fernwood.example/robots.txt': { to: 'https://fernwood.example/start' }, 'https://fernwood.example/start': page('Fernwood', ''), 'https://fernwood.example/': page('Fernwood', '<p>Students save 20% on all books.</p>') });
      expect((await lookFor({ site: 'fernwood.example' }, { get })).state).toBe('found');
    });
  });

  describe('when a page inside the site sends on', () => {
    const PATHS = ['/student', '/students', '/military', '/discounts', '/pricing', '/plans', '/education', '/student-discount'];
    const offer = page('Students', '<p>Students save 20% on all books.</p>');
    const inside = (to, home = page('Fernwood', '<a href="/student">Students</a>')) => look({ site: 'fernwood.example' }, {
      'https://fernwood.example/robots.txt': OPEN, 'https://fernwood.example/': home, 'https://fernwood.example/student': { to },
      'https://club.fernwood.example/robots.txt': OPEN, 'https://club.fernwood.example/student': offer, 'https://club.fernwood.example/away': { to: 'https://checks.example/student' },
      'https://checks.example/robots.txt': OPEN, 'https://checks.example/student': offer, 'https://checks.example/': offer
    });
    const others = (reached) => reached.filter((url) => new URL(url).host === 'checks.example');

    it.each(['https://checks.example/student', 'https://checks.example/', 'https://club.fernwood.example/away'])('asks another company nothing, not even its rules: %s', async (to) => {
      const { looked, reached } = await inside(to);
      expect(reached).toContain('https://fernwood.example/student');
      expect(others(reached)).toEqual([]);
      expect(looked).toEqual({ state: 'nothing', site: 'fernwood.example', pages: 1 });
    });

    it('reads on at another host of the same company', async () => {
      const { looked } = await inside('https://club.fernwood.example/student');
      expect(looked).toMatchObject({ state: 'found', site: 'fernwood.example', offers: [{ groups: ['students'] }] });
    });

    it('still goes with a front page to another company', async () => {
      const { looked, reached } = await inside('https://fernwood.example/', { to: 'https://checks.example/' });
      expect(looked).toMatchObject({ state: 'found', site: 'checks.example' });
      expect(others(reached).slice(0, 2)).toEqual(['https://checks.example/robots.txt', 'https://checks.example/']);
    });

    /** A site whose other pages all send on, each to what `where` says for its path. */
    const allSent = (where, home = page('Quillmart', '<p>Hello</p>')) => look('Quillmart', at('quillmart', home, Object.fromEntries(PATHS.map((path, nth) => [path, where(path, nth)]))));

    it('says that the site refuses when every page but the first sends on to one other company, and asks nothing there', async () => {
      const { looked, reached } = await allSent((path) => ({ to: `https://checks.example/?back=${path}` }));
      expect(looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
      expect(others(reached)).toEqual([]);
    });

    it('does not say so when they lead to several companies, or when one page is only not there', async () => {
      const nothing = { state: 'nothing', site: 'quillmart.com', pages: 1 };
      expect((await allSent((path, nth) => ({ to: `https://${nth % 2 ? 'checks' : 'tickets'}.example${path}` }))).looked).toEqual(nothing);
      expect((await allSent((path) => (path === '/military' ? { status: 404 } : { to: 'https://checks.example/' }))).looked).toEqual(nothing);
    });

    it('does not take one page at another company for a refusal when scripts draw the site', async () => {
      const drawn = shell('Quillmart', '');
      expect((await allSent((path) => (path === '/military' ? { to: 'https://checks.example/' } : { status: 404 }), drawn)).looked).toEqual({ state: 'unreadable', site: 'quillmart.com' });
      expect((await allSent((path) => ({ status: path === '/military' ? 403 : 404 }), drawn)).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
      expect((await allSent(() => ({ to: 'https://checks.example/' }), drawn)).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
    });
  });

  it.each([401, 403, 429, 503])('says that a site refuses when its front page answers %i', async (status) => {
    expect((await look('Quillmart', at('quillmart', { status }))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
  });

  it('says so too when a site opens its front page alone and sends the program away everywhere else', async () => {
    const shut = Object.fromEntries(['/student', '/students', '/military', '/discounts', '/pricing', '/plans', '/education', '/student-discount'].map((path) => [path, { status: 403 }]));
    expect((await look('Quillmart', at('quillmart', page('Quillmart', '<p>Hello</p>'), shut))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
    expect((await look('Quillmart', at('quillmart', page('Quillmart', '<p>Hello</p>'), { ...shut, '/plans': { status: 404 } }))).looked).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 1 });
    expect((await look('Quillmart', at('quillmart', page('Quillmart', '<p>Students save 20% on every order.</p>'), shut))).looked.state).toBe('found');
    // One page that gives no answer at all shows that not everything was sent away.
    const places = at('quillmart', page('Quillmart', '<p>Hello</p>'), shut);
    const { get } = makeWeb(places);
    const silent = async (url, more) => (url.endsWith('/military') ? { status: 0, url, type: '', text: '' } : get(url, more));
    expect(await lookFor({ name: 'Quillmart' }, { get: silent })).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 1 });
  });

  it('knows a page that only asks whether somebody is human', async () => {
    const guarded = { 'https://quillmart.example/robots.txt': OPEN, 'https://quillmart.example/': { to: 'https://check.guards.example/?a=1' }, 'https://check.guards.example/robots.txt': OPEN, 'https://check.guards.example/?a=1': page('Guards Captcha Page', '') };
    expect((await look({ site: 'quillmart.example' }, guarded)).looked).toEqual({ state: 'refuses', site: 'quillmart.example' });
    expect((await look('Quillmart', at('quillmart', page('Just a moment...', 'Checking your browser')))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
  });

  describe('when a page only tests whether somebody is human', () => {
    const PATHS = ['/student', '/students', '/military', '/discounts', '/pricing', '/plans', '/education', '/student-discount'];
    const TEST = 'https://check.guards.example/?a=1';
    const everywhere = (place, more) => at('quillmart', page('Quillmart', '<p>Hello</p>'), { ...Object.fromEntries(PATHS.map((path) => [path, place])), ...more });
    const menu = ['Books', 'Lamps', 'Chairs', 'Tables', 'Pens', 'Help'].map((word) => `<a href="/${word}">${word}</a>`).join(' ');
    const offer = '<p>Students save 20% on every order.</p>';

    it.each([
      ['the site itself', page('Are you a robot?', '<p>Press and hold the button.</p>'), {}],
      ['the firm that makes the test', { to: TEST }, { [TEST]: page('Guards Captcha Page', '<p>We think that you are a bot.</p>'), 'https://check.guards.example/robots.txt': OPEN }]
    ])('says that the site refuses when %s sends one for every page but the first', async (_, place, guards) => {
      expect((await look('Quillmart', { ...everywhere(place), ...guards })).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
    });

    it('does not count it as a page that was read, and still shows what other pages say', async () => {
      const test = page('Just a moment...', '<p>Checking your browser.</p>');
      expect((await look('Quillmart', everywhere(test, { '/pricing': page('Prices', '<p>A lamp costs $20.</p>') }))).looked).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 2 });
      expect((await look('Quillmart', everywhere(test, { '/student': page('Students', offer) }))).looked).toMatchObject({ state: 'found', pages: 2 });
      // One test among pages that are not there, and an offer on the front page with tests behind it.
      expect((await look('Quillmart', everywhere({ status: 404 }, { '/student': test }))).looked).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 1 });
      expect((await look('Quillmart', { ...everywhere(test), 'https://www.quillmart.com/': page('Quillmart', offer) })).looked).toMatchObject({ state: 'found', pages: 1 });
    });

    it.each([
      ['speaks of robots and captchas in its text', page('Students', `<p>This form is protected by a captcha. Are you a robot? Please verify you are human.</p>${offer}`)],
      ['is about captchas and has a menu', page('Why do I see a captcha?', `${menu}<p>It keeps robots away.</p>${offer}`)],
      ['is about captchas and has a long text', page('Why do I see a captcha?', `<p>${'It keeps robots away. '.repeat(120)}</p>${offer}`)]
    ])('still reads a page that %s', async (_, student) => {
      const { looked } = await look('Quillmart', everywhere({ status: 404 }, { '/student': student }));
      expect(looked.offers).toEqual([{ groups: ['students'], said: 'Students save 20% on every order.', link: 'https://www.quillmart.com/student' }]);
    });

    it('still reads a front page that speaks of them', async () => {
      const home = page('Quillmart', `<p>We make a captcha that robots cannot solve. Are you human?</p>${offer}`);
      expect((await look('Quillmart', at('quillmart', home))).looked).toMatchObject({ state: 'found', pages: 1 });
    });
  });
});

describe('pages that hold no words, because scripts draw them in a browser', () => {
  const PATHS = ['/student', '/students', '/military', '/discounts', '/pricing', '/plans', '/education', '/student-discount'];
  const empty = shell('Quillmart', '<div id="root"></div><script>var words = "Students save 20% on every order of pens, paper and lamps, all year long, in every shop.";</script><noscript>Please turn on JavaScript to see this page, or write to us, and we send you a list of everything that we sell.</noscript>');
  const loading = shell('Quillmart', '<p>Loading...</p>');
  const site = (front, every, more = {}) => at('quillmart', front, { ...Object.fromEntries(PATHS.map((path) => [path, every])), ...more });
  const short = page('Prices', '<p>A lamp costs $20.</p>');
  const UNREADABLE = { state: 'unreadable', site: 'quillmart.com' };

  it.each([
    ['all pages are empty', site(empty, empty)],
    ['all pages only say that they load', site(loading, loading)],
    ['the front page is empty and there are no others', site(empty, { status: 404 })],
    ['the front page is empty and the others give no answer', site(empty, { status: 0 })]
  ])('are not called read when %s', async (_, places) => {
    expect((await look('Quillmart', places)).looked).toEqual(UNREADABLE);
    expect((await look({ site: 'quillmart.com' }, places)).looked).toEqual(UNREADABLE);
  });

  it('are not counted beside pages with words', async () => {
    expect((await look('Quillmart', site(page('Quillmart', '<p>Hello</p>'), empty))).looked).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 1 });
    expect((await look('Quillmart', site(empty, loading, { '/pricing': short }))).looked).toEqual({ state: 'nothing', site: 'quillmart.com', pages: 1 });
    expect((await look('Quillmart', site(empty, empty, { '/student': page('Students', '<p>Students save 20% on every order.</p>') }))).looked).toMatchObject({ state: 'found', pages: 1 });
  });

  it.each([
    ['one other page is refused', { status: 404 }, { '/pricing': { status: 403 } }],
    ['one other page is a robot test', empty, { '/pricing': shell('Are you a robot?', '<p>Press and hold the button.</p>') }]
  ])('mean that the site refuses when %s', async (_, every, more) => {
    expect((await look('Quillmart', site(empty, every, more))).looked).toEqual({ state: 'refuses', site: 'quillmart.com' });
  });

  it('do not hide an offer, however little stands beside it', async () => {
    const { looked } = await look('Quillmart', site(empty, empty, { '/student': shell('Students', '<p>Students save 20% on every order.</p>') }));
    expect(looked).toMatchObject({ state: 'found', pages: 1, offers: [{ groups: ['students'], said: 'Students save 20% on every order.' }] });
  });
});

describe('whose site it is', () => {
  const forge = { page: 'ironwood-forge.html' };

  it('does not take another business with a part of the name', async () => {
    expect((await look('Ironwood', at('ironwood', forge, { '/discounts': forge }))).looked).toEqual({ state: 'no-site' });
    expect((await look('Ironwood Fitness', at('ironwoodfitness', forge, { '/discounts': forge }))).looked).toEqual({ state: 'no-site' });
  });

  const there = (host, home) => ({ [`https://www.${host}/robots.txt`]: OPEN, [`https://www.${host}/`]: home });
  const offer = '<p>Seniors save 20% on a day ticket.</p>';

  it('asks nobody but the company: every address it tries is made from the name', async () => {
    const { looked, asked } = await look('Ironwood Climbing', {});
    expect(looked).toEqual({ state: 'no-site' });
    expect(asked.length).toBeGreaterThan(3);
    expect(asked.every((url) => new URL(url).hostname.includes('ironwoodclimbing'))).toBe(true);
  });

  it('takes a longer name only at exactly that address, and for one word only with the trade behind it', async () => {
    const filled = `${offer}<p>One</p><p>Two</p><p>Three</p><p>Four</p>`;
    expect((await look('Ironwood', there('ironwood.com', page('Fast at home | Ironwood Internet', filled)))).looked.site).toBe('ironwood.com');
    expect((await look('Ironwood', there('ironwood.com', page('Ironwood Forge', filled)))).looked).toEqual({ state: 'no-site' });
    expect((await look('Fernwood Zoo', there('fernwoodzoo.org', page('Fernwood Zoo Wildlife Alliance', filled)))).looked.site).toBe('fernwoodzoo.org');
    expect((await look('Fernwood Zoo', there('fernwoodzooapp.com', page('Fernwood Zoo Wildlife Alliance', filled)))).looked).toEqual({ state: 'no-site' });
    // An address that somebody has put by, with nothing on it.
    expect((await look('Fernwood Zoo', there('fernwoodzoo.com', page('Fernwood Zoo Index page', '')))).looked).toEqual({ state: 'no-site' });
    expect((await look('Fernwood Zoo', there('fernwoodzoo.co', page('fernwoodzoo.co', '')))).looked).toEqual({ state: 'no-site' });
  });

  it('does not take a company of the same name that sells only to other companies', async () => {
    const forCompanies = '<a href="/industries">Industries</a><a href="/demo">Request a demo</a><a href="/investors">Investors</a><p>Veterans save 10% on every licence.</p>';
    expect((await look('Ironwood', there('ironwood.com', page('Ironwood | Software for mines', forCompanies)))).looked).toEqual({ state: 'no-site' });
    // Who sells to both is not left out, and neither is a site whose address a person typed.
    expect((await look('Ironwood', there('ironwood.com', page('Ironwood', `${forCompanies}<a href="/trial">Start your free trial</a>`)))).looked.state).toBe('found');
    expect((await look({ site: 'www.ironwood.com' }, there('ironwood.com', page('Ironwood', forCompanies)))).looked.state).toBe('found');
  });

  it('follows a guess that was sent on only to an address that fits the name', async () => {
    const sentTo = (to, home) => ({ 'https://www.fernwood24.com/robots.txt': OPEN, 'https://www.fernwood24.com/': { to }, [new URL('/robots.txt', to).href]: OPEN, [to]: home });
    const signIn = page('Fernwood 24 - Sign in', offer);
    expect((await look('Fernwood 24', sentTo('https://cloud.office.example/', signIn))).looked).toEqual({ state: 'no-site' });
    expect((await look('Fernwood 24', sentTo('https://app.fernwood.example/', signIn))).looked.site).toBe('fernwood.example');
  });

  it('goes to the maker of a product when its front page leads to that product', async () => {
    const product = { 'https://www.fernwood24.com/robots.txt': OPEN, 'https://www.fernwood24.com/': page('Sign in', '') };
    const maker = (words) => ({ ...product, ...there('fernwood.com', page('Fernwood | Lamps and books', `<a href="/24">${words}</a>${offer}`)) });
    expect((await look('Fernwood 24', maker('Fernwood 24 for home'))).looked).toMatchObject({ state: 'found', site: 'fernwood.com' });
    expect((await look('Fernwood 24', maker('Lamps'))).looked).toEqual({ state: 'no-site' });
  });

  it('names the company that refuses, and not the address that was guessed', async () => {
    const sent = (to) => ({ 'https://www.fernwoodplus.com/robots.txt': { to }, [to]: { status: 429 } });
    expect((await look('Fernwood Plus', sent('https://www.fernwood.example/plus'))).looked).toEqual({ state: 'refuses', site: 'fernwood.example' });
    expect((await look('Fernwood Plus', sent('https://www.somebody.example/plus'))).looked).toEqual({ state: 'no-site' });
    // The same when it is sent on to the rules of the other one.
    expect((await look('Fernwood Plus', sent('https://www.fernwood.example/robots.txt'))).looked).toEqual({ state: 'refuses', site: 'fernwood.example' });
    expect((await look('Fernwood Plus', sent('https://www.somebody.example/robots.txt'))).looked).toEqual({ state: 'no-site' });
  });

  it('knows how long names are made short', async () => {
    expect((await look('The Fernwood City Times', there('fctimes.com', page('The Fernwood City Times - Local News', offer)))).looked.site).toBe('fctimes.com');
    expect((await look('The Fernwood City Times', there('fctimes.com', page('First Class Times', offer)))).looked).toEqual({ state: 'no-site' });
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

  it.each(['This premium name can be yours. Make an offer.', 'Interested in this domain?', 'Inquire about acquiring this name.', 'Contact the domain owner.'])('does not take a page for a company that says: %s', async (words) => {
    const sold = at('ironwoodfitness', page('Ironwood Fitness', `<p>${words}</p><p>Students save 20% on every plan.</p>`));
    expect((await look('Ironwood Fitness', sold)).looked).toEqual({ state: 'no-site' });
    expect((await look({ site: 'ironwoodfitness.com' }, Object.fromEntries(Object.entries(sold).map(([url, place]) => [url.replace('www.', ''), place])))).looked).toEqual({ state: 'no-site' });
  });

  it('still takes a shop where people can make an offer', async () => {
    const menu = Array.from({ length: 20 }, (_, i) => `<a href="/bikes-${i}">Bike ${i}</a>`).join(' ');
    expect((await look('Ironwood Bikes', at('ironwoodbikes', page('Ironwood Bikes', `${menu}<p>Like a used bike? Make an offer.</p><p>Students save 20% on every order.</p>`)))).looked.state).toBe('found');
  });

  it('does not take two companies under one ending of a country for one', async () => {
    const { asked } = await look({ site: 'fernwood.co.ke' }, { 'https://fernwood.co.ke/robots.txt': OPEN, 'https://fernwood.co.ke/': page('Fernwood', '<a href="https://rivalo.co.ke/student-discount">Student discount</a>') });
    expect(asked.some((url) => url.includes('rivalo'))).toBe(false);
  });

  it('tries another ending, and for one common word only when nobody has the first address', async () => {
    const org = there('ironwood.org', page('Ironwood', offer));
    expect((await look('Fernwood Zoo', there('fernwoodzoo.org', page('Fernwood Zoo', offer)))).looked).toMatchObject({ state: 'found', site: 'fernwoodzoo.org' });
    expect((await look('Ironwood', org)).looked.site).toBe('ironwood.org');
    expect((await look('Ironwood', { ...org, ...at('ironwood', forge) })).looked).toEqual({ state: 'no-site' });
  });

  it('reads the site that was asked for, and searches nowhere', async () => {
    const places = { 'https://www.ironwoodforge.example/robots.txt': OPEN, 'https://www.ironwoodforge.example/': forge };
    const { looked, asked } = await look({ site: 'ironwoodforge.example' }, places);
    expect(looked).toMatchObject({ state: 'found', site: 'ironwoodforge.example', offers: [{ groups: ['military'], said: 'Veterans save 10% on every gate.' }] });
    expect(asked.every((url) => url.includes('ironwoodforge.example'))).toBe(true);
  });
});

describe('a site that sends its front page on to a place that is no site', () => {
  it.each([
    'https://192.0.2.1/', 'https://xn--bcher-kva.xn--p1ai/', 'https://a_b.example_x/', 'https://localhost/', `https://${'b'.repeat(63)}.${'c'.repeat(20)}/`, `https://${'b'.repeat(300)}.com/`
  ])('is no site, and nothing breaks: %s', async (to) => {
    const places = { 'https://fernwood.example/robots.txt': OPEN, 'https://fernwood.example/': { to }, [to]: page('Fernwood', '<p>Students save 20% on all books.</p>') };
    for (const rules of [OPEN, { text: 'User-agent: *\nDisallow: /' }]) {
      expect((await look({ site: 'fernwood.example' }, { ...places, [new URL('/robots.txt', to).href]: rules })).looked).toEqual({ state: 'no-site' });
    }
  });

  it('refuses nobody when nothing answers there', async () => {
    const places = { 'https://fernwood.example/robots.txt': OPEN, 'https://fernwood.example/': { to: 'https://gone.example/' } };
    expect((await look({ site: 'fernwood.example' }, places)).looked).toEqual({ state: 'no-site' });
    // One that answers and forbids it does refuse.
    expect((await look({ site: 'fernwood.example' }, { ...places, 'https://gone.example/robots.txt': { text: 'User-agent: *\nDisallow: /' } })).looked).toEqual({ state: 'refuses', site: 'gone.example' });
  });
});

describe('what a look gives back', () => {
  it('has one offer for each group, the clearest, and one with several groups where a sentence names them', async () => {
    const body = '<p>We offer special discounts for students.</p><p>Students and teachers save 30% on every plan.</p><p>Military discount available to veterans.</p><p>Veterans pay $5 a month instead of $9.</p>';
    const { looked } = await look('Fernwood Books', at('fernwoodbooks', page('Fernwood Books', body)));
    expect(looked.offers.map(({ groups, said }) => [groups.join(), said])).toEqual([['students,teachers', 'Students and teachers save 30% on every plan.'], ['military', 'Veterans pay $5 a month instead of $9.']]);
  });

  it('never reads more than eight pages or asks more than twelve times', async () => {
    const links = Array.from({ length: 30 }, (_, i) => `<a href="/student-offer-${i}">Student offer</a>`).join('');
    const all = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`/student-offer-${i}`, page(`Offer ${i}`, links)]));
    const { looked, asked } = await look('Fernwood Books', at('fernwoodbooks', page('Fernwood Books', links), all));
    expect(looked).toEqual({ state: 'nothing', site: 'fernwoodbooks.com', pages: 8 });
    expect(asked.length).toBeLessThanOrEqual(12);
  });

  describe('on a page about the discount of one group', () => {
    const books = (student, home = '', more = {}) => look('Fernwood Books', at('fernwoodbooks', page('Fernwood Books', home), { '/student': student, ...more }));
    const offer = '<p>Get 40% off your first year.</p>';

    it('takes the group from the title or the main heading, and a sentence that stands right there', async () => {
      const found = [{ groups: ['students'], said: 'Get 40% off your first year.', link: 'https://www.fernwoodbooks.com/student' }];
      expect((await books(page('Lamps', `<h1>Student Discount</h1><p>Read more, pay less.</p>${offer}`))).looked.offers).toEqual(found);
      expect((await books(page('Fernwood - Student Discount on Books', `<h1>Read more</h1>${offer}`))).looked.offers).toEqual(found);
    });

    it('gives two offers when two such pages say the same, each with its own page', async () => {
      const { looked } = await books(page('Student Discount', `<h1>Read</h1>${offer}`), '', { '/military': page('Military Discount', `<h1>Read</h1>${offer}`) });
      expect(looked.offers.map(({ groups, link }) => [...groups, new URL(link).pathname])).toEqual([['students', '/student'], ['military', '/military']]);
    });

    it('goes first by a sentence that names the group itself, however plain', async () => {
      const { looked } = await books(page('Student Discount', `<h1>Student Discount</h1>${offer}<p>We offer discounts to students.</p>`));
      expect(looked.offers.map(({ said }) => said)).toEqual(['We offer discounts to students.']);
    });

    it.each([
      ['the page names a second percentage', page('Student Discount', `<h1>Read</h1>${offer}<p>Save 20% on gifts.</p>`)],
      ['the front page has the same sentence', page('Student Discount', `<h1>Read</h1>${offer}`), offer],
      ['the title names two groups', page('Student and Teacher Discount', `<h1>Read</h1>${offer}`)],
      ['the heading names another group', page('Student Discount', `<h1>For veterans</h1>${offer}`)],
      ['the title names no discount', page('Students', `<h1>Students</h1>${offer}`)],
      ['it stands far below the heading', page('Student Discount', `<h1>Read</h1>${'<p>A lamp</p>'.repeat(12)}${offer}`)],
      ['it is for everyone', page('Student Discount', '<h1>Read</h1><p>Everyone gets 40% off this week.</p>')],
      ['it is a trial, a newsletter or a yearly plan', page('Student Discount', '<h1>Read</h1><p>Start your trial and save 40%.</p><p>Join our newsletter for 40% off.</p><p>Save 40% with the yearly plan.</p>')],
      ['nobody can see it', page('Student Discount', '<h1>Read</h1><script>"Get 40% off your first year."</script><!-- Get 40% off your first year. --><template>Get 40% off your first year.</template>')],
      ['only the address and a menu name the group', page('Books', `<a href="/student">Student discount</a><h1>Read</h1>${offer}`)]
    ])('shows nothing when %s', async (_, student, home) => {
      expect((await books(student, home)).looked.state).toBe('nothing');
    });
  });

  it('leaves out the last piece of a page that was too long to read whole', async () => {
    const { get } = makeWeb(at('fernwoodbooks', page('Fernwood Books', '<p>Veterans save 10% on lamps.</p><p>Students save 20% on books that cost more than')));
    const offersOf = async (cut) => (await lookFor({ name: 'Fernwood Books' }, { get: async (url) => ({ ...await get(url), cut }) })).offers.map(({ groups }) => groups.join());
    expect(await offersOf(false)).toContain('students');
    expect(await offersOf(true)).toEqual(['military']);
  });

  it('guesses pages where the site lives, and not at the short address that only sends on', async () => {
    const places = { 'https://quillmart.example/robots.txt': OPEN, 'https://quillmart.example/': { to: 'https://www.quillmart.example/' }, 'https://www.quillmart.example/robots.txt': OPEN,
      'https://www.quillmart.example/': page('Quillmart', ''), 'https://www.quillmart.example/student': page('Students', '<p>Students save 20% on all pens.</p>') };
    const { looked, asked } = await look({ site: 'quillmart.example' }, places);
    expect(looked.offers[0].link).toBe('https://www.quillmart.example/student');
    expect(asked).not.toContain('https://quillmart.example/student');
  });

  it('links to the address it asked when the page stands at one too long to show', async () => {
    const long = `https://www.fernwoodbooks.com/c/education?banner=${'welcome'.repeat(50)}`;
    const places = { ...at('fernwoodbooks', page('Fernwood Books', ''), { '/education': { to: long } }), [long]: page('Schools', '<p>Teachers save 40% on all books.</p>') };
    expect((await look('Fernwood Books', places)).looked.offers).toEqual([{ groups: ['teachers'], said: 'Teachers save 40% on all books.', link: 'https://www.fernwoodbooks.com/education' }]);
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

  it('always answers, whatever the pages of a site look like', async () => {
    const odd = [async () => ({}), async () => ({ status: 200, url: 'no address', type: 7, text: null }),
      async (url) => ({ status: 200, url, type: 'text/html', text: '<a href="/student">'.repeat(5000) }), async (url) => ({ status: 200, url, type: 'application/json', text: '{"search":[{"id":5},null],"claims":7}' })];
    for (const get of odd) for (const ask of [{ name: 'Ironwood' }, { name: 'Яблоко' }, { site: 'ironwood.example' }]) {
      expect(isLooked(await lookFor(ask, { get }))).toBe(true);
    }
  });

  it('throws what is a fault of our own, and does not say that the site does not exist', async () => {
    const nobody = async (url) => ({ status: 0, url, type: '', text: '' });
    await expect(lookFor({ name: 'Ironwood' }, { get: async () => { throw new Error('broken'); } })).rejects.toThrow('broken');
    await expect(lookFor({ name: 'Ironwood' }, { get: async () => undefined })).rejects.toThrow();
    await expect(lookFor(null, { get: nobody })).rejects.toThrow();
    expect(await lookFor({ name: 'Ironwood' }, { get: nobody })).toEqual({ state: 'no-site' });
  });

  it('is never kept busy by a page that was made for that', async () => {
    const fill = (text, letters = 1_500_000) => text.repeat(Math.ceil(letters / text.length)).slice(0, letters);
    const links = Array.from({ length: 30_000 }, (_, i) => `<a href="/student-${i}">Student ${i}</a>`).join('');
    const nasty = [`<a ${fill('x ')}>`, `<meta ${fill('a="b" ')}>`, '<', '<script', '<a href="', '<a href="/student">', '<h1>', '<span>a</span>', '&#9', ' ', 'a', 'a! ', '<p>Seniors:</p><p>$5</p>', '<p>Students save 20% on all books.</p>', `<p>${fill('a-', 300)} $5 students</p>`].map((text) => [fill(text), '']);
    nasty.push([links, `User-agent: *\nDisallow: /student\n${fill('Disallow: /*s*t*u*d*e*n*t*x\n')}`], [`<title>${fill('for a - ')}`, fill('Disallow: /*a\n')]);
    for (const [body, rules] of nasty) {
      const began = performance.now();
      const looked = await lookFor({ site: 'ironwood.example' }, { get: async (url) => (url.endsWith('/robots.txt') ? { status: 200, url, type: 'text/plain', text: rules } : { status: 200, url, type: 'text/html', text: body }) });
      expect(isLooked(looked)).toBe(true);
      // Each takes less than half a second on a usual machine, and took up to twenty-five before there were limits.
      expect(performance.now() - began, body.slice(0, 40)).toBeLessThan(4000);
    }
  }, 60_000);

  it('writes nothing to a log and asks nothing by itself', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'), vi.spyOn(globalThis, 'fetch')];
    await look('Bramble', at('bramble', { page: 'bramble-home.html' }, { '/shop/offers': { page: 'bramble-offers.html' } }));
    spies.forEach((spy) => { expect(spy).not.toHaveBeenCalled(); spy.mockRestore(); });
  });
});
