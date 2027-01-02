/**
 * What is asked about a company's own price pages, and what comes back. The server checks every answer before it leaves
 * (`local-notifier/prices/answer.mjs`), and the page checks it here again with the same rules before it shows a letter of
 * it. Both are tested with `local-notifier/prices/answers.examples.json`.
 */

/** The groups of people a lower price can be for. */
export const GROUPS = ['students', 'military', 'teachers', 'seniors', 'responders', 'medical', 'assistance'] as const;
export type Group = (typeof GROUPS)[number];

/** How large anything may be. */
const MOST = { offers: 6, groups: 4, said: 320, link: 300, pages: 8, name: 60, site: 80 };

/** The name of a company, or the address of its website, and nothing beside it. */
export type Ask = { name: string } | { site: string };

export interface Offer {
  groups: Group[];
  /** The site's own sentence, and its own sentence about who may have it. */
  said: string;
  terms?: string;
  /** The page on which the sentence stands. */
  link: string;
}

export type Answer =
  /** `read` is the moment at which the pages were read. */
  | { state: 'found'; site: string; pages: number; read: string; offers: Offer[] }
  | { state: 'nothing'; site: string; pages: number; read: string }
  | { state: 'refuses'; site: string }
  /** The site answers, but its pages hold no words for a program: scripts draw them in a browser. */
  | { state: 'unreadable'; site: string }
  | { state: 'no-site' }
  | { state: 'later' };

type Unknown = Record<string, unknown>;

const isObject = (one: unknown): one is Unknown => typeof one === 'object' && one !== null && !Array.isArray(one);
/** Has exactly these parts. One more, and it is something that nobody agreed on. */
const hasOnly = (one: Unknown, ...parts: string[]) =>
  parts.every((part) => one[part] !== undefined) && Object.keys(one).every((part) => parts.includes(part));

/** A host name in small letters, with no 'www.', no path and no port: 'spotify.com'. */
export const isSite = (site: unknown): site is string =>
  typeof site === 'string' && site.length <= MOST.site && !site.startsWith('www.') &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(site);

/** A company's name as it may leave. Five digits in a row are the number of an account or a phone, and never a company. */
export const isName = (name: unknown): name is string =>
  typeof name === 'string' && name === name.trim() && name.length >= 2 && name.length <= MOST.name &&
  /^[\p{L}\p{N} .,&'’+!-]+$/u.test(name) && /\p{L}.*\p{L}/u.test(name) && !/\p{N}{5}/u.test(name);

export function isAsk(ask: unknown): ask is Ask {
  if (!isObject(ask)) return false;
  return hasOnly(ask, 'name') ? isName(ask.name) : hasOnly(ask, 'site') && isSite(ask.site);
}

const isWords = (text: unknown) => typeof text === 'string' && text.trim().length > 0 && text.length <= MOST.said;
const isCount = (pages: unknown) => Number.isInteger(pages) && Number(pages) >= 1 && Number(pages) <= MOST.pages;
/** A moment as the server writes it: '2027-01-01T22:19:30.000Z'. */
const isMoment = (read: unknown) =>
  typeof read === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(read) && !Number.isNaN(Date.parse(read));

/** The address in its parts, or nothing when it is none. */
export function partsOf(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** An https address on the site itself or on a part of it: 'www.spotify.com' belongs to 'spotify.com'. */
function isOwnLink(link: unknown, site: string): boolean {
  const parts = typeof link === 'string' && link.length <= MOST.link ? partsOf(link) : null;
  if (!parts) return false;
  const { protocol, username, password, port, hostname } = parts;
  return protocol === 'https:' && !username && !password && !port && (hostname === site || hostname.endsWith(`.${site}`));
}

function isOffer(offer: unknown, site: string): boolean {
  if (!isObject(offer) || !hasOnly({ terms: '', ...offer }, 'groups', 'said', 'terms', 'link')) return false;
  const { groups, said, terms, link } = offer;
  return Array.isArray(groups) && groups.length >= 1 && groups.length <= MOST.groups && new Set(groups).size === groups.length &&
    groups.every((group) => GROUPS.includes(group)) &&
    isWords(said) && (terms === undefined || isWords(terms)) && isOwnLink(link, site);
}

/** True when this is one of the five answers that exist, with nothing added. */
export function isAnswer(answer: unknown): answer is Answer {
  if (!isObject(answer)) return false;
  const { state, site, pages, read, offers } = answer;
  const isRead = () => isSite(site) && isCount(pages) && isMoment(read);
  switch (state) {
    case 'found':
      return hasOnly(answer, 'state', 'site', 'pages', 'read', 'offers') && isRead() &&
        Array.isArray(offers) && offers.length >= 1 && offers.length <= MOST.offers && offers.every((offer) => isOffer(offer, String(site)));
    case 'nothing': return hasOnly(answer, 'state', 'site', 'pages', 'read') && isRead();
    case 'refuses':
    case 'unreadable': return hasOnly(answer, 'state', 'site') && isSite(site);
    case 'no-site':
    case 'later': return hasOnly(answer, 'state');
    default: return false;
  }
}
