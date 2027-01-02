import { dayIn, saysWhen, timeOf } from './dates.mjs';
import { IS_OVER } from './doubt.mjs';
import { shapeOf } from './shape.mjs';

/**
 * What stands around a sentence can take it back: the heading 'Expired offers' above it, 'This offer ended in June'
 * behind it, or 'We do not offer a student discount' elsewhere on the page.
 */

const HEADS = {
  over: /\b(?:expired|ended|archived?|discontinued|no longer|closed|paused|suspended)\b|\b(?:past|previous|former|old|last (?:year|season|month|week)(?:['’]s)?) (?:[a-z]+ )?(?:offers?|promotions?|promos?|deals?|discounts?|sales?|specials?|events?|programs?|plans?|prices?|pricing)\b/i,
  doubt: /\b(?:myths?|rumou?rs?|scams?|fiction|false|fraud|not true|hoax|ideas?|discussing|proposals?|proposed|wish ?list|examples?|samples?|test page|templates?|placeholder|demo|drafts?|petition|lorem)\b/i,
  work: /\b(?:join (?:our|the) (?:team|crew|staff)|careers|jobs|job (?:openings?|offers?|board|listings?)|(?:we're|we are|now) hiring|work(?:ing)? (?:(?:with|for|at) us|here)|open positions?|(?<!\b(?:your|of) )employment|interns?(?:hips?)?|vacanc\w+|employee (?:benefits|perks)|student (?:workers?|employees?|staff)|for our (?:people|staff|employees|team)|salar\w+)\b|^(?:why )?work(?:ing)? (?:with|for|at) (?!you|your|every\w*|all|any\w*|the whole)/i,
  told: /\b(?:reviews?|testimonials?|comments?|(?:latest|recent|in the) news|^news\b(?! (?:you|that|for|when|takes))|(?<!\b(?:local|your|trusted|independent|support|real|quality|community|daily|hometown|the) )news$|news (?:and|&) (?:events?|updates?|press|media|notes|stories)|our blog|from the blog|press|forum|what (?:people|others|(?:our )?(?:customers|members)) (?:say|are saying)|letters|competitors?|elsewhere|other (?:companies|stores|shops|brands|places|museums|zoos|gyms|sites|cities|theat(?:er|re)s|hotels|schools)|(?:from|by) our partners|partner (?:perks|offers|deals|discounts)|where (?:to|you can) (?:find|get)|compared? (?:to|with)|vs\.?|versus|case stud(?:y|ies)|as seen)\b|\b(?:asks|asked|wrote|writes|says|said)\b:?$/i
};
/** A question like 'What happens when I am no longer a student?' says nothing yet. */
export const isBadHead = (text, today, kinds = Object.keys(HEADS)) => {
  const isQuestion = text.endsWith('?');
  if (kinds.some((kind) => HEADS[kind].test(text) && !(kind === 'over' && isQuestion))) return true;
  // 'Summer 2025', '2024 student offer', 'Coming soon'.
  // In 'Going home for the summer? Leave the lamp.' the question says nothing of when this is for sale.
  const told = text.split(/(?<=[.?!])\s+/).filter((part) => !part.endsWith('?')).join(' ');
  return !isQuestion && text.length < 120 && timeOf(told, dayIn(today)) !== 'now';
};

/**
 * True when the title or the main heading already says that nothing on this page is for sale now: 'Student discount 2023'.
 * @param {import('./html.mjs').Seen} seen
 * @param {string} [today]
 */
export function isBadPage({ title, blocks, head }, today) {
  const heading = head ? blocks.slice(head.from, head.to).join(' ') : '';
  // A newspaper has the word 'news' in every title, so what is told is looked for in the headings alone.
  return [title, heading].some((text) => text && isBadHead(text, today, ['over', 'doubt', 'work'])) || blocks.some((text) => /\blorem ipsum\b/i.test(text));
}

/** What opens a list that is not meant: 'The following do not qualify:', 'Discounts that ended:'. */
const isBadOpening = (text, today) => isBadHead(text, today) || IS_OVER.test(text.toLowerCase()) || /\b(?:not|no|never|cannot|don't|doesn't|aren't|except|exclud\w+|without|unless|used to|were|was|would|other|instead)\b/i.test(text.replace(/’/g, "'"));

const OFFER = '(?:offers?|discounts?|deals?|programs?|promo(?:tion)?s?|specials?|sale|rates?|pricing|prices?|plans?|savings)';
/** The sentence speaks of the offer beside it. */
const IS_ABOUT_IT = new RegExp(`\\b${OFFER}\\b|^(?:it|this|that|these|they|sorry|unfortunately|[*†‡\\d\\s]*(?:good|valid))\\b`, 'i');
/** So short, and it can only be meant for what stands before it. */
const IS_STAMP = /^(?:(?:now|sorry|offer|all) )?(?:sold out|expired|ended|closed|paused|gone|over|no longer (?:available|offered|valid)|not (?:any ?more|available|true)|unavailable|discontinued|false|myth|wrong|coming soon|just kidding|think again)[.! ]*$/i;
const TAKES_BACK = /^(?:(?:answer|a): )?no[,.!](?! thanks)|^(?:correction|not (?:true|really|any ?more))\b|\benrol?lment (?:is|has) (?:now |currently )?closed\b|\bnot (?:currently )?accepting\b|\bthere (?:is|was) no such\b|\b(?:was|were) true\b|\b(?:is|are) not true\b|\bnot any ?more\b|\bused to be\b|\bjust kidding\b|\bapril fools?\b|\bwe (?:no longer|(?:have )?(?:stopped|ended|cancell?ed|dropped|discontinued))\b|\bhad to (?:end|stop|close|pause|cancel)\b|^(?:this|that|it) was (?:in|from|for|until|last|back)\b|\bthose days are (?:over|gone|behind)\b|\b(?:this|the|our) (?:web ?)?page is (?:outdated|old|out of date|no longer)\b/i;
const HAS_DATE_OF_OFFER = /\b(?:valid|ends?|ended|expires?|expired|until|through|available|starts?|begins?|runs?|ran|good|from|deadline)\b/i;
/** 'The next one starts May 18.' */
const NEXT_ONE = /^(?:the|our) next (?:one|round|season|event|day)\b.*\b(?:is|starts?|begins?|runs?|opens?)\b/;
const BEGINS = /\b(?:starts?|starting|begins?|beginning|available|launch\w*|coming)\b/i;

const HAPPENS_TO_ONE = /\b(?:once|when|after|if|unless|until|as soon as) (?:you|your|they|their)\b|\b(?:your|their) (?:id|card|trial|plan|subscription|membership|offer|discount)\b/;
const IS_AWAY = /\b(?:unavailable|not available|not offered)\b(?! (?:in|with|for|on|to|at|everywhere|where)\b)/;

/** Further away, only a sentence that is plainly about the whole offer counts: '*Offer ended 6/30/2026.' */
const IS_OF_ALL = new RegExp(`^[*†‡\\d\\s()]*(?:(?:please note|note|update|important|sorry|unfortunately)[:,]? )?(?:that )?(?:(?:this|the|our|these|all|student|military|senior|teacher) )*(?:limited[- ]time )?(?:${OFFER}|valid|promo period|sign-?ups?|enrol?lment)\\b`, 'i');

/** True when a sentence right beside an offer takes it back. */
function takesBack(text, today) {
  const low = text.toLowerCase().replace(/’/g, "'");
  if (low.endsWith('?')) return false;
  if (IS_STAMP.test(low) || TAKES_BACK.test(low)) return true;
  if (saysWhen(text)) return timeOf(text, dayIn(today)) !== 'now';
  // 'No longer discounted once you graduate' is how it ends for one person, and not for everybody.
  if (NEXT_ONE.test(low)) return true;
  if (!IS_ABOUT_IT.test(low) || HAPPENS_TO_ONE.test(low)) return false;
  if (IS_OVER.test(low) || IS_AWAY.test(low)) return true;
  if (!HAS_DATE_OF_OFFER.test(low) || !/\d/.test(low)) return false;
  const time = timeOf(text, dayIn(today));
  return time === 'over' || time === 'unknown' || (time === 'later' && BEGINS.test(low));
}

/** The headings above a piece of text: the nearest one, then the larger ones around it. */
export function headsAbove({ blocks, levels }, at) {
  const heads = [];
  let level = levels[at] || 9;
  for (let above = at - 1; above >= 0 && level > 1; above--) {
    if (!levels[above] || levels[above] >= level) continue;
    heads.push(blocks[above]);
    level = levels[above];
  }
  return heads;
}

/** The nearest heading above a piece of text, or ''. */
export function headingAbove({ blocks, levels }, at) {
  const own = levels[at] || 7;
  for (let above = at - 1; above >= 0; above--) if (levels[above] && levels[above] < own) return blocks[above];
  return '';
}

/** So many pieces of text before an offer are looked through for the words that open its list. */
const FAR = 8;
/** The line that opens a list, like 'These can join:', or ''. It counts until the next heading. */
function openingOf({ blocks, levels }, at, line) {
  const lines = blocks[at].split('\n');
  const own = lines.findIndex((one) => one.includes(line.slice(0, 40)));
  const above = lines.slice(0, Math.max(0, own)).filter((one) => one.endsWith(':'));
  if (above.length) return above[0];
  for (let before = at - 1; !levels[at] && before >= Math.max(0, at - FAR) && !levels[before]; before--) {
    const text = blocks[before];
    // '$5' behind 'Students:' is a row of a list, and its label opens nothing.
    if (text.endsWith(':') && text.split(' ').length > 2) return text.split('\n').at(-1);
  }
  return '';
}

/** Such a small heading belongs to what stands above it. */
const IS_SMALL_PRINT = /^(?:(?:the |offer |promotion )?(?:terms|details|conditions|fine print|restrictions|disclaimers?|legal|dates|important)\b.{0,30})$/i;
/** The short pieces of text around an offer up to the next heading. Small print often stands a few lines below. */
function farFrom({ blocks, levels }, at) {
  let from = at;
  let to = at + 1;
  // What is a heading itself belongs to nothing above it.
  while (!levels[at] && from > 0 && at - from < FAR && !levels[from - 1]) from--;
  while (to < blocks.length && to - at <= 2 * FAR && (!levels[to] || IS_SMALL_PRINT.test(blocks[to]))) to++;
  return blocks.slice(from, to).filter((text, index) => from + index !== at && text.length <= 600).flatMap((text) => text.split(/(?<=[.!])\s+|\n/));
}

/** '60 & over' is an age, but not below '25-59: 10% off'. There it is how many pieces somebody buys. */
const IS_BARE_AGE = /^\d\d ?(?:\+|(?:and|&) (?:over|up|older|better)\b)/i;
const IS_AMOUNT = /^\d+ ?(?:[-–—]|to) ?\d+\b(?! ?(?:years?|yrs?)\b).*\d ?%/;
/** What is counted or sent is no age either: '60 and over: 15% off per case'. */
const IS_COUNTED = /\b(?:buy|per|each|cases?|pieces?|units?|qty|quantity|bulk|dozen|packs?|shipping|delivery)\b/i;
const isAmount = ({ blocks }, said, at) => IS_BARE_AGE.test(said) && (IS_COUNTED.test(said) || blocks.slice(Math.max(0, at - 3), at + 4).some((text) => text.split('\n').some((line) => IS_AMOUNT.test(line.trim()))));

/** 'The senior rate ended in 2024' says nothing about the offer for veterans beside it. */
const isOfOthers = (text, groups) => {
  if (!groups.length) return false;
  const { shape, groups: named } = shapeOf(text);
  // 'Our sale for everyone ended December 31.' But 'This offer has ended for everyone' is about the one beside it.
  if (!named.length) return /O/.test(shape) && !/^(?:sorry|unfortunately|please note|note)?[,:]? ?(?:this|that|these|those|it|they|the W|the (?:offer|discount|deal|program|price|rate)s?|offers?|W)\b/.test(shape);
  return !named.some((group) => groups.includes(group));
};

/**
 * True when something around a sentence says that it is not so, or not any more.
 * @param {import('./html.mjs').Seen} seen
 * @param {{ said: string, block: number, before: string, after: string[] }} place  Where it stands, with its neighbours.
 * @param {string} [today]
 * @param {string[]} [groups]  For whom it is.
 */
export function isTakenBack(seen, { said, block, before, after }, today, groups = []) {
  const isBack = (text) => takesBack(text, today) && !isOfOthers(text, groups);
  if (isAmount(seen, said, block) || headsAbove(seen, block).some((text) => isBadHead(text, today)) || isBadOpening(openingOf(seen, block, said), today)) return true;
  return after.some(isBack) || isBack(before) || farFrom(seen, block).some((text) => IS_OF_ALL.test(text) && isBack(text));
}

const NONE = /\b(?:(?:do|does|did|can|could|are|is) ?(?:not|n't)|cannot|can't|no longer|never|unable to|not able to)\b.{0,40}?\b(?:offer|have|provide|give|extend|accept|available)|\bthere (?:is|are) (?:currently |not )?(?:no|any|a)\b|\bno such\b|\bno (?:[a-z]+ )?(?:discounts?|offers?)\b/;
/** With one of these, only a part of it is not meant: 'We do not offer student discounts on gift cards'. */
const IN_PART = /\b(?:on|combin\w*|stack\w*|together|other|additional|already|valid|apply|applied|for|if|unless|except|until|retroactive\w*|multiple|both|more than|with)\b/;

/**
 * Of whom a page says that there is no lower price for them: letters of a shape, where G is a group. An empty list
 * means that it says so of nobody.
 * @param {{ shape: string, groups: string[] }[]} shapes  Of the sentences that name a group or a discount.
 */
export function groupsWithout(shapes) {
  return shapes.flatMap(({ shape, groups }) => (groups.length && NONE.test(shape) && /W|\boffers?\b|\bdeals?\b|\bpricing\b/.test(shape.replace(/\boffer (?=an?|any|G|W)/, '')) && !/[CPF]/.test(shape) && !IN_PART.test(shape) ? groups : []));
}

/** True when a page with a discount in its heading says that there is none: 'We do not offer one at this time.' */
export const hasNone = (sentences) => sentences.some((text) => {
  const low = text.toLowerCase().replace(/’/g, "'");
  return IS_STAMP.test(low) || (IS_ABOUT_IT.test(low) && IS_OVER.test(low)) || /\b(?:at this time|sorry|unfortunately|coming soon|unavailable|not available)\b/.test(low) ||
    (NONE.test(low) && !/\b(?:combin\w*|stack\w*|other|additional|gift|share|transfer)\b/.test(low));
});
