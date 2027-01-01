import { companyOf, lettersOf, wordsOf } from './names.mjs';

/**
 * Wikidata, the open list behind Wikipedia. It knows the official website of well-known companies.
 * Only the name of the company is asked there.
 */
/**
 * Wikidata's own rules forbid '/w/' to every program, and that is where its door for programs is. Whether the reader
 * may ask there is not decided yet. Until this is true, it asks nothing there and goes by what the pages say.
 */
export const LIST_MAY_BE_ASKED = false;

const API = 'https://www.wikidata.org/w/api.php?format=json';
const searchFor = (name) => `${API}&action=wbsearchentities&language=en&uselang=en&type=item&limit=7&search=${encodeURIComponent(name)}`;
const websiteOf = (id) => `${API}&action=wbgetclaims&property=P856&entity=${id}`;

/** What the list must say about an entry. A fruit, a river, a song or a family name is no company. */
const IS_BUSINESS = /\b(?:compan(?:y|ies)|business|corporation|conglomerate|retailer|chain|stores?|shops?|supermarkets?|services?|provider|platform|website|app|application|software|brand|manufacturer|maker|airlines?|hotels?|bank|insurer|insurance|newspaper|magazine|publisher|gyms?|fitness|clubs?|restaurants?|subscription|streaming|network|carrier|operator|marketplace|studios?|museum|zoo|theat(?:er|re)|theme park|amusement park|utility|cinemas?|podcast|news)\b/i;
const IS_NO_BUSINESS = /\b(?:album|song|single|film|movie|episode|novel|book|painting|series) (?:by|from|of|directed|written|on)\b|\b(?:1[89]|20)\d\d\b.*\b(?:film|album|song|novel|book|series|video game)\b|\b(?:band|musician|singer|actor|actress|politician|village|city|town|river|genus|species|surname|family name|given name|disambiguation|television series|tv series)\b/i;

const ENGLISH = 'Q1860';
const SEVERAL_LANGUAGES = 'Q20923490';
const LANGUAGE = 'P407';
const ENDED = 'P582';

function readJson({ status, text }) {
  if (status !== 200) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The entries that carry exactly this name and are a company, those with it as their first name before the others. */
function entriesIn(answer, name) {
  const wanted = lettersOf(name);
  const isName = (one) => typeof one === 'string' && lettersOf(one) === wanted;
  return (Array.isArray(answer?.search) ? answer.search : [])
    .filter(({ id, description }) => /^Q\d+$/.test(id) && IS_BUSINESS.test(description) && !IS_NO_BUSINESS.test(description))
    .map(({ id, label, aliases, match }) => ({ id, isLabel: isName(label), isAlias: [match?.text, aliases].flat().some(isName) }))
    .filter(({ isLabel, isAlias }) => isLabel || isAlias)
    .sort((one, other) => Number(other.isLabel) - Number(one.isLabel));
}

/** True for a website called like the company, or like the first words of its name: 'microsoft.com' for Microsoft 365. */
function isCalledLike(url, name) {
  const [label] = companyOf(new URL(url).hostname).split('.');
  return wordsOf(name).some((_, at, words) => words.slice(0, at + 1).join('') === label.replaceAll('-', ''));
}

/**
 * The websites of one entry, the most fitting first: called like the company, marked as the right one, in English,
 * and '.com'. The one that is marked can be where people sign in, and the prices stand on the company's own.
 */
function websitesIn(answer, name) {
  const claims = answer?.claims?.P856;
  const score = ({ rank, qualifiers, url }) => {
    const languages = (qualifiers?.[LANGUAGE] ?? []).map((one) => one?.datavalue?.value?.id);
    const isForeign = languages.length > 0 && !languages.includes(ENGLISH) && !languages.includes(SEVERAL_LANGUAGES);
    return (isForeign ? -20 : 0) + (isCalledLike(url, name) ? 8 : 0) + (rank === 'preferred' ? 4 : 0) + (languages.includes(ENGLISH) ? 2 : 0) + (/\.com$/.test(new URL(url).hostname) ? 1 : 0);
  };
  return (Array.isArray(claims) ? claims : [])
    .map((claim) => ({ ...claim, url: claim?.mainsnak?.datavalue?.value }))
    .filter(({ rank, qualifiers, url }) => rank !== 'deprecated' && !qualifiers?.[ENDED] && URL.canParse(url) && /^https?:/.test(url))
    .map((claim) => ({ url: claim.url.replace(/^http:/, 'https:'), score: score(claim) }))
    .sort((one, other) => other.score - one.score)
    .map(({ url }) => url);
}

/**
 * The companies of exactly that name with their websites. Two calls, and a third only when the first entry does not
 * settle it.
 * @param {(urls: string[]) => boolean} isSettled  True when one of these websites is the one that was hoped for.
 * @returns {Promise<{ isLabel: boolean, urls: string[] }[]>}
 */
export async function lookUp(name, asker, isSettled) {
  if (!asker.mayAskList) return [];
  const entries = entriesIn(readJson(await asker.ask(searchFor(name))), name).slice(0, 2);
  const found = [];
  for (const { id, isLabel } of entries) {
    const urls = websitesIn(readJson(await asker.ask(websiteOf(id))), name);
    if (urls.length) found.push({ isLabel, urls });
    if (isSettled(urls)) break;
  }
  return found;
}
