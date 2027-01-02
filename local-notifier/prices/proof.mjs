import { besideOthers, isForOthers, isSamePrice, othersIn, pricesIn, pricesOfThing, rowsOfOthers, withFees } from './compare.mjs';
import { IS_NO_MEASURE, IS_SAVING, isBelowSaving, isCheaperPlan, isCheaperThing, isOfPrices } from './lists.mjs';
import { partsOf } from './names.mjs';
import { headsAbove } from './neighbours.mjs';
import { sentencesIn, shapeOf } from './sentences.mjs';
import { IS_HOME, PROVES, groupOfDay } from './together.mjs';

/**
 * 'Students pay $899 a month' is what everybody pays who lives there. A price beside a group of people is only shown
 * when something says that others pay more: a word like 'discount' at the group, a dearer price of other people beside
 * it, that somebody has to prove who they are, or the page itself, when it is the one about the discount of that group.
 */

/** So many pieces of text before and behind an offer belong to the same list or table. */
const ROWS = { before: 6, behind: 8 };

const IS_FREE = /^[^$€£%]*\bfree\b[^$€£%]*$/i;

/** 'Student Discount', 'Savings for veterans', 'Students save 50%'. 'Student housing' and 'Student rates' say nothing about saving. */
const IS_ABOUT = /\bG(?:['’]s?)?(?: (?!for\b|on\b)[a-z-]+)? (?:W|savings|C)(?![a-z])|\b(?:W|savings|C)(?: (?!for\b|to\b)[a-z-]+){0,4} (?:for|to) (?:[a-z-]+ ){0,2}G/;

/**
 * The groups whose lower price a page is about, as its title or its main heading says.
 * @param {import('./html.mjs').Seen} seen
 * @returns {Set<string>}
 */
export function groupsOfPage({ title, blocks, head }) {
  const heading = head ? blocks.slice(head.from, head.to).join(' ').slice(0, 300) : '';
  const shapes = [heading, title, ...partsOf(title)].map(shapeOf);
  return new Set(shapes.filter(({ shape }) => IS_ABOUT.test(shape) && !/[XO]/.test(shape)).flatMap(({ groups }) => groups));
}

/** 'Seniors 65+: $10 a month' in a list. In a sentence a heading like 'Discounts' above is not enough. */
const isInList = ({ rows, blocks }, block, said) => said.length < 80 && /^[^.!?]*$/.test(said.replace(/[.]$|\d\.\d/g, '')) && Boolean(rows[block] || blocks[block].includes('\n'));

/** Sentences that say what something costs, and name nobody who pays it. */
const IS_OF_SOMEBODY = /[GXO]|\b(?:child(?:ren)?|kids?|youths?|teens?|members?|groups?|residents?)\b/;
const saysOfThings = ({ blocks }) => blocks.filter((text) => text.length < 600 && /[$€£]\s?\d/.test(text)).slice(0, 60).flatMap(sentencesIn).filter((text) => !IS_OF_SOMEBODY.test(shapeOf(text).shape));

/** 'Students and teachers: read for $1 a month': what they pay for is what this site sells, and no locker or cap. */
const PAYS_FOR_IT = /^(?:[A-Z]*(?:our|all|any|adults?|and|,|&|\/|with (?:an? )?(?:valid |photo )?ids?|\([^)]*\)|\s|G|W)+)(?::(?: (?:pay|read|ride|watch|listen|stream|join|subscribe|train|climb|swim|skate|ski|play|bowl|golf|enter|visit|get in|attend|come)s?)?|(?:can |may |also )?(?:pay|read|ride|watch|listen|stream|join|subscribe|train|climb|swim|skate|ski|play|bowl|golf|enter|visit|get in|attend|come)s?)(?: (?:in|all|every|any|our|the|day|week|month|year|unlimited|full|digital|online|here|only|just|for|at|a|flat|as little as)\b)* P[^GXO]*$/;
/** True when every price that the page names for the same time, and for nobody in particular, is dearer. */
function isLowestOf(said, own, { blocks, struck }) {
  if (!PAYS_FOR_IT.test(shapeOf(said).shape)) return false;
  const all = blocks.filter((text, at) => text.length < 600 && /[$€£]\s?\d/.test(text) && !struck.has(at)).slice(0, 60).flatMap(sentencesIn).filter((text) => text !== said && !IS_OF_SOMEBODY.test(shapeOf(text).shape) && !IS_NO_MEASURE.test(text)).flatMap(pricesIn).filter(({ percent, per }) => percent === undefined && own.some((one) => (one.per ?? '') === (per ?? '')));
  return all.length > 0 && besideOthers(own, all) === 'less';
}

/**
 * The pieces of text from `from` to `to`, and '' for what stands under another heading than the offer: that says
 * nothing about it. Only when each price of a list has its own heading, like 'Adults', all of them belong together.
 */
function besideOffer({ blocks, levels }, block, from, to) {
  // The heading right above each piece of text, however small it is. A heading is its own.
  const headOf = (at) => {
    let head = at;
    while (head >= 0 && !levels[head]) head--;
    return head;
  };
  const own = headOf(block);
  return blocks.slice(from, to).map((text, index) => {
    const head = headOf(from + index);
    return head === own || head === from + index || isForOthers(blocks[head] ?? '') ? text : '';
  });
}

const NAME_FOR = /^(?<name>\p{L}[\p{L}\d'’& -]{2,40}?) for [^:$€£]{3,40}: [$€£]/u;
/** True when 'Plus' costs everybody as little as 'Plus for teachers: $40', even if that one asks for a badge. */
function costsAllTheSame(said, own, { blocks }) {
  const name = NAME_FOR.exec(said)?.groups.name;
  if (!name) return false;
  const row = new RegExp(`(?:^|[.!?] |\\n)${name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?: \\([^)]*\\))?(?::| is| costs)? ?([$€£]\\s?\\d[^\\n.;]{0,20}(?:\\.\\d\\d)?)`, 'gi');
  return besideOthers(own, blocks.flatMap((text) => [...text.matchAll(row)].flatMap(([, price]) => pricesIn(price)))) === 'no less';
}

function withoutDearer(offer, isLess) {
  const without = new Set(offer.plain.filter((one) => !isLess(one)).map(({ group }) => group));
  const left = offer.groups.filter((group) => !without.has(group));
  return left.length ? { ...offer, groups: left } : null;
}

/**
 * An offer with only those groups that truly pay less than others, or null when there are none.
 * @param {import('./sentences.mjs').Offer} found
 * @param {{ seen: import('./html.mjs').Seen, place?: { block: number, before: string, after: string[], isRow?: boolean }, ofPage: Set<string> }} about
 *   Where it stands, with its neighbours, and the groups whose lower price the page is about.
 */
export function withProof(found, { seen, place, ofPage, plans = [], names = [], own = new Set() }) {
  const offer = { ...found, plain: found.plain.map((one) => ({ ...one, own: withFees(one.own, found.said) })) };
  const { said, groups, plain } = offer;
  const cuts = pricesIn(said).filter(({ percent }) => percent !== undefined);
  if (!place) return plain.every(({ isProven }) => isProven) ? offer : null;
  const { block, before, after, isRow } = place;
  // The rows of a price list were compared with each other, cell by cell.
  if (offer.isSettled) return withoutDearer(offer, ({ group, isProven, isLess }) => (own.has(group) ? isLess : isProven || ofPage.has(group)));
  const beside = [before, ...after].flatMap(othersIn);
  const isNoMore = (own, others) => besideOthers(own, others) === 'no less';
  // 'Students get 50% off. Everyone gets 50% off.'
  if (!plain.length && cuts.length && isNoMore(cuts, beside.filter(({ percent }) => percent !== undefined))) return null;
  const around = [Math.max(0, block - ROWS.before), block + ROWS.behind];
  const list = rowsOfOthers(besideOffer(seen, block, ...around));
  // 'Adults: Free' above 'Seniors: Free'.
  if (IS_FREE.test(said) && list.some((row) => IS_FREE.test(row))) return null;
  const rows = plain.length ? list.flatMap(othersIn) : [];
  // Under another heading, only the very same price says that nobody saves here, and a dearer one that somebody does.
  const far = plain.length ? rowsOfOthers(seen.blocks.slice(...around)).flatMap(othersIn) : [];
  const struck = [block, ...(isRow ? [block + 1] : [])].flatMap((at) => pricesIn(seen.struck.get(at) ?? ''));
  const others = [...beside, ...rows, ...struck, ...(plain.length && pricesIn(said).length > 1 ? othersIn(said) : [])];
  const sameThing = plain.some(({ isProven }) => !isProven) ? pricesOfThing(said, saysOfThings(seen)) : [];
  const isHome = [said, ...headsAbove(seen, block), seen.title].some((text) => IS_HOME.test(text));
  const isLower = ({ group, own: prices }) => besideOthers(prices, others) === 'less' || besideOthers(prices, far) === 'less' || besideOthers(prices, sameThing) === 'less' || isCheaperPlan(said, group, { plans, names }) || isCheaperThing(said, prices, plans) || (!isHome && isLowestOf(said, prices, seen));
  // 'First responder Fridays' on a page with the name 'Deals'.
  const heads = headsAbove(seen, block);
  const isBelowTheirs = (group) => [...heads, seen.title].some((text) => text.length < 80 && IS_SAVING.test(text)) && heads.some((text) => text.length < 80 && ((/^[^CPNXO]*$/.test(shapeOf(text).shape) && shapeOf(text).groups.includes(group)) || groupOfDay(text) === group));
  // 'Students can file for $15.' and right behind it 'Sign in with a .edu email to see the price.'
  const isAskedFor = !isHome && after.some((text) => PROVES.test(text.toLowerCase()) && !/[XO]/.test(shapeOf(text).shape));
  // In a place for students, that they have to prove it says nothing: everybody there has to.
  const isMeant = ({ group, isProven }) => !own.has(group) && (isProven || isAskedFor || ofPage.has(group) || isBelowTheirs(group) || (isInList(seen, block, said) && isBelowSaving(seen, block)));
  const isLess = (one) => !costsAllTheSame(said, one.own, seen) && !isNoMore(one.own, [...others, ...far.filter((other) => one.own.some((price) => isSamePrice(price, other)))]) && isOfPrices(seen, block) && (isMeant(one) || isLower(one));
  return withoutDearer(offer, isLess);
}
