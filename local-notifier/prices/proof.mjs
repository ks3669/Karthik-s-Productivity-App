import { besideOthers, othersIn, pricesIn, rowsOfOthers } from './compare.mjs';
import { partsOf } from './names.mjs';
import { shapeOf } from './sentences.mjs';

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

/**
 * An offer with only those groups that truly pay less than others, or null when there are none.
 * @param {import('./sentences.mjs').Offer} offer
 * @param {{ seen: import('./html.mjs').Seen, place?: { block: number, before: string, after: string[], isRow?: boolean }, ofPage: Set<string> }} about
 *   Where it stands, with its neighbours, and the groups whose lower price the page is about.
 */
export function withProof(offer, { seen, place, ofPage }) {
  const { said, groups, plain } = offer;
  const cuts = pricesIn(said).filter(({ percent }) => percent !== undefined);
  if (!place) return plain.every(({ isProven }) => isProven) ? offer : null;
  const { block, before, after, isRow } = place;
  const beside = [before, ...after].flatMap(othersIn);
  const isNoMore = (own, others) => besideOthers(own, others) === 'no less';
  // 'Students get 50% off. Everyone gets 50% off.'
  if (!plain.length && cuts.length && isNoMore(cuts, beside.filter(({ percent }) => percent !== undefined))) return null;
  const list = rowsOfOthers(seen.blocks.slice(Math.max(0, block - ROWS.before), block + ROWS.behind));
  // 'Adults: Free' above 'Seniors: Free'.
  if (IS_FREE.test(said) && list.some((row) => IS_FREE.test(row))) return null;
  const rows = plain.length ? list.flatMap(othersIn) : [];
  const struck = [block, ...(isRow ? [block + 1] : [])].flatMap((at) => pricesIn(seen.struck.get(at) ?? ''));
  const others = [...beside, ...rows, ...struck, ...(plain.length ? othersIn(said) : [])];
  const isLess = ({ group, own, isProven }) => !isNoMore(own, others) && (isProven || ofPage.has(group) || besideOthers(own, others) === 'less');
  const without = new Set(plain.filter((one) => !isLess(one)).map(({ group }) => group));
  const left = groups.filter((group) => !without.has(group));
  return left.length ? { ...offer, groups: left } : null;
}
