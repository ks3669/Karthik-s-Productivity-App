import { MOST } from './answer.mjs';
import { dayIn, timeOf } from './dates.mjs';
import { besideRows, entriesOf, groupsIn, IS_NO_MEASURE, isOfPrices } from './lists.mjs';
import { isAgainst, sentencesIn, shapeOf } from './sentences.mjs';
import { PROVES } from './together.mjs';

/**
 * Plans with a name of their own that only some people can have: 'Community' at $68 beside 'Standard' at $84, and below
 * them 'The Community membership is open to students, nurses and veterans.' The name alone tells nothing. So such a plan
 * counts only when it is cheaper than the plans beside it, and when a sentence says who may have it.
 */

/** 'It is open to students', 'For students and teachers only'. */
const ONLY_FOR = /\b(?:open|available|reserved|offered|limited|exclusive|only|exclusively|just)(?: (?:only|exclusively))? (?:to|for) (?:[a-z-]+ ){0,4}G|\b(?:for|to) (?:[a-z-]+ ){0,2}G.* only[.!]?$|\bmust be (?:an? )?(?:[a-z-]+ ){0,2}G|^(?:every benefit|everything|all the (?:benefits|perks|features)|the same|the full)\b.* for (?:[a-z-]+ ){0,2}G/;
/** 'All Digital for college students and the people who teach them. A school e-mail address is required.' */
const ALL_FOR_THEM = /^(?:[a-z-]+ ){1,4}for (?:[a-z-]+ ){0,2}G(?:(?:, (?:and )?| and | or )(?:the )?G(?: them)?)*[.!]?$/;
/** In the card of a plan with such a name, 'For nurses and doctors.' is enough. */
const FOR_THEM = /^(?:for|a thank[- ]you to) (?:[a-z-]+ ){0,2}G(?:[^a-z]*G)*(?:,? (?:with|who) [^.;:!?]{3,60})?[.!]?$/;
const IS_FOR_SOME = /\b(?:hero(?:es)?|community|service|access|honou?r|valor|campus|classroom|schools?|academic|education|scholar|reduced|discount(?:ed)?|lift|for all|appreciation|salute|thank|assist\w*|neighbou?r)\b/i;
/** What praises a plan shuts nobody out: 'Perfect for students'. */
const IS_PRAISE = /\b(?:perfect|great|ideal|best|good|popular|designed|made|built|suited|recommended|favou?rite|loved|helps?)\b/i;
/** So many plans of a page are looked at. */
const MOST_PLANS = 30;
/** So many pieces of text behind the price belong to the same card. */
const NEAR = 3;

const isWho = (said, way, today) => {
  const { shape } = shapeOf(said);
  return way.test(shape) && !/[XOCPFNT?]/.test(shape) && !IS_PRAISE.test(said) && !isAgainst(said, shape) && timeOf(said, dayIn(today)) === 'now';
};

/** What the card of a plan says behind the price, up to the next heading. */
function behindPrice({ blocks, levels, rows }, { last }) {
  // '$4 a month. For students.' has both in one piece of text.
  const found = levels[last] || rows[last] ? [] : sentencesIn(blocks[last]).slice(1);
  for (let block = last + 1; block < blocks.length && block <= last + NEAR && !levels[block]; block++) found.push(...sentencesIn(blocks[block]));
  return found;
}

/** The sentences that name a plan, and the one behind it when that says 'It is'. */
function sentencesAbout(name, sentences) {
  const isAbout = new RegExp(`^(?:the |our |an? )?${name.replace(/[^\p{L}\p{N} ]/gu, '.')}(?: (?:plan|pass|membership|rate|fare|ticket|subscription|tier))?\\b`, 'i');
  return sentences.flatMap((said, at) => {
    if (!isAbout.test(said)) return [];
    return [said, ...(/^(?:it|this (?:plan|pass|membership|rate))(?: is|['’]s)\b/i.test(sentences[at + 1] ?? '') ? [sentences[at + 1]] : [])];
  });
}

/**
 * The offers of plans with a name of their own.
 * @param {import('./html.mjs').Seen} seen
 * @param {{ names: string[], today?: string }} about
 * @returns {(import('./sentences.mjs').Offer & { place: object })[]}
 */
export function offersOfNamed(seen, { names, today }) {
  const all = entriesOf(seen);
  const plans = all.filter(({ label, cells, who }) => !who && cells.length === 1 && label.length > 3 && label.length <= 50 && !shapeOf(label).groups.length && !IS_NO_MEASURE.test(label)).slice(0, MOST_PLANS);
  if (plans.length < 2) return [];
  const sentences = seen.blocks.filter((text) => text.length < 2_000).flatMap(sentencesIn).slice(0, 600);
  return plans.flatMap((plan) => {
    const name = plan.label.replace(/[:*†]+$/, '').trim();
    const behind = behindPrice(seen, plan);
    const isAsked = behind.some((text) => PROVES.test(text.toLowerCase()));
    const ways = [[behind, IS_FOR_SOME.test(name) ? [ONLY_FOR, FOR_THEM, ...(isAsked ? [ALL_FOR_THEM] : [])] : [ONLY_FOR]], [sentencesAbout(name, sentences), [ONLY_FOR]]];
    const who = ways.flatMap(([from, all]) => from.filter((said) => all.some((way) => isWho(said, way, today))))[0];
    const said = who && `${name}: ${plan.cells[0].text.replace(/\.$/, '')}. ${who}`;
    if (!who || said.length > MOST.said || !isOfPrices(seen, plan.block) || groupsIn(name, names) || besideRows(plan, all, names) !== 'less') return [];
    return [{ groups: [...new Set(shapeOf(who).groups)], said, told: who, plain: [], isSettled: true, score: 22 - said.length / 60, place: { said: plan.said, block: plan.block, last: plan.last, isRow: true } }];
  });
}
