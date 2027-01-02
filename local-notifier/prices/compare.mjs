/**
 * Whether the prices of a sentence are lower for the group at all. 'Students pay $25, everyone else pays $15.' names a
 * group and a price, and it is no offer.
 *
 * @typedef {{ from: number, to: number, letter: string, words: string, group?: string }} Mark  A place in a shape, as `shapeOf` gives it.
 */

const moneyIn = (words) => Number(/[$€£]\s?([\d,]+(?:\.\d{1,2})?)/.exec(words)?.[1].replaceAll(',', ''));

/** Each of the people in a sentence with the price that stands beside them. */
function pairsIn(marks) {
  const pairs = [];
  let who = [];
  let isPriced = false;
  for (const mark of marks) {
    if ('GOX'.includes(mark.letter)) {
      if (isPriced) who = [];
      isPriced = false;
      who.push(mark);
    } else if (mark.letter === 'P' && !isPriced) {
      pairs.push(...who.map((one) => ({ ...one, money: moneyIn(mark.words), at: mark.from })));
      isPriced = true;
    }
  }
  return pairs;
}

/**
 * The groups of a sentence that pay as much as everybody else, or more.
 * @param {Mark[]} marks
 * @returns {Set<string>}
 */
export function payNoLess(marks) {
  const pairs = pairsIn(marks);
  // 'Families with a SNAP card pay $2' has one price for both, and compares nothing.
  const others = pairs.filter(({ letter }) => letter === 'O');
  return new Set(pairs.filter((one) => one.letter === 'G' && others.some((other) => other.at !== one.at && one.money >= other.money)).map(({ group }) => group));
}

/** Numbers that are no lower price: nothing off, more than all of it, or a number that the page does not show clearly. */
const NONSENSE = /\bsav(?:e|es|ing) (?:up to )?\d+(?:%| percent) of (?!(?:the|their|your|our|all|an?|full|regular|list|retail|every)\b)|(?<![\d.,])0+(?:\.0+)? ?(?:%|percent\b)|(?<![\d.,])(?:[2-9]\d\d|1[1-9]\d|10[1-9]|\d{4,})(?:\.\d+)? ?%|\d%\d|\ufffc|[$€£]\s?0(?:\.00?)?(?![\d.]*\d)/;
/** 'Students pay $5 more.' */
const MORE = /\bP more\b|\b(?:extra|additional|another) P\b|\bP (?:extra|surcharge|on top)\b|\bpays? (?:full|the (?:same|full|regular|usual|normal))\b(?! price[^.]*\bbut\b)|\bthe same (?:price |rate )?as\b/;

/** What is compared with: 'than adults' and 'compared to the regular price' say that others pay more. */
const WITH_A_PRICE = "(?:(?:the|our|an?|what|your) )*(?:[OTPGCFN]\\b|\\d|adults?|regular|standard|full|normal|usual|general|individual|list|retail|original|non-|monthly|everyone|everybody|other (?:customers|people|guests|members))";
/** 'Students save 30% compared to campus bookstores' is the saving of everybody who buys here and not there. */
const THAN_ELSEWHERE = new RegExp(`\\bcompared (?:to|with) (?!${WITH_A_PRICE})|\\bC (?:more |less )?than (?!${WITH_A_PRICE})`);

export const isNoLess = (said, shape) => NONSENSE.test(said) || MORE.test(shape) || THAN_ELSEWHERE.test(shape);

/**
 * What others pay, read from a piece of text that stands beside an offer: 'Adults pay $12.', 'Regular price: $12',
 * 'instead of $12', 'Everyone else gets 10% off.'
 *
 * @typedef {{ money?: number, per?: string, percent?: number }} Price  `per` is 'month', 'year' and the like, or ''.
 */
const PER = { mo: 'month', month: 'month', monthly: 'month', yr: 'year', year: 'year', annual: 'year', annually: 'year', yearly: 'year', wk: 'week', week: 'week', weekly: 'week', day: 'day', daily: 'day', hour: 'hour', hr: 'hour' };
const A_PRICE = /[$€£]\s?(\d[\d,]*(?:\.\d{1,2})?)(?:\s?usd)?(?:\s?\/\s?|\s(?:(?:per|an?|each|every|billed|paid)\s)?)?([a-z]+)?|(\d{1,3}(?:\.\d+)?)\s?%/gi;
const priceOf = ([, money, per = '', percent]) => (money === undefined ? { percent: Number(percent) } : { money: Number(money.replaceAll(',', '')), per: Object.hasOwn(PER, per.toLowerCase()) ? PER[per.toLowerCase()] : '' });
/** The prices and percentages in some words, in their order. @returns {Price[]} */
export const pricesIn = (words) => [...words.matchAll(A_PRICE)].map(priceOf);

const WHAT = '(?:price|pricing|rate|admission|entry|fare|ticket|plan|membership|subscription|pass|cost|fee|tier|access)s?';
/** Other people, and the price for everybody. Families and teams are more than one person, so what they pay says nothing. */
const OTHERS = [
  '(?<!\\b(?:older|young|senior) )adults?(?! ?\\(?(?:age[sd]? )?(?:5[05]|6\\d) ?(?:\\+|and|or|&))(?= ?(?:$|[.,;!):(|/$€£]| [–—-] | (?:18|21|1[2-9]|[2-5]\\d)\\b| (?:is|are|pays?|gets?|saves?|and|or|from|cost)\\b| WHAT\\b))',
  '(?:everyone|everybody)(?: else)?', 'anyone else', 'non-?(?:members?|students?|seniors?|military|residents?)', 'individuals', 'others', '(?:the|general) public', 'other (?:customers|guests|visitors|people|members|riders|adults|shoppers)',
  '(?:general|regular|standard|full|normal|usual|original|individual|retail|list)(?= ?(?:$|[.,;!):(|$€£]| [–—-] | (?:is|are)\\b| (?:adult |monthly |annual |yearly )?WHAT\\b))'
].join('|').replaceAll('WHAT', WHAT);
const OTHER = new RegExp(`\\b(?:${OTHERS})`);
/** Directly behind its price: '$12 for adults', '$12 adult tickets'. */
const IS_THEIRS = new RegExp(`^ ?\\(?(?:(?:for|per) )?(?:an? |the |all )?(?:${OTHERS})`);
/** Directly before the price that it was: 'instead of $12', '(regularly $12)'. */
const INSTEAD = /\b(?:instead of|compared (?:to|with)|rather than|normally|regularly|usually|originally|reg\.?|was|were|down from|reduced from|vs\.?|versus)(?: (?:the|an?|our))?(?: (?:price|rate|cost))?(?: of)?:? ?$/;

/** @returns {Price[]} */
export function othersIn(text) {
  const low = text.toLowerCase().replace(/[’‘]/g, "'");
  const all = [...low.matchAll(A_PRICE)];
  const found = [];
  let from = 0;
  for (const [at, price] of all.entries()) {
    const start = price.index;
    const end = start + /^[$€£]?\s?\S+/.exec(price[0])[0].length;
    // What stands in the sentence before does not belong to this price.
    const lead = low.slice(from, start).split(/[.!?]\s|\n/).at(-1);
    const next = all[at + 1]?.index ?? low.length;
    const behind = low.slice(end, next);
    const [theirs] = IS_THEIRS.exec(behind) ?? [];
    // 'Student price: $5 Regular price: $9': the words between two prices belong to the second one, unless a comma ends them.
    const isBehind = theirs !== undefined && (next === low.length || /[,;.)\n]/.test(behind.slice(theirs.length)));
    if (OTHER.test(lead) || INSTEAD.test(lead) || isBehind) found.push(priceOf(price));
    from = isBehind ? end + theirs.length : end;
  }
  return found;
}

/** A row of a list of prices is short, and begins with who it is for. */
const IS_ROW = new RegExp(`^(?:[a-z'-]+ ){0,2}?(?:${OTHERS})`, 'i');
const IS_PRICE_ALONE = /^(?:(?:from |only |just )?[$€£]\s?\d[^$€£]{0,30}|free)$/i;
/**
 * The rows for other people in a list or a table. The price can stand in its own piece of text, behind that of its label.
 * @param {string[]} blocks
 */
export function rowsOfOthers(blocks) {
  return blocks.flatMap((block, at) => block.split('\n').map((line, index, lines) => {
    if (line.length > 80 || !IS_ROW.test(line)) return '';
    const next = lines[index + 1] ?? blocks[at + 1] ?? '';
    return /[$€£]|\bfree\b/i.test(line) || !IS_PRICE_ALONE.test(next) ? line : `${line} ${next}`;
  })).filter(Boolean);
}

/** Two prices can only be compared when both are for a month, or nobody says for how long. */
const isAlike = (one, other) => one.percent !== undefined ? other.percent !== undefined : other.money !== undefined && (!one.per || !other.per || one.per === other.per);

/**
 * How a price compares with what others pay: 'less', 'no less' as soon as one of them pays as little, or undefined when
 * there is nothing to compare it with.
 * @param {Price[]} own
 * @param {Price[]} others
 */
export function besideOthers(own, others) {
  const pairs = own.flatMap((one) => others.filter((other) => isAlike(one, other)).map((other) => (one.percent === undefined ? other.money - one.money : one.percent - other.percent)));
  if (!pairs.length) return undefined;
  return pairs.some((gain) => gain <= 0) ? 'no less' : 'less';
}
