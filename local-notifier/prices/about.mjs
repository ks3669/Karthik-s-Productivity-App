import { MOST } from './answer.mjs';
import { partsOf } from './names.mjs';
import { isNoLess } from './compare.mjs';
import { dayIn, timeOf } from './dates.mjs';
import { isDoubtful } from './doubt.mjs';
import { hasNone, headsAbove } from './neighbours.mjs';
import { isAgainst, isWhole, sentencesIn, shapeOf } from './sentences.mjs';
import { isToAll } from './shape.mjs';

/**
 * Offers on a page that is about the discount of one group. There the title or the main heading says who is meant,
 * "Student Discount", and the sentence below it only says what they get: "Get 50% off your first year."
 * This is narrow on purpose, because such a sentence does not prove by itself whom it is for:
 * - the title or the heading names one group together with a word like discount, offer or pricing;
 * - the sentence stands right at the heading and names a percentage off, the only percentage on the page;
 * - the front page does not have the same sentence, or it would be a banner for everybody;
 * - nothing near it says that there is no such discount, or not any more.
 */

/** So many pieces of text from the main heading on can belong to it. Further down a page speaks of other things. */
const NEAR = 10;

const LOWER = '(?:W|C|offers?|deals?|pricing|prices?|rates?|savings|specials?)';
/** 'Student Discount', 'Savings for Veterans'. In a shape, W is the word 'discount' and G the group. */
const IS_ABOUT = new RegExp(`\\bG(?:['’]s?)? ${LOWER}\\b|\\b${LOWER} (?:for|to) (?:(?:all|our|eligible|active|verified) )?G`);

/** What everybody can have, also on a page about a group: a trial, a first order, a yearly plan, a gift. */
const FOR_ALL = /\b(?:trials?|newsletters?|e-?mails?|inbox|sms|texts?|first (?:order|purchase|box)|refer\w*|gifts?|sales?|clearance|black friday|cyber monday|holidays?|annual(?:ly)? (?:plan|billing|payment)|billed|yearly plan|bundles?|bundled|when you (?:pay|buy|spend|order)|regular(?:ly)?|normally|originally|was|then|after|code|no (?:id|proof|verification|documents?|papers?) (?:is |are )?(?:needed|required|necessary)|for (?:all|everyone|everybody|anyone)(?=[.!,;]|$))\b|\bfor all[.!]?$/i;

const percentsIn = (text) => [...text.matchAll(/(\d{1,3}(?:\.\d{1,2})?) ?(?:%|percent\b)/gi)].map(([, number]) => Number(number));

/** The one group whose discount a page is about, or undefined. */
export function groupAbout({ title, blocks, head }) {
  const heading = head ? blocks.slice(head.from, head.to).join(' ').slice(0, 300) : '';
  const shapes = [heading, title, ...partsOf(title)].map(shapeOf);
  const named = new Set(shapes.flatMap(({ groups }) => groups));
  return named.size === 1 && shapes.some(({ shape }) => IS_ABOUT.test(shape) && !/[XO]/.test(shape)) ? [...named][0] : undefined;
}

function isOfferHere(said, today) {
  if (said.length < 12 || said.length > MOST.said || said.split(' ').length < 3 || said.endsWith('?')) return false;
  const { shape } = shapeOf(said);
  return /C/.test(shape) && percentsIn(said).length === 1 && !/[GXOT]/.test(shape) && !isAgainst(said, shape) && !FOR_ALL.test(said) && !isToAll(said) && !isDoubtful(shape, said) && !isNoLess(said, shape) && timeOf(said, dayIn(today)) === 'now';
}

/**
 * The offers that stand right at the heading of a page about the discount of a group, and do not name that group.
 * @param {import('./html.mjs').Seen} seen
 * @param {Set<string>} onHome  The sentences of the front page.
 * @param {string} [today]
 * @returns {import('./sentences.mjs').Offer[]}
 */
export function offersUnderHeading(seen, onHome, today) {
  const group = seen.head ? groupAbout(seen) : undefined;
  if (!group || new Set(seen.blocks.flatMap(percentsIn)).size !== 1) return [];
  // What stands below a smaller heading like 'For everyone' is not for the group of the main one.
  const isOfAll = (block) => headsAbove(seen, block).some((text) => /[XO]/.test(shapeOf(text).shape));
  const near = seen.blocks.slice(seen.head.from, seen.head.to + NEAR).flatMap((text, at) => (isOfAll(seen.head.from + at) ? [] : sentencesIn(text)));
  if (hasNone(near)) return [];
  return near.filter((said) => !onHome.has(said) && isOfferHere(said, today))
    // Far below every other score: a sentence that names the group itself always goes first.
    .map((said) => ({ groups: [group], said, plain: [], score: (isWhole(said) ? 3 : 0) - said.length / 60 - 100 }));
}
