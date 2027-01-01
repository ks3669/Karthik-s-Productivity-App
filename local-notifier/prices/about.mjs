import { MOST } from './answer.mjs';
import { partsOf } from './names.mjs';
import { KIND, isAgainst, isWhole, sentencesIn, shapeOf } from './sentences.mjs';

/**
 * Offers on a page that is about one group. There the title or the main heading says who is meant, "Student Discount",
 * and the sentence below it only says what they get: "Get 50% off your first year."
 */

/** So many pieces of text from the main heading on can belong to it. Further down a page speaks of other things. */
const NEAR = 10;

/** A heading that is a group and its offer, and nothing else beside them: 'Student Discount', 'Savings for Military & Veterans'. */
const IS_ABOUT = [
  new RegExp(`\\bG (?:W|C|${KIND})\\b`),
  /\b(?:for|to) (?:(?:all|our|verified|eligible|active) )*G/,
  /^(?:the |our )?G(?:(?: ?[,&/] ?| and | or )G)*$/
];

/** What everybody can have, also on a page about a group: a trial, a first order, a yearly plan, a gift. */
const FOR_ALL = /\b(?:trials?|free for \d+ days?|newsletters?|e-?mails?|inbox|sms|texts?|first (?:order|purchase|box)|refer\w*|gifts?|sales?|clearance|black friday|cyber monday|holidays?|annual(?:ly)? (?:plan|billing|payment)|billed|yearly plan|bundles?|bundled|when you (?:pay|buy|spend|order)|regular(?:ly)?|normally|originally|was|then|after|code)\b/;
/** A price alone can be anybody's. It is theirs when the sentence tells them to take it. */
const IS_CALL = /^(?:get|try|join|enjoy|pay|subscribe|start|unlock|claim|save|take|receive|only|just)\b/;

/** The groups that the title and the main heading of a page name, or none when the page is about more than them. */
export function groupsAbout({ title, blocks, head }) {
  const heads = head ? blocks.slice(head.from, head.to).join(' ') : '';
  for (const text of [heads, ...partsOf(title)]) {
    const { shape, groups } = shapeOf(text);
    if (groups.length && !/[XO]/.test(shape) && IS_ABOUT.some((way) => way.test(shape))) return [...new Set(groups)].slice(0, MOST.groups);
  }
  return [];
}

/**
 * The offers that stand right at the heading of a page about a group, and do not name that group themselves.
 * @param {import('./html.mjs').Seen} seen
 * @returns {import('./sentences.mjs').Offer[]}
 */
export function offersUnderHeading(seen) {
  const groups = groupsAbout(seen);
  if (!groups.length || !seen.head) return [];
  return seen.blocks.slice(seen.head.from, seen.head.to + NEAR).flatMap(sentencesIn).filter((said) => {
    if (said.length < 12 || said.length > MOST.said || said.split(' ').length < 3 || said.endsWith('?')) return false;
    const { shape } = shapeOf(said);
    if (/[GXOT]/.test(shape) || isAgainst(said, shape) || FOR_ALL.test(shape) || FOR_ALL.test(said.toLowerCase())) return false;
    return /C/.test(shape) ? /\d/.test(said) || /\bhalf\b/i.test(said) : /P/.test(shape) && IS_CALL.test(shape);
  }).map((said) => ({ groups, said, score: 12 + (isWhole(said) ? 3 : 0) - said.length / 60 }));
}
