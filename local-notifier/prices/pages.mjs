import { MOST } from './answer.mjs';
import { companyOf } from './names.mjs';

/**
 * Picks the pages of a site that may name a lower price for a group of people, the most telling ones first.
 *
 * @typedef {{ url: string, rank: number, isGuess?: boolean }} Pick  A small rank is a good one.
 */

const GROUP = /student|\b(?:college|university|military|veterans?|teachers?|educators?|seniors?|first[- ]responders?|nurses?|medical[- ](?:professionals?|workers?|staff|personnel)|healthcare[- ](?:professionals?|workers?)|ebt|snap|medicaid|government[- ]assistance)\b/i;
/** How sites call a page for people with little money, for older people, and for those who care for others, without the word for the group itself. */
const MEANS_GROUP = /\b(?:(?:reduced|lower|sliding) (?:fees?|costs?)|sliding[- ]scale|(?<!\b(?:roadside|emergency|technical|travel|accessibility|wheelchair|shopping|home ?buyers?) )assistance|lifeline|affordab(?:le|ility)|(?:low|limited|fixed)[- ]income|income[- ](?:qualified|eligible|based)|reduced[- ]fares?|(?:financial|bill|payment|energy|rent) (?:help|relief)|help (?:with|paying) (?:your |my )?bills?|[a-z]+ for (?:all|every(?:one|body))|older adults?|academic (?:subscriptions?|pricing|prices?|rates?|plans?|discounts?|licen[sc]es?|memberships?)|golden (?:agers?|years|pass)|heroes)\b|(?<![\d$])(?:5[05]|6[025]) ?(?:\+|plus\b|and (?:over|older|up|better)\b)/i;
/** The same for words that can also lead to a page for doctors' offices, or to one for blind people. */
const MAY_MEAN_GROUP = /\b(?:health ?care|frontline|medical|responders?|perks|salutes?|appreciation|(?:those|people) who (?:serve|served|care)|fair share|(?!(?:let|s|stay|get|quick|we|to|and|please|us|can)\b)[a-z]+ connect$|access (?:program|pass|card|plan|membership))\b|(?<!\b(?:all|early|request|get|digital|full|vip|online|remote|unlimited) )\b(?:access|assist)$/i;
const LOWER = /\b(?:discounts?|offers?|deals?|promo(?:tion)?s?|savings?|ways to save|specials?|coupons?|rebates?|for less)\b/i;
/** 'Save' alone, and not 'Save your work'. */
const IS_SAVE = /^save(?: (?:money|more|big|now|with us|here))?$/i;
const PRICE = /\b(?:pricing|prices?|plans?|rates?|subscri(?:be|ptions?)|memberships?|tickets?|admission|fares?|tuition|fees?|dues|passes|paying|costs?)\b/i;
const MORE = /\b(?:premium|join|plus|pro|upgrade|join-now|sign-?up)\b/i;
/** Where sites answer what they are often asked, and 'Do you have a student discount?' is asked everywhere. */
const ANSWERS = /\b(?:faqs?|(?:frequently )?asked questions|good to know|(?:know )?before you (?:go|visit|come))\b|^questions$/i;
const HELPS = /^(?:(?:get )?help|support|(?:customer|member|guest|visitor|client) (?:care|service|services|help|support)|help (?:center|desk|and support|& support))$/i;
/** Pages on which sites speak of their prices beside other things. Only the front page is asked for links to them. */
const MAY_HOLD_ONE = /\b(?:education|programs?|admissions|apply|events?|schools?|scholarships?|financial aid|visit|families|riders?|benefits|rewards|eligibility|billing|residential|checking|baggage|bags|box office|customers?|neighbou?rs?|visiting|visitors|campus|happenings?|what['’]?s (?:on|happening))\b/i;

/**
 * The pages of a trade on which a group price stands beside what the thing costs: 'Personal loans', 'Auto', 'Classes',
 * 'Graduate school'. There are many of them, and few have one.
 */
const TRADE = /\b(?:loans?|lending|mortgages?|auto|car insurance|classes|lessons|courses|workshops?|camps?|open (?:studio|gym|swim|skate|play|climb)|internet|broadband|fiber|wireless|graduate|undergraduate|lodging|rooms|exams|vaccin\w+|moving|storage|routes?)\b/i;

/** Pages that never name an offer, or name somebody else's: news, work, the small print, and what needs a sign-in. */
const NEVER = /\b(?:log-?in|sign-?in|account|cart|checkout|careers?|jobs?|hiring|press|news(?:room)?|blogs?|articles?|stories|story|privacy|cookies?|legal|investors?|gifts?|gift-?cards?|refer(?:ral)?s?|affiliates?|forums?|podcasts?|wp-content|cdn-cgi|store-locator|locations?|verif(?:y|ication)|auth|status|developers?|fragments)\b|career/i;
/** What a school or a course site has for its students, and no price. Nor is college football a page for students. */
const SCHOOL = /\b(?:student|teacher)s?[- ](?:success|stories|life|resources?|portal|services|loans?|housing|work|projects?|reviews?|support|training|directory|login)\b|\bcollege[- ](?:football|basketball|baseball|hockey|sports?|rankings?|admissions?)\b/i;
const FILE = /\.(?:pdf|jpe?g|png|gif|svg|webp|zip|xml|json|mp[34]|docx?|xlsx?|ics|css|js)$/i;
/** Countries and languages as they stand at the front of an address. Their prices are not the ones of the page we began at. */
const ELSEWHERE = /^(?:[a-z]{2}[-_][a-z]{2}|de|fr|es|it|pt|nl|sv|da|no|fi|pl|ru|ja|ko|zh|tr|ar|he|cs|hu|ro|el|uk|gb|ca|au|nz|ie|br|mx|jp|kr|cn|tw|hk|sg|be|ch|at|dk|se)$/i;
const HERE = /^(?:en|us|en[-_]us|us[-_]en)$/i;

/**
 * Pages that many sites have without a link to them on the front page. On real sites one in fifteen of these addresses
 * led to an offer, and mostly the first one, so the others come after what the front page leads to.
 */
const GUESSES = [
  ['/student', 3.5], ['/military', 3.51], ['/students', 3.52], ['/discounts', 3.53],
  ['/pricing', 3.54], ['/plans', 3.6], ['/education', 3.7], ['/student-discount', 3.8]
];
/** Those that led nowhere on any real site, the worst first. */
const LEAST = ['/student-discount', '/plans', '/pricing'];
/** From here on, a page is only worth a look when nothing better is left. */
export const TELLING = 3;
/** What the front page leads to beside that. */
const OWN = { answers: 3.1, helps: 3.15, said: 3.2, any: 3.45, price: 3.47, more: 3.515, trade: 3.525 };
/** A front page with so few links shows all that the site has, and then any of them is worth more than a guess. */
const FEW_LINKS = 12;

const LATE = 4;
/**
 * A full front page leads to so many pages that no kind of them may use up all calls. So many of each go in their turn,
 * and the rest waits until the other kinds had theirs.
 */
const MOST_OF = new Map([[TELLING, [3, OWN.price]], [OWN.answers, [1, OWN.more]], [OWN.said, [3, OWN.more]], [OWN.trade, [3, LATE]]]);

const words = (text) => text.replace(/[-_/.]+/g, ' ');

function pathOf(url) {
  try {
    return decodeURI(url.pathname);
  } catch {
    return url.pathname;
  }
}

/** Most often a place where customers talk with each other, and for a museum or a school what it does for its town. */
const MAY_BE_TALK = /\bcommunity\b(?! (?:access|pass|plan|discount|rate|pricing|assistance))/i;

/** True for a page with a name of one or two words near the front of the site, like '/visit' or '/for/riders'. */
const isNearFront = (path) => path.split('/').filter(Boolean).length <= 2 && !/\d{3}/.test(path);

/** How much a link to a page for a group promises. '/teachers/anna' is a part of a page for teachers, or of one about them. */
function rankOfGroup(short, last, isPriced) {
  if (GROUP.test(short)) return isPriced ? 0 : GROUP.test(words(last)) ? 1 : LATE;
  if (MEANS_GROUP.test(short)) return isPriced || MEANS_GROUP.test(words(last)) ? 1.2 : 1.8;
  return Infinity;
}

/** The same for pages that only may speak of prices. `isOwn` is true for links of the front page to its own host, and `isSmall` when there are only a few of them. */
function rankOfOthers(short, path, text, { isOwn, isSmall }) {
  const last = words(path.split('/').at(-1) ?? '');
  const isCalled = (names) => names.test(last) || names.test(text);
  const isMore = MORE.test(short) || isCalled(ANSWERS);
  const isNear = isOwn && isNearFront(path);
  // Near the front page of a site with many links.
  const isBig = isNear && !isSmall;
  if (isBig && isCalled(ANSWERS)) return OWN.answers;
  if (isBig && isCalled(HELPS)) return OWN.helps;
  if (MAY_HOLD_ONE.test(short)) return isNear ? OWN.said : LATE;
  if (isSmall && isNear && path !== '/') return isMore ? OWN.said : OWN.any;
  if (isMore) return LATE;
  return isBig && isCalled(TRADE) ? OWN.trade : Infinity;
}

/** How much a link promises by its address and its words. */
function rankOf(url, text, place) {
  const path = pathOf(url);
  const all = `${words(path)} ${text}`;
  if (FILE.test(path) || NEVER.test(path) || NEVER.test(url.hostname.replaceAll('.', ' ')) || NEVER.test(words(path)) || SCHOOL.test(all)) return Infinity;
  if (MAY_BE_TALK.test(words(path)) && !LOWER.test(text)) return place.isSmall && place.isOwn && isNearFront(path) ? OWN.any : Infinity;
  // A long text is a whole card of the page, and a word in it says little about where the link goes.
  const short = text.split(' ').length <= 7 ? all : words(path);
  const last = path.split('/').filter(Boolean).at(-1) ?? '';
  // Six words and more in an address are the headline of an article.
  if (last.split('-').length > 6) return LATE;
  const isLower = [LOWER.test(short), ...[text, words(last)].map((one) => IS_SAVE.test(one))].includes(true);
  const ofGroup = rankOfGroup(short, last, isLower || PRICE.test(short));
  if (ofGroup < Infinity) return ofGroup;
  if (isLower) return 2;
  if (MAY_MEAN_GROUP.test(words(last)) || MAY_MEAN_GROUP.test(text)) return 2.7;
  return PRICE.test(short) ? 3 : rankOfOthers(short, path, text, place);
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

/** The same picks, where of each kind only the first few keep their place. */
function inTurns(picks) {
  const ofKind = new Map();
  return picks.toSorted((one, other) => one.rank - other.rank).map(({ url, kind, rank }) => {
    const [most, later] = MOST_OF.get(kind) ?? [Infinity, rank];
    const keys = ofKind.get(kind) ?? ofKind.set(kind, new Set()).get(kind);
    keys.add(keyOf(url));
    return { url, kind, rank: [...keys].indexOf(keyOf(url)) < most ? rank : later };
  });
}

/**
 * The links of a page that are worth a look, on any host of the same company.
 * @param {import('./html.mjs').Seen} seen
 * @param {string} from  The address the page was read at.
 * @param {boolean} [isFront]  True for the front page. There more kinds of links are worth a look.
 * @returns {Pick[]}
 */
export function linksIn(seen, from, isFront = false) {
  const base = new URL(from);
  const company = companyOf(base.hostname);
  const picks = [];
  const isSmall = isFront && new Set(seen.links.map(({ href }) => href)).size <= FEW_LINKS;
  for (const { href, words: text } of seen.links) {
    // Nothing that is found at a longer address could be shown with a link to it.
    if (href.length > MOST.link || !URL.canParse(href, from)) continue;
    const url = new URL(href, from);
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || companyOf(url.hostname) !== company) continue;
    clean(url);
    const country = countryIn(url);
    if (country && country !== countryIn(base)) continue;
    // The rules of another host cost a call of their own, which such a page is not worth.
    const rank = rankOf(url, text, { isOwn: isFront && url.host.replace(/^www\./, '') === base.host.replace(/^www\./, ''), isSmall });
    const isFar = url.pathname.split('/').filter(Boolean).length / 20 + (url.search ? 0.2 : 0);
    if (rank < Infinity) picks.push({ url: url.href, kind: rank === OWN.helps ? OWN.answers : rank, rank: rank + Math.min(isFar, rank < TELLING ? 0.4 : 0.04) });
  }
  return isFront && !isSmall ? inTurns(picks) : picks.map(({ url, rank }) => ({ url, rank }));
}

/**
 * Pages that may be there though nothing links to them. They are looked for on the host that was asked first as well:
 * a front page can send a program on to a player or an app on another host, and the prices stay where they were.
 * @param {string[]} fronts
 * @param {Pick[]} links  What is known already: whoever links to a page for students has it there and not at '/student'.
 * @returns {Pick[]}
 */
export function guessesFor(fronts, links) {
  // Each page of a trade takes the place of a guess, so that no look asks for more than before.
  const inPlace = new Set(links.filter(({ kind, rank }) => kind === OWN.trade && rank < LATE).map(({ url }) => keyOf(url))).size;
  const origins = [...new Set(fronts.map((url) => new URL(url).origin))];
  const has = (test) => links.some(({ url, rank }) => rank < 4 && test.test(new URL(url).pathname));
  const isKnown = { student: has(/student|college/i), price: has(/pric|plans?\b|subscri|membership/i) };
  return origins.flatMap((origin, at) => GUESSES.filter(([path]) => !LEAST.slice(0, inPlace).includes(path))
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
