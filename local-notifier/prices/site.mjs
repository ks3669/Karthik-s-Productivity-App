import { isOnlyForCompanies } from './audience.mjs';
import { readHtml } from './html.mjs';
import { companyIn, companyOf, hostIn, isNamed, isNamedLonger, lettersOf, shortNamesOf, slugOf, wordsOf } from './names.mjs';

/**
 * Finds the website of a company. A wrong one is worse than none: a sentence of somebody else's shop would stand
 * under the name of this company. Nobody else is asked where a company lives: the address is guessed from its name, and
 * then the page there must say that it is this company. Who is not found this way is looked for by the address itself.
 *
 * @typedef {{ asked: string, url: string, seen: import('./html.mjs').Seen }} Home
 *   A front page that was read. `asked` is the address it was asked at, `url` where it ended.
 */

/** These answers say that the site exists and does not want programs. */
export const SENT_AWAY = [401, 403, 429, 503];
/** The title of a page that stands in the way of programs, though it answers as if all were well. */
const GUARD_TITLE = /^(?:just a moment|attention required|access denied|access to this page|pardon our interruption|robot or human|are you (?:a )?(?:human|robot)|security check|verify(?:ing)? you are|human verification|bot verification|please wait|request (?:blocked|rejected)|403 forbidden|error 403)|\bcaptcha\b/i;
/** An address that nobody uses and somebody sells. */
const IS_FOR_SALE = /\b(?:domain|website|\.(?:com|org|net|co|io|app))\b.{0,40}\b(?:for sale|is parked|parked (?:free|domain)|is available for purchase)\b|\bbuy this domain\b|\bparked domain\b|\bdomain name for sale\b/i;
/** The same without the word 'domain'. On a page with many words it can be something else, like a shop where people bargain. */
const MAY_BE_FOR_SALE = /\b(?:this|premium|domain|your) (?:[a-z]+ )?(?:domain|name|address|website)\b.{0,60}\b(?:can be yours|is available|for sale|be yours|to buy|to purchase|make (?:us )?an offer)\b|\bmake (?:us )?an offer\b|\b(?:interested in|inquire about|enquire about|acquir\w+|purchas\w+|buy|buying|own) (?:[a-z]+ )?(?:this|the) (?:premium )?(?:domain|name|address)\b|\bdomain (?:broker|marketplace|owner)\b/i;
const LITTLE = { links: 12, letters: 1_500 };
const isForSale = ({ title, links, blocks }) => {
  const text = blocks.join(' ');
  return IS_FOR_SALE.test(`${title} ${blocks.slice(0, 5).join(' ').slice(0, 400)}`) || (links.length <= LITTLE.links && text.length <= LITTLE.letters && MAY_BE_FOR_SALE.test(`${title} ${text}`));
};
const SELLERS = new Set(['hugedomains.com', 'sedo.com', 'dan.com', 'afternic.com', 'godaddy.com', 'namecheap.com', 'domainmarket.com', 'buydomains.com', 'uniregistry.com', 'atom.com', 'squadhelp.com', 'brandbucket.com']);
/** Where a company is looked for when 'name.com' is not it. Zoos, museums and city buses often live at '.org'. */
const OTHER_ENDINGS = ['co', 'app', 'io'];

/** True for an answer that is a web page with something on it. */
export const isPage = ({ status, type, text }) => status >= 200 && status < 300 && (/html/.test(type) || (!type && /<html/i.test(text))) && text.length > 0;

/** A guard shows its test and hardly anything else. A page that tells people about such tests has a menu or a long text. */
const GUARD_HAS = { links: 5, letters: 2_000 };
/**
 * True for a page that only tests whether a person is there. It means the same as the answer 403, whoever sends it.
 * @param {import('./html.mjs').Seen} seen
 */
export const isGuard = ({ title, links, blocks }) => GUARD_TITLE.test(title) && links.length <= GUARD_HAS.links && blocks.join(' ').length <= GUARD_HAS.letters;

/**
 * Opens a front page, after its rules were read.
 * @returns {Promise<{ home?: Home, refuses?: string }>}  Neither of them when nothing is there.
 */
async function open(url, asker) {
  const rules = await asker.rulesOf(url);
  if (!rules.isThere) return {};
  if (!rules.mayRead(url)) return { refuses: siteAt(rules.end) };
  const page = await asker.ask(url);
  const at = siteAt(page.url);
  if (SELLERS.has(at) && at !== siteAt(url)) return {};
  // A place that nobody answers at does not refuse anything.
  if (page.forbidden && !(await asker.rulesOf(page.url)).isThere) return {};
  if (SENT_AWAY.includes(page.status) || page.forbidden) return { refuses: at };
  if (!isPage(page)) return {};
  const seen = readHtml(page.text, page.cut);
  if (isForSale(seen)) return {};
  // The guard can stand on the address of the firm that makes it. It is the site that was asked that does not want us.
  if (isGuard(seen)) return { refuses: siteAt(url) };
  // It can send on to another host, and that one has rules of its own.
  if (!(await asker.rulesOf(page.url)).mayRead(page.url)) return { refuses: at };
  return { home: { asked: url, url: page.url, seen } };
}

const siteAt = (url) => companyOf(new URL(url).hostname);
/** The name in an address, as a row of letters: 'https://www.t-mobile.com/' gives 'tmobile'. */
const labelAt = (site) => site.split('.')[0].replace(/[^a-z0-9]/g, '');

/** Whether an address can belong to that name. A guess is sometimes sent on to a company that is called otherwise. */
function isAlike(site, name) {
  const label = labelAt(site);
  const slug = slugOf(name);
  return label.length > 1 && (label.includes(slug) || (label.length > 2 && slug.includes(label)) || shortNamesOf(name).includes(label));
}

/** A page with nothing on it but its own address is one that nobody has made yet. */
const isUnmade = ({ title, names, blocks }, site) => !names.length && blocks.length < 5 && title.toLowerCase().replace(/^www\./, '') === site;

/** Whether the page that was found is the front page of the company of that name. */
function isIt({ url, seen }, name) {
  const site = siteAt(url);
  if (!isAlike(site, name) || isUnmade(seen, site) || isOnlyForCompanies(seen)) return false;
  return isNamed(seen, name) || (labelAt(site) === slugOf(name) && seen.blocks.length >= 5 && isNamedLonger(seen, name));
}

/** Asks one address, and keeps what it finds only when it is that company. */
async function tryAt(host, name, asker) {
  const found = await open(`https://${host}/`, asker);
  if (found.home) return isIt(found.home, name) ? found : {};
  return found.refuses && isAlike(found.refuses, name) ? found : {};
}

/** So many calls are kept for reading the site once it is found. */
const FOR_READING = 4;

/** Tries a few addresses at once for their rules, which shows which of them exist, and then reads the front pages in turn. */
async function tryAll(hosts, name, asker) {
  const some = hosts.slice(0, Math.max(0, asker.left() - FOR_READING - 1));
  const rules = await Promise.all(some.map((host) => asker.rulesOf(`https://${host}/`)));
  for (const host of some.filter((_, at) => rules[at].isThere)) {
    const { home } = asker.left() > FOR_READING ? await tryAt(host, name, asker) : {};
    if (home) return { home };
  }
  return {};
}

/** Other addresses a company of that name may have. A single word is used by many, so less is tried for it. */
function otherHosts(name, isFree) {
  const slug = slugOf(name);
  const isRare = wordsOf(name).length > 1 || slug.length >= 9;
  if (slug.length < 5 && !isRare) return [];
  const short = shortNamesOf(name).filter((one) => one.length > 2).map((one) => `www.${one}.com`);
  const org = isRare || isFree ? [`www.${slug}.org`] : [];
  return [
    [...(isFree ? [`${slug}.com`] : []), ...org, `${slug}app.com`, ...short],
    isRare ? OTHER_ENDINGS.map((ending) => `www.${slug}.${ending}`) : []
  ];
}

/** Who sells a 'plus' that has no website of its own: 'Walmart+' gives 'Walmart'. */
function sellerOf(name) {
  const seller = name.replace(/\s*(?:\+|\bplus)$/i, '');
  return seller !== name && slugOf(seller).length >= 4 ? seller : '';
}

/** The company behind a product, when its own front page leads to that product: 'Microsoft 365' gives Microsoft. */
async function fromMaker(name, asker) {
  const [maker, ...rest] = name.split(/\s+/);
  if (!rest.length || slugOf(maker).length < 4) return {};
  const found = await tryAt(`www.${slugOf(maker)}.com`, maker, asker);
  const wanted = lettersOf(name);
  return found.home?.seen.links.some(({ words }) => lettersOf(words).startsWith(wanted)) ? found : {};
}

/** Guesses 'name.com' first, then whoever sells it, then other addresses. */
async function byName(asked, asker) {
  const name = companyIn(asked);
  const host = hostIn(name);
  const slug = slugOf(name);
  if (!host && slug.length < 2) return {};
  const first = `www.${host || `${slug}.com`}`;
  const guess = await tryAt(first, name, asker);
  if (guess.home || guess.refuses || host) return guess;

  const seller = sellerOf(name);
  if (seller) return tryAt(`www.${slugOf(seller)}.com`, seller, asker);
  const isFree = !(await asker.rulesOf(`https://${first}/`)).isThere;
  // An address that exists and is not the company's own front page may lead to the maker of a product.
  const maker = isFree ? {} : await fromMaker(name, asker);
  if (maker.home) return maker;
  for (const hosts of otherHosts(name, isFree)) {
    const found = await tryAll(hosts, name, asker);
    if (found.home) return found;
  }
  return {};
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
