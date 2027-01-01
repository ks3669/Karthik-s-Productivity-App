/** Names of companies and of their websites: which letters count, and which hosts belong together. */

/**
 * Endings of addresses that have two parts, and hosts where everybody can have a site of their own. Before them stands
 * the name of one company. A short list on purpose: for an ending that is missing here, like '.co.ke', the reader
 * takes the ending itself for the company, and two companies under it look like one.
 */
const TWO_PARTS = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'com.au', 'net.au', 'org.au', 'edu.au', 'co.nz', 'org.nz', 'co.jp', 'or.jp', 'ne.jp', 'co.kr', 'co.in', 'net.in', 'org.in',
  'co.za', 'co.il', 'co.id', 'co.th', 'com.br', 'com.mx', 'com.ar', 'com.co', 'com.pe', 'com.tr', 'com.cn', 'com.hk', 'com.sg', 'com.my', 'com.ph', 'com.tw', 'com.vn', 'com.ua', 'com.pl',
  'myshopify.com', 'wixsite.com', 'squarespace.com', 'weebly.com', 'wordpress.com', 'blogspot.com', 'webflow.io', 'github.io', 'netlify.app', 'vercel.app', 'pages.dev', 'web.app', 'business.site', 'square.site'
]);

/** The part of a host that belongs to one company: 'open.spotify.com' gives 'spotify.com'. */
export function companyOf(host) {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.');
  return parts.slice(TWO_PARTS.has(parts.slice(-2).join('.')) ? -3 : -2).join('.');
}

const ENDING = /\.(?:com|org|net|io|co|tv|fm|app|ai|us|edu|gov|gg|me|so|store|shop|fitness|co\.uk|com\.au)$/i;
/** What stands behind a name without being a part of it. */
const LEGAL = new Set(['inc', 'incorporated', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'co', 'plc', 'gmbh', 'lp', 'llp', 'usa', 'us']);
/** What a bank statement adds for what was bought. 'Spotify Premium' is sold by Spotify. */
const BOUGHT = new Set(['premium', 'subscription', 'subscriptions', 'membership', 'app']);

/** The words of a name in plain small letters: "Trader Joe's" gives 'trader' and 'joes', 'Disney+' gives 'disney' and 'plus'. */
function allWordsOf(name) {
  const words = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(ENDING, '').replace(/['’‘`.®™]/g, '').replace(/\+/g, ' plus ')
    .split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.length > 1 && words[0] === 'the') words.shift();
  while (words.length > 1 && LEGAL.has(words.at(-1))) words.pop();
  return words;
}

/** The words that count when two names are compared. 'And' does not: some write it, some write '&'. */
export const wordsOf = (name) => allWordsOf(name).filter((word) => word !== 'and');

/** A name as one row of letters, to compare it: 'AT&T' and 'at & t' are both 'att'. */
export const lettersOf = (name) => wordsOf(name).join('');

/** The company behind what a statement says: 'Headspace Premium' gives 'Headspace'. */
export function companyIn(name) {
  const words = name.trim().split(/\s+/);
  while (words.length > 1 && BOUGHT.has(words.at(-1).toLowerCase()) && lettersOf(words.slice(0, -1).join(' ')).length >= 4) words.pop();
  return words.join(' ');
}

/** The host a name is itself, like 'Booking.com', or else ''. */
export function hostIn(name) {
  const host = name.toLowerCase().replace(/^www\./, '');
  return ENDING.test(host) && /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) ? host : '';
}

/** The name as it would stand in an address: 'Barnes & Noble' gives 'barnesandnoble', and 'AT&T' gives 'att'. */
export const slugOf = (name) => allWordsOf(name.replace(/\s&\s/g, ' and ')).join('').replace(/[^a-z0-9]/g, '');

const AROUND = /^(?:(?:welcome to|(?:the )?official (?:site|website|home) of|home of|the official|official|home|shop) )|(?: (?:(?:the )?official (?:site|website|store|online store)|official|website|site|home ?page|home|online|inc|llc))$/i;
/** Behind one of these, a title tells something about the company, and its name is over. */
const TELLS = /\s(?:in|near|at|for|with|is|by|from|offers|makes)\s.*$/i;

/** The parts of a title that may be a name: 'Headspace: Meditation Made Simple | Official Site' has three. */
export function partsOf(title) {
  const parts = title.split(/\s*[|–—·•:»~]\s*|\s+-\s+|[.!?]\s+|,\s+/).map((part) => part.trim()).filter(Boolean);
  return [...new Set(parts.flatMap((part) => {
    const bare = part.replace(AROUND, '').replace(AROUND, '');
    return [part, bare, bare.replace(TELLS, ''), part.replace(TELLS, '')];
  }))].filter(Boolean);
}

/** Words that say what kind of place it is, and that a name may or may not carry: 'Orangetheory Fitness' is Orangetheory. */
const KIND = /^(?:gyms?|clubs?|fitness|stores?|company|wholesale|restaurants?|airlines?|hotels?|insurance|bank|streaming|services?)$/;

/**
 * Whether a page says that it belongs to the company of that name.
 * 'yes' only when one of its names is exactly this one. 'loosely' when the name is a part of a longer one, which can
 * be somebody else: 'Mint' is not 'Mint Mobile'.
 * @param {import('./html.mjs').Seen} seen
 * @returns {'yes' | 'loosely' | 'no'}
 */
export function isNamed(seen, name) {
  const wanted = lettersOf(name);
  const words = wordsOf(name);
  const said = [...seen.names, ...partsOf(seen.title)];
  if (!wanted) return 'no';
  if (said.some((one) => lettersOf(one) === wanted)) return 'yes';
  const starts = said.map(wordsOf).filter((one) => words.every((word, at) => one[at] === word));
  // A name of two words or more with only the kind of place behind it is still that name.
  if (words.length > 1 && starts.some((one) => one.slice(words.length).every((word) => KIND.test(word)))) return 'yes';
  // Inside of a longer name, or written as one word with what follows: 'orangetheoryfitness'.
  const isPart = (one) => ` ${wordsOf(one).join(' ')} `.includes(` ${words.join(' ')} `) || (wanted.length >= 6 && lettersOf(one).startsWith(wanted));
  return said.some(isPart) ? 'loosely' : 'no';
}
