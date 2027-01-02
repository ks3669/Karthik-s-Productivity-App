import { MOST } from './answer.mjs';
import { companyOf } from './names.mjs';

/**
 * Picks the pages of a site that may name a lower price for a group of people, the most telling ones first.
 *
 * @typedef {{ url: string, rank: number, isGuess?: boolean }} Pick  A small rank is a good one.
 */

const GROUP = /student|\b(?:college|university|military|veterans?|teachers?|educators?|seniors?|first[- ]responders?|nurses?|medical[- ](?:professionals?|workers?|staff|personnel)|healthcare[- ](?:professionals?|workers?)|ebt|snap|medicaid|government[- ]assistance)\b/i;
const LOWER = /\b(?:discounts?|offers?|deals?|promo(?:tion)?s?|savings?|ways to save|specials?)\b/i;
const PRICE = /\b(?:pricing|prices?|plans?|rates?|subscri(?:be|ptions?)|memberships?|tickets?|admission)\b/i;
const MORE = /\b(?:premium|join|plus|pro|education|upgrade|faqs?|join-now|sign-?up)\b/i;

/** Pages that never name an offer, or name somebody else's: news, work, the small print, and what needs a sign-in. */
const NEVER = /\b(?:log-?in|sign-?in|account|cart|checkout|careers?|jobs?|hiring|press|news(?:room)?|blogs?|articles?|stories|story|privacy|cookies?|legal|investors?|gifts?|gift-?cards?|refer(?:ral)?s?|affiliates?|community|forums?|podcasts?|wp-content|cdn-cgi|store-locator|locations?|verif(?:y|ication)|auth|status|developers?|fragments)\b|career/i;
/** What a school or a course site has for its students, and no price. Nor is college football a page for students. */
const SCHOOL = /\b(?:student|teacher)s?[- ](?:success|stories|life|resources?|portal|services|loans?|housing|work|projects?|reviews?|support|training|directory|login)\b|\bcollege[- ](?:football|basketball|baseball|hockey|sports?|rankings?|admissions?)\b/i;
const FILE = /\.(?:pdf|jpe?g|png|gif|svg|webp|zip|xml|json|mp[34]|docx?|xlsx?|ics|css|js)$/i;
/** Countries and languages as they stand at the front of an address. Their prices are not the ones of the page we began at. */
const ELSEWHERE = /^(?:[a-z]{2}[-_][a-z]{2}|de|fr|es|it|pt|nl|sv|da|no|fi|pl|ru|ja|ko|zh|tr|ar|he|cs|hu|ro|el|uk|gb|ca|au|nz|ie|br|mx|jp|kr|cn|tw|hk|sg|be|ch|at|dk|se)$/i;
const HERE = /^(?:en|us|en[-_]us|us[-_]en)$/i;

/** Pages that many sites have without a link to them on the front page. They come after the links of the same kind. */
const GUESSES = [
  ['/student', 1.5], ['/students', 2.4], ['/military', 2.5], ['/discounts', 2.6],
  ['/pricing', 3.5], ['/plans', 3.6], ['/education', 3.7], ['/student-discount', 3.8]
];
/** From here on, a page is only worth a look when nothing better is left. */
export const TELLING = 3;

const LATE = 4;

const words = (text) => text.replace(/[-_/.]+/g, ' ');

function pathOf(url) {
  try {
    return decodeURI(url.pathname);
  } catch {
    return url.pathname;
  }
}

/** How much a link promises by its address and its words. */
function rankOf(url, text) {
  const path = pathOf(url);
  const all = `${words(path)} ${text}`;
  if (FILE.test(path) || NEVER.test(path) || NEVER.test(url.hostname.replaceAll('.', ' ')) || NEVER.test(words(path)) || SCHOOL.test(all)) return Infinity;
  // A long text is a whole card of the page, and a word in it says little about where the link goes.
  const short = text.split(' ').length <= 7 ? all : words(path);
  const last = path.split('/').filter(Boolean).at(-1) ?? '';
  // Six words and more in an address are the headline of an article.
  if (last.split('-').length > 6) return LATE;
  const isLower = LOWER.test(short);
  if (GROUP.test(short)) {
    if (isLower || PRICE.test(short)) return 0;
    // '/teachers/anna' is a part of a page for teachers, or of one about them.
    return GROUP.test(words(last)) ? 1 : LATE;
  }
  if (isLower) return 2;
  if (PRICE.test(short)) return 3;
  return MORE.test(short) ? LATE : Infinity;
}

/** One way of writing for the same page, to see that two links are one. */
export function keyOf(url) {
  const { hostname, pathname } = new URL(url);
  return `${hostname.replace(/^www\./, '')}${pathname.replace(/\/(?:index\.html?)?$/, '').toLowerCase()}`;
}

/** An address without what only tells the site where a visitor came from. */
function clean(url) {
  url.hash = '';
  url.protocol = 'https:';
  for (const name of [...url.searchParams.keys()]) {
    if (/^(?:utm_|itm_|icid|icmp|intcmp|cid|ref|src|source|promo|tracking|gclid|fbclid|lid|cm_|intnav|origin$)/i.test(name)) url.searchParams.delete(name);
  }
  return url;
}

const countryIn = (url) => {
  const first = url.pathname.split('/')[1] ?? '';
  return ELSEWHERE.test(first) && !HERE.test(first) ? first.toLowerCase() : '';
};

/**
 * The links of a page that are worth a look, on any host of the same company.
 * @param {import('./html.mjs').Seen} seen
 * @param {string} from  The address the page was read at.
 * @returns {Pick[]}
 */
export function linksIn(seen, from) {
  const base = new URL(from);
  const company = companyOf(base.hostname);
  const picks = [];
  for (const { href, words: text } of seen.links) {
    // Nothing that is found at a longer address could be shown with a link to it.
    if (href.length > MOST.link || !URL.canParse(href, from)) continue;
    const url = new URL(href, from);
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || companyOf(url.hostname) !== company) continue;
    clean(url);
    const country = countryIn(url);
    if (country && country !== countryIn(base)) continue;
    const rank = rankOf(url, text);
    const isFar = url.pathname.split('/').filter(Boolean).length / 20 + (url.search ? 0.2 : 0);
    if (rank < Infinity) picks.push({ url: url.href, rank: rank + Math.min(isFar, 0.4) });
  }
  return picks;
}

/**
 * Pages that may be there though nothing links to them. They are looked for on the host that was asked first as well:
 * a front page can send a program on to a player or an app on another host, and the prices stay where they were.
 * @param {string[]} fronts
 * @param {Pick[]} links  What is known already: whoever links to a page for students has it there and not at '/student'.
 * @returns {Pick[]}
 */
export function guessesFor(fronts, links) {
  const origins = [...new Set(fronts.map((url) => new URL(url).origin))];
  const has = (test) => links.some(({ url, rank }) => rank < 4 && test.test(new URL(url).pathname));
  const isKnown = { student: has(/student|college/i), price: has(/pric|plans?\b|subscri|membership/i) };
  return origins.flatMap((origin, at) => GUESSES
    .filter(([path]) => !(isKnown.student && /student/.test(path)) && !(isKnown.price && /^\/(?:pricing|plans)$/.test(path)))
    .map(([path, rank]) => ({ url: `${origin}${path}`, rank: rank + at, isGuess: true })));
}

const ABOUT_STUDENTS = /\/students?\b/i;
/** A guessed address for students. One at a time is enough: the next is only worth a call when this one was wrong. */
export const isStudentGuess = ({ url, isGuess }) => Boolean(isGuess) && ABOUT_STUDENTS.test(url);

/**
 * The picks in order, each page once, and none of those in `known`. Once a page for students was read, no other
 * address is guessed for one.
 * @param {Pick[]} picks
 * @param {Set<string>} known  The keys of what was asked for already.
 * @param {string[]} read  The addresses of the pages that were read.
 */
export function inOrder(picks, known, read = []) {
  const seen = new Set(known);
  const hasStudents = read.some((url) => ABOUT_STUDENTS.test(new URL(url).pathname));
  return picks.toSorted((one, other) => one.rank - other.rank).filter((pick) => {
    const key = keyOf(pick.url);
    return !(hasStudents && isStudentGuess(pick)) && !seen.has(key) && seen.add(key);
  });
}
