import { inDigits } from './digits.mjs';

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
const NONSENSE = /\bsav(?:e|es|ing) (?:up to )?\d+(?:%| percent) of (?!(?:the|their|your|our|all|an?|full|regular|list|retail|every)\b)|(?<![\d.,])0+(?:\.0+)? ?(?:%|percent\b)|(?<![\d.,])(?:[2-9]\d\d|1[1-9]\d|10[1-9]|\d{4,})(?:\.\d+)? ?%(?! of (?:the )?(?:federal |area |state )?(?:poverty|median))|\d%\d|\ufffc|[$€£]\s?0(?:\.00?)?(?![\d.]*\d)(?!,? (?:[a-z-]+ )?(?:enrol|regist|fees?\b|sign|join|activation|down\b|for (?:verified |eligible |all |every )?(?:students?|teachers?|military|veterans?|seniors?|nurses?|educators?|first responders?)|admission|deposit|delivery|shipping|initiation|application|tuition))/i;
/** 'Students pay $5 more.' */
const MORE = /\bP more\b|\b(?:extra|additional|another) P\b|\bP (?:extra|surcharge|on top)\b|\bpays? (?:full|the (?:same|full|regular|usual|normal))\b(?! price[^.]*\bbut\b)|\bthe same (?:price |rate )?as\b/;

/** What is compared with: 'than adults' and 'compared to the regular price' say that others pay more. */
const WITH_A_PRICE = "(?:(?:the|our|an?|what|your) )*(?:[OTPGCFN]\\b|\\d|adults?|regular|standard|full|normal|usual|general|individual|list|retail|original|non-|public|ordinary|walk-up|published|posted|sticker|single|dinner|four monthly|monthly|everyone|everybody|other (?:customers|people|guests|members))";
/** 'The nightly rate', 'our base fare'. 'The average price' can be that of others. */
const OUR_PRICE = '(?:the|our|your) (?!average|national|competit|market|typical)(?:[a-z-]+ ){0,2}(?:rates?|prices?|fares?|fees?|tickets?|admission)\\b';
/** 'Students save 30% compared to campus bookstores' is the saving of everybody who buys here and not there. */
const THAN_ELSEWHERE = new RegExp(`\\bcompared (?:to|with) (?!${WITH_A_PRICE}|${OUR_PRICE})|\\bC (?:more |less )?than (?!${WITH_A_PRICE}|${OUR_PRICE})`);

export const isNoLess = (said, shape) => NONSENSE.test(said) || MORE.test(shape) || THAN_ELSEWHERE.test(shape);

/**
 * What others pay, read from a piece of text that stands beside an offer: 'Adults pay $12.', 'Regular price: $12',
 * 'instead of $12', 'Everyone else gets 10% off.'
 *
 * @typedef {{ money?: number, per?: string, percent?: number }} Price  `per` is 'month', 'year' and the like, 'once' for a fee like '$0 enrollment', or ''.
 */
const PER = { mo: 'month', month: 'month', monthly: 'month', yr: 'year', year: 'year', annual: 'year', annually: 'year', yearly: 'year', wk: 'week', week: 'week', weekly: 'week', day: 'day', daily: 'day', hour: 'hour', hr: 'hour' };
const A_PRICE = /[$€£]\s?(\d[\d,]*(?:\.\d{1,2})?)(?:\s?usd)?(?:\s?\/\s?|\s(?:(?:per|an?|each|every|billed|paid)\s)?)?([a-z]+|\d{1,2} (?:weeks|months)\b)?|(\d{1,3}(?:\.\d+)?)\s?%/gi;
/** 'Every 4 weeks' is a time of its own, and '12 months' are a year. */
const periodOf = (per) => (/^\d/.test(per) ? { '12 months': 'year', '1 months': 'month', '52 weeks': 'year' }[per] ?? per : Object.hasOwn(PER, per) ? PER[per] : '');
const priceOf = ([, money, per = '', percent]) => (money === undefined ? { percent: Number(percent) } : { money: Number(money.replaceAll(',', '')), per: periodOf(per.toLowerCase()) });
/** What somebody pays once, and no price for a month or a visit. */
const FEE = '(?:enrol?lment|joining|initiation|activation|set-?up|sign-?up|start-?up|registration|application|installation|processing|booking)(?: fees?| costs?)?';
const IS_FEE = { before: new RegExp(`\\b${FEE}(?: (?:is|are|of|for|only|just))*:? ?$`), behind: new RegExp(`^ ?${FEE}\\b`) };
const feeOr = (price, lead, behind) => (price.money !== undefined && (IS_FEE.before.test(lead) || IS_FEE.behind.test(behind)) ? { ...price, per: 'once' } : price);
/** The prices and percentages in some words, in their order. @returns {Price[]} */
export const pricesIn = (words) => [...inDigits(words).matchAll(A_PRICE)].map(priceOf);

const WHAT = '(?:price|pricing|rate|seat|seating|rider|visitor|admission|entry|fare|ticket|plan|membership|subscription|pass|cost|fee|tier|access|vehicle|car|driver|household|checking|account)s?';
/** Other people, and the price for everybody. Families and teams are more than one person, so what they pay says nothing. */
const OTHERS = [
  '(?<!\\b(?:older|young|senior) )adults?(?! ?\\(?(?:age[sd]? )?(?:5[05]|6\\d) ?(?:\\+|and|or|&))(?= ?(?:$|[.,;!):(|/$€£]| [–—-] | unlimited\\b| (?:18|21|1[2-9]|[2-5]\\d)\\b| (?:is|are|pays?|gets?|saves?|and|or|from|at|cost)\\b| WHAT\\b))',
  '(?:everyone|everybody)(?: else)?', 'anyone else', 'non-?(?:members?|students?|seniors?|military|residents?)', 'individuals', '(?:all )?others', '(?:the|general|non-[a-z]+) public', 'public rate', 'walk-up(?: price| rate)?', 'other (?:[a-z]+ )?(?:borrowers|drivers|renters|patients|owners|households|cones|buyers|callers|tenants|families|students|clients|customers|guests|visitors|people|members|riders|adults|shoppers|readers|subscribers|passengers|patrons)',
  '(?:general|regular|standard|full|normal|usual|original|individual|retail|list)(?= ?(?:$|[.,;!):(|$€£]| [–—-] | (?:is|are|at)\\b| (?:adult |monthly |annual |yearly )?WHAT\\b))'
].join('|').replaceAll('WHAT', WHAT);
const OTHER = new RegExp(`\\b(?:${OTHERS})`);
/** Directly behind its price: '$12 for adults', '$12 adult tickets'. */
const IS_THEIRS = new RegExp(`^ ?\\(?(?:(?:for|per) )?(?:an? |the |all )?(?:${OTHERS})`);
/** 'Our regular two-line price is $75', 'The same rooms start at $149'. */
const IS_USUAL = new RegExp('\\b(?:regular|usual|normal|standard|full|public|everyday) (?:[a-z0-9-]+ ){0,3}(?:prices?|rates?|fares?|fees?|costs?) (?:is|are|starts? at|begins? at|runs?)(?: at| from)? $|\\bthe same (?:[a-z-]+ ){1,3}(?:starts? at|begins? at|costs?|is|are|runs?|go(?:es)? for|sells? for|rents? for)(?: from)? $');
/** Directly behind it as well: 'a $9 value', '$149 if you are not'. */
const IS_WORTH = /^ ?(?:\/[a-z]+ )?(?:value\b|otherwise\b|for (?:the )?(?:rest|others|everyone else|non-)|if you(?:'re| are)? (?:not|don't)|when you don't|after(?:ward)?s?[.)]|(?:[a-z]+ )?the rest of the week|list\b|at the door|sticker|retail)/;
/** 'Cuts the price from $2.75 to $1.35.' */
const COMES_DOWN = { lead: /\b(?:cuts?|drops?|drop(?:ped)?|lowers?|lowered|reduces?|reduced|falls?|goes|go|brings?|down|went)\b[^.;]*\bfrom (?:the )?$/, behind: /^[^.;]{0,30}? (?:down )?to (?:just |only )?$/ };
/** 'The $35 fee is reduced to $10.' */
const IS_REDUCED = /^(?: [a-z-]+){0,4} (?:(?:is|are|was|gets?) )?(?:reduced|lowered|cut|drops?|dropped|falls?|comes down|goes down) to (?:just |only )?$/;
/** Directly before the price that it was: 'instead of $12', '(regularly $12)'. */
const INSTEAD = /\b(?:instead of|compared (?:to|with)|rather than|normally|regularly|usually|ordinarily|otherwise|originally|reg\.?|was|were|(?:down|reduced|lowered|cut) from|vs\.?|versus|not|(?:well )?(?:under|below) (?:our|the)(?: [a-z]+)?|lower than(?: our| the)?|a value of|valued at|worth|(?:usually|normally|otherwise|ordinarily) (?:runs?|costs?|sells? for|goes for|is)|under \d\d\? it's|without (?:it|one|assistance|an? [a-z]+), (?:it's|it is|you pay))(?: (?:the|an?|our))?(?: (?:price|rate|cost))?(?: of)?:? ?$/;

/** 'Everybody who pays by bank saves $10' is no price of anybody. */
const IS_SAVED = { before: /\bsav(?:e|es|ing|ings)(?: (?:of|up to|an?|extra|another|over))* ?$/, after: /^ ?(?:off|less|cheaper|back|credit|discount|in savings)\b/ };

/** The same prices of a group, where each that is a fee in its sentence says so: 'Students pay a $5 enrollment fee.' */
export function withFees(prices, said) {
  const low = inDigits(said).toLowerCase();
  const fees = [...low.matchAll(A_PRICE)].filter(({ 0: words, index }) => feeOr({ money: 0 }, low.slice(0, index), low.slice(index + words.trimEnd().length)).per).map((price) => priceOf(price).money);
  return prices.map((price) => (fees.includes(price.money) ? { ...price, per: 'once' } : price));
}

/** @returns {Price[]} */
export function othersIn(text) {
  const low = inDigits(text).toLowerCase().replace(/[’‘]/g, "'");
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
    const isSaved = price[1] !== undefined && (IS_SAVED.before.test(lead) || IS_SAVED.after.test(behind));
    const isDown = COMES_DOWN.lead.test(lead) && COMES_DOWN.behind.test(behind);
    if (!isSaved && (OTHER.test(lead) || IS_USUAL.test(lead) || INSTEAD.test(lead) || isBehind || IS_WORTH.test(behind) || isDown || (next < low.length && IS_REDUCED.test(behind)))) found.push(feeOr(priceOf(price), lead, behind));
    from = isBehind ? end + theirs.length : end;
  }
  return found;
}

/** A row of a list of prices is short, and begins with who it is for. */
/** 'Ages 13 to 61' and '18+' are adults as well, and so is 'Adult (18–64)'. */
const ADULT_AGES = /(?<![\d$€£.])(?:1[2-9]|2\d) ?(?:(?:to|[-–—]|through) ?[3-9]\d\b(?! ?%)|\+|(?:and|&) (?:up|over|older|above)\b)/;
/** True for the label of a row with what other people pay, like 'Adults', 'General admission' or 'Ages 13 to 61'. */
export const isForOthers = (label) => IS_ROW.test(label) || ADULT_AGES.test(label) || IS_ADULT_THING.test(label);
/** 'Adult cut $22' beside 'Seniors 65+ $18'. */
const IS_ADULT_THING = /^adult (?!seniors?\b|students?\b|child)[a-z-]+(?: [a-z]+)?(?= ?(?:$|[$€£:–—]))/i;
const IS_ROW = new RegExp(`^(?:[a-z'-]+ ){0,2}?(?:${OTHERS})`, 'i');
const IS_PRICE_ALONE = /^(?:(?:from |only |just )?[$€£]\s?\d[^$€£]{0,30}|free)$/i;
/**
 * The rows for other people in a list or a table. The price can stand in its own piece of text, behind that of its label.
 * @param {string[]} blocks
 */
export function rowsOfOthers(blocks) {
  return blocks.flatMap((block, at) => block.split('\n').map((line, index, lines) => {
    if (line.length > 80 || !isForOthers(line)) return '';
    const next = lines[index + 1] ?? blocks[at + 1] ?? '';
    return /[$€£]|\bfree\b/i.test(line) || !IS_PRICE_ALONE.test(next) ? line : `${line} ${next}`;
  })).filter(Boolean);
}

/** True for two prices that are the same number of the same kind. */
export const isSamePrice = (one, other) => isAlike(one, other) && one.money === other.money && one.percent === other.percent;

/** What is sold under the same name everywhere on a page. A class or a room has many prices, and tells nothing. */
const THING = '(?:(?:annual|season|monthly|weekly|day|yearly|guest|punch|lift|one-day|single-day|resident) (?:pass|ticket|permit|membership|card)|(?:(?:vehicle|general|single|day) )?(?:entry|admission)|parking|(?:single )?ride|membership|share|enrollment|registration)';
const THING_COSTS = new RegExp(`\\b(${THING})(?:es|s)?(?: \\([^)]*\\))? ?(?:(?:is|are|costs?|starts? at|runs?|at|for)(?: (?:an?|just|only|from|one-time|yearly|flat))*|:|–|-|from) ([$€£]\\s?\\d[^.;,!?]{0,25}(?:\\.\\d\\d)?)`, 'gi');
const lastWord = (thing) => thing.toLowerCase().split(' ').at(-1);
/** @returns {Price[]}  What the same thing costs in the sentences that name nobody: 'An annual pass is $75.' */
export function pricesOfThing(said, sentences) {
  const low = said.toLowerCase();
  return sentences.flatMap((text) => [...text.matchAll(THING_COSTS)].flatMap(([, thing, price]) => (new RegExp(`\\b${thing.split(' ').length > 1 && /pass|ticket|card/.test(thing) ? thing.toLowerCase() : lastWord(thing)}\\b`).test(low) ? pricesIn(price).slice(0, 1) : [])));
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
