/**
 * What a look at a company's own price pages may be asked, and what it may answer. The server checks every answer
 * with this before it leaves, and the page in the browser checks the same again before it shows anything.
 * `answers.examples.json` has one of each kind, and both sides are tested with it.
 */

/** The groups of people a lower price can be for. The page has the words for each of them. */
export const GROUPS = ['students', 'military', 'teachers', 'seniors', 'responders', 'medical', 'assistance'];

/** How large anything may be. A look reads few pages and hands back little. */
export const MOST = { offers: 6, groups: 4, said: 320, link: 300, pages: 8, name: 60, site: 80 };

/** A host name in small letters, with no 'www.', no path and no port: 'spotify.com'. */
export const isSite = (site) => typeof site === 'string' && site.length <= MOST.site && !site.startsWith('www.') &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(site);

/**
 * A company's name as the app may send it. Five digits in a row are the number of an account or a phone and never a
 * company, while '7-Eleven' and '24 Hour Fitness' are companies.
 */
export const isName = (name) => typeof name === 'string' && name === name.trim() && name.length >= 2 && name.length <= MOST.name &&
  /^[\p{L}\p{N} .,&'’+!-]+$/u.test(name) && /\p{L}.*\p{L}/u.test(name) && !/\p{N}{5}/u.test(name);

/** What may be asked: the name of a company, or the address of its website, and nothing beside it. */
export function isAsk(ask) {
  if (!ask || typeof ask !== 'object' || Array.isArray(ask)) return false;
  const { name, site, ...rest } = ask;
  if (Object.keys(rest).length) return false;
  return site === undefined ? isName(name) : name === undefined && isSite(site);
}

const isWords = (text) => typeof text === 'string' && text.trim().length > 0 && text.length <= MOST.said;
const isCount = (pages) => Number.isInteger(pages) && pages >= 1 && pages <= MOST.pages;

/** True for an https address on the site itself or on a part of it: 'www.spotify.com' belongs to 'spotify.com'. */
export function isOwnLink(link, site) {
  if (typeof link !== 'string' || link.length > MOST.link) return false;
  let url;
  try {
    url = new URL(link);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    (url.hostname === site || url.hostname.endsWith(`.${site}`));
}

function isOffer(offer, site) {
  if (!offer || typeof offer !== 'object') return false;
  const { groups, said, terms, link, ...rest } = offer;
  return Object.keys(rest).length === 0 &&
    Array.isArray(groups) && groups.length >= 1 && groups.length <= MOST.groups &&
    groups.every((group, at) => GROUPS.includes(group) && groups.indexOf(group) === at) &&
    isWords(said) && (terms === undefined || isWords(terms)) && isOwnLink(link, site);
}

const areOffers = (offers, site) => Array.isArray(offers) && offers.length >= 1 && offers.length <= MOST.offers &&
  offers.every((offer) => isOffer(offer, site));

/**
 * True when an answer is one of the five that exist, with nothing added:
 * 'found' (site, pages, offers), 'nothing' (site, pages), 'refuses' (site), 'no-site' and 'later'.
 */
export function isAnswer(answer) {
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return false;
  const { state, site, pages, offers, ...rest } = answer;
  if (Object.keys(rest).length) return false;
  const has = { site: site !== undefined, pages: pages !== undefined, offers: offers !== undefined };
  switch (state) {
    case 'found': return isSite(site) && isCount(pages) && areOffers(offers, site);
    case 'nothing': return isSite(site) && isCount(pages) && !has.offers;
    case 'refuses': return isSite(site) && !has.pages && !has.offers;
    case 'no-site':
    case 'later': return !has.site && !has.pages && !has.offers;
    default: return false;
  }
}
