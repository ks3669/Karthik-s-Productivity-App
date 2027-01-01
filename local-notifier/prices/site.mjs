import { lookUp } from './companyList.mjs';
import { readHtml } from './html.mjs';
import { companyIn, companyOf, hostIn, isNamed, slugOf, wordsOf } from './names.mjs';

/**
 * Finds the website of a company. A wrong one is worse than none: a sentence of somebody else's shop would stand
 * under the name of this company.
 *
 * @typedef {{ asked: string, url: string, seen: import('./html.mjs').Seen }} Home
 *   A front page that was read. `asked` is the address it was asked at, `url` where it ended.
 */

/** These answers say that the site exists and does not want programs. */
export const SENT_AWAY = [401, 403, 429, 503];
/** A page that stands in the way of programs, though it answers as if all were well. */
const IS_GUARD = /^(?:just a moment|attention required|access denied|access to this page|pardon our interruption|robot or human|are you (?:a )?(?:human|robot)|security check|verify(?:ing)? you are|human verification|bot verification|please wait|request (?:blocked|rejected)|403 forbidden|error 403)/i;
/** An address that nobody uses and somebody sells. */
const IS_FOR_SALE = /\b(?:domain|website|\.(?:com|org|net|co|io|app))\b.{0,40}\b(?:for sale|is parked|parked (?:free|domain)|is available for purchase)\b|\bbuy this domain\b|\bparked domain\b|\bdomain name for sale\b/i;
const SELLERS = new Set(['hugedomains.com', 'sedo.com', 'dan.com', 'afternic.com', 'godaddy.com', 'namecheap.com', 'domainmarket.com', 'buydomains.com', 'uniregistry.com', 'atom.com', 'squadhelp.com', 'brandbucket.com']);
/** Places where many companies have a page. Such an address is not the website of one of them. */
const SHARED = new Set(['facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'linkedin.com', 'tiktok.com', 'pinterest.com', 'google.com', 'apple.com', 'wikipedia.org', 'archive.org', 'yelp.com', 'linktr.ee', 'medium.com']);
/** Where a company is looked for when 'name.com' does not exist and the open list does not know it. */
const OTHER_ENDINGS = ['org', 'co', 'app', 'io'];

/** True for an answer that is a web page with something on it. */
export const isPage = ({ status, type, text }) => status >= 200 && status < 300 && (/html/.test(type) || (!type && /<html/i.test(text))) && text.length > 0;

/**
 * Opens a front page, after its rules were read.
 * @returns {Promise<{ home?: Home, refuses?: string }>}  Neither of them when nothing is there.
 */
async function open(url, asker) {
  const rules = await asker.rulesOf(url);
  if (!rules.isThere) return {};
  const site = companyOf(new URL(url).hostname);
  if (!rules.mayRead(url)) return { refuses: site };
  const page = await asker.ask(url);
  const end = new URL(page.url);
  if (SENT_AWAY.includes(page.status)) return { refuses: companyOf(end.hostname) };
  if (!isPage(page)) return {};
  const seen = readHtml(page.text);
  const at = companyOf(end.hostname);
  if (SELLERS.has(at) && at !== site) return {};
  if (IS_FOR_SALE.test(`${seen.title} ${seen.blocks.slice(0, 5).join(' ').slice(0, 400)}`)) return {};
  // It can send on to another host, and that one has rules of its own.
  if (IS_GUARD.test(seen.title) || !(await asker.rulesOf(page.url)).mayRead(page.url)) return { refuses: at };
  return { home: { asked: url, url: page.url, seen } };
}

const siteOf = (home) => companyOf(new URL(home.url).hostname);
const isOn = (url, home) => [home.url, home.asked].some((one) => companyOf(new URL(one).hostname) === companyOf(new URL(url).hostname));

const isShared = (url, slug) => SHARED.has(companyOf(new URL(url).hostname)) && !companyOf(new URL(url).hostname).startsWith(`${slug}.`);

/** The website from the open list. It must be in the page's own names as well, or in its address. */
async function fromList(name, companies, asker) {
  const slug = slugOf(name);
  const url = companies.flatMap(({ urls }) => urls.slice(0, 1)).find((one) => !isShared(one, slug));
  if (!url) return {};
  const found = await open(url, asker);
  if (!found.home) return found;
  const named = isNamed(found.home.seen, name);
  const isInAddress = slug.length >= 3 && siteOf(found.home).replace(/[^a-z0-9]/g, '').includes(slug);
  return isInAddress || named !== 'no' ? { ...found, named } : {};
}

/** Tries other endings. These are nobody's first choice, so only a name that is hard to have by chance is looked for. */
async function fromOtherEndings(name, asker) {
  const slug = slugOf(name);
  if (wordsOf(name).length < 2 && slug.length < 9) return {};
  // Two calls for the page and three to read on must be left.
  const urls = [`https://${slug}.com/`, ...OTHER_ENDINGS.map((ending) => `https://www.${slug}.${ending}/`)].slice(0, Math.max(0, asker.left() - 4));
  const rules = await Promise.all(urls.map((url) => asker.rulesOf(url)));
  const url = urls.find((_, at) => rules[at].isThere && rules[at].mayRead(urls[at]));
  const { home } = url ? await open(url, asker) : {};
  return home && isNamed(home.seen, name) === 'yes' ? { home } : {};
}

/** Who sells a 'plus' that has no website of its own: 'Walmart+' gives 'Walmart'. */
function sellerOf(name) {
  const seller = name.replace(/\s*(?:\+|\bplus)$/i, '');
  return seller !== name && slugOf(seller).length >= 4 ? seller : '';
}

async function fromSeller(name, asker) {
  const found = await open(`https://www.${slugOf(name)}.com/`, asker);
  return found.refuses || (found.home && isNamed(found.home.seen, name) === 'yes') ? found : {};
}

/** Whether one of a company's websites is the one that was guessed. */
function isTheGuess({ home, refuses, isStraight }, urls) {
  // Of a company with several websites, a guess that was sent on must have come to the first one.
  return (refuses || isStraight ? urls : urls.slice(0, 1))
    .some((url) => (home ? isOn(url, home) : refuses === companyOf(new URL(url).hostname)));
}

/** Asks 'name.com'. `named` tells how well the page says the name, and `isStraight` that it was not sent on to another company's address. */
async function guessAt(host, name, asker) {
  const found = host ? await open(`https://www.${host}/`, asker) : {};
  return {
    ...found,
    named: found.home ? isNamed(found.home.seen, name) : 'no',
    isStraight: Boolean(found.home) && siteOf(found.home) === companyOf(host)
  };
}

/**
 * Guesses 'name.com' first. Many companies are called by one common word, and then the page of another one says that
 * name just as well. So the open list is asked too: for a single word, for a guess that was sent on to another
 * company's address, and for a page that could not be read. It decides when it knows a company of this name elsewhere.
 */
async function byName(asked, asker) {
  const name = companyIn(asked);
  const host = hostIn(name);
  const slug = slugOf(name);
  const guess = await guessAt(host || (slug.length >= 2 ? `${slug}.com` : ''), name, asker);
  const isNamedWell = guess.named === 'yes';
  if (isNamedWell && guess.isStraight && (wordsOf(name).length > 1 || host)) return guess;

  const isGuess = (urls) => isTheGuess(guess, urls);
  // Without a guess to compare with, the first company of that name is taken.
  const companies = await lookUp(name, asker, (urls) => (guess.home || guess.refuses ? isGuess(urls) : urls.length > 0));
  if (companies.some(({ urls }) => isGuess(urls))) return guess;
  const listed = await fromList(name, companies, asker);
  // The list may know this name only as a second name. Then the page there must say it as plainly as the guess does.
  const isSure = companies.some(({ isLabel }) => isLabel) || !isNamedWell || listed.named === 'yes';
  if ((listed.home || listed.refuses) && isSure) return listed;
  if (guess.refuses || isNamedWell) return guess;
  const seller = sellerOf(name);
  if (seller) return fromSeller(seller, asker);
  return guess.home || companies.length ? {} : fromOtherEndings(name, asker);
}

async function byAddress(site, asker) {
  const bare = await open(`https://${site}/`, asker);
  return bare.home || bare.refuses ? bare : open(`https://www.${site}/`, asker);
}

/**
 * The website of what was asked: its front page, or that it `refuses` programs, or neither when there is none.
 * @param {{ name?: string, site?: string }} ask
 * @returns {Promise<{ home?: Home, refuses?: string }>}
 */
export const findSite = (ask, asker) => (ask.site === undefined ? byName(ask.name, asker) : byAddress(ask.site, asker));
