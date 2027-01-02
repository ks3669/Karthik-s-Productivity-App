import { MOST } from './answer.mjs';
import { isBadHead } from './neighbours.mjs';
import { isSavingInNumbers } from './ownplace.mjs';
import { isToAll, shapeOf } from './shape.mjs';
import { IS_HOME, isSound, joined, piecesOf } from './together.mjs';

/**
 * Pages of a program with a list of those who may take part. They name the saving once, 'Hometown Heroes members get
 * 15% off', and below it who is meant: 'Who is eligible' with 'Nurses and doctors', 'Police officers' as its rows.
 * Neither of the two says it alone, so both are shown, in the page's own words.
 *
 * Nobody is believed to be meant when the list has everybody in it, or when the saving is a sale for all.
 */

/** 'Who is eligible', 'Who can verify?', 'Eligible professions'. */
const SAYS_WHO = /^(?:who (?:it|this|that|the [a-z]+) (?:is|are) (?:meant )?for\b|who(?:['’]s| is| can| may| qualifies| gets| we| does)\b|who\??$|eligib(?:le|ility)\b|qualif(?:y|ying|ied|ications?)\b|(?:are|do) you (?:eligible|qualif)|(?:you )?(?:can|may) (?:join|qualify|verify|apply|sign up|enrol?l|get (?:it|this)|be approved|(?:shop|buy|save) here)\b|available (?:to|for)\b|open to\b|.{0,60}\b(?:is|are) (?:available|open|offered) to:?$|.{0,60}\b(?:eligible|following|these) (?:groups|professions|people|members|customers|communities)\b.{0,30}$)/i;
/** For work, for a prize or for a loan, somebody is eligible as well. */
const IS_OTHER_MATTER = /\b(?:scholarships?|grants?|jobs?|careers?|positions?|contests?|sweepstakes?|loans?|awards?|volunteer (?:programs?|opportunit\w+|positions?)|interns?|not|no longer|never)\b|n['’]t\b/i;
/** What the page calls itself: only on a page about such a program the saving belongs to those in the list. */
const IS_PROGRAM = /\b(?:programs?|discounts?|savings?|hero(?:es)?|pro|professionals?|salutes?|appreciation|perks?|thank[- ]you|plan|club|reduced (?:fares?|rates?|admission)|half fares?|education(?:al)?|educators?|academic|students?|teachers?|military|veterans?|nurses?|health ?care|medical|first responders?|seniors?|low[- ]income|assistance|access|affordab\w+|valor|community|service|those who|verif\w+|rates?|offers?|benefits?)\b/i;
/** What everybody can have. A code that is made for one person only is none of it. */
const FOR_ALL = /\b(?:trials?|newsletters?|refer\w*|clearance|sale|black friday|cyber monday|new (?:customers?|members?|subscribers?)|everyone|everybody|all (?:customers|members|guests|visitors)|first (?:order|purchase)|schools|groups?|teams?|when (?:you|they) (?:buy|spend|order|pay|refer)|(?<!\b(?:single-use|one-time|unique|personal|your|own) )code)\b/i;
const IS_EVERYBODY = /\b(?:everyone|everybody|anyone|anybody|all (?:ages|customers|members|guests|people|others)|general public|families)\b/i;
/** So many pieces of text below such a heading belong to it. */
/** 'Everyone who works in a hospital' are some people, and 'Everyone' alone is not. */
const isForAll = (text) => IS_EVERYBODY.test(text) && (!shapeOf(text).groups.length || /O/.test(shapeOf(text).shape));
const MOST_ROWS = 14;

/** The rows below a heading that says who may have it, up to the next heading. */
function rowsBelow({ blocks, levels, rows }, at) {
  const found = [];
  for (let block = at + 1; block < blocks.length && found.length < MOST_ROWS && !levels[block]; block++) if (rows[block] || found.length === 0) found.push({ block, text: blocks[block], isRow: Boolean(rows[block]) });
  return found.filter(({ isRow }) => isRow);
}

/** What points at the list below it: 'for the guests listed here', 'to the people below', 'You can use it if you are:'. */
const POINTS = /\b(?:below|listed(?: here)?|(?:the|these) following(?: [a-z]+){0,2}|these (?:groups|guests|people|customers|members|heroes|professions))\b[^.;]{0,20}$|\b(?:if|when|as long as) (?:you(?:['’]re| are)|one of)[^.;:]{0,25}:?$|\b(?:for|to)(?: (?:our|all|any))?:$/i;

/** What stands in front of a row: '•', '✓', '(a)', '1.' */
const IS_MARK = /^(?:[^\p{L}\p{N}$€£(]+|\(?(?:[a-h]|\d)[.)] )+/u;
/**
 * The rows that a saving points at, each with who it names: the list right below it, or the small headings up to the
 * next heading as large as the one above it.
 */
function pointedAt({ blocks, levels, rows }, from) {
  // The same list as lines of one piece of text, each with its own mark in front: '✓ Nurses and doctors'.
  const lines = (rows[from + 1] || levels[from + 1] ? '' : blocks[from + 1] ?? '').split('\n');
  if (lines.length > 1 && lines.every((line) => line.length < 90 && !/[.!?]$/.test(line))) return lines.map((line) => ({ text: line.replace(IS_MARK, '').replace(/[;,]$/, ''), block: from + 1 }));
  const own = levels.slice(0, from).findLast((level) => level > 0) ?? 1;
  const end = blocks.findIndex((_, at) => at > from && levels[at] > 0 && levels[at] <= own);
  const found = blocks.slice(0, end < 0 ? undefined : end).slice(from + 1, from + 1 + 3 * MOST_ROWS).map((text, index) => ({ text, block: from + 1 + index }));
  const isListed = Boolean(rows[from + 1]) && !levels[from + 1];
  const last = found.findIndex(({ block }) => (isListed ? !rows[block] || levels[block] > 0 : false));
  return isListed ? found.slice(0, last < 0 ? undefined : last) : found.filter(({ block }) => levels[block] > 0);
}

const isPlainWho = (text) => text.length <= 140 && !/[XCPFNTW?]/.test(shapeOf(text).shape) && !IS_OTHER_MATTER.test(text);
/** 'Law enforcement officers and firefighters qualify for the Hero Plan.' */
const QUALIFIES = /^(?:[a-z-]+ ){0,3}G.* (?:qualif(?:y|ies)|(?:is|are) eligible) for (?:the|our|this) ([^.;:!?]{3,40})[.!]?$/;

/** 'If you save lives for a living, you can buy gear at 40% below retail': who is meant is said in the list. */
const withoutIf = (said) => said.replace(/^on your day, /i, '').replace(/^if you (?!spend|buy|order|refer|pay|sign|join|book)[^,.;:$€£%]{3,80}, you/i, 'You');

/** 'On your day, the $16 wash is only $8.' */
const IS_CHEAPER = /^[^GXOCFNTW]*P [^GXOCFNTW;:.]*\bis (?:only|just) P[^GXOCFNTW]*$|\bP (?:instead of|rather than|down from) [PT]/;
/** What is saved on such a page, without anybody named: 'Members pay no enrollment fee and get 15% off'. */
function savingOf(pieces, seen, { today, names }, isPointed = false) {
  return pieces.filter(({ said, block }) => {
    const { shape } = shapeOf(said);
    return block >= (seen.head?.from ?? 0) && !seen.levels[block] && (/C/.test(shape) && isSavingInNumbers(said) || IS_CHEAPER.test(shape)) && !/[GXTN]/.test(shape) && (!/O/.test(shape) || /^(?:[a-z'-]+ ){1,5}O (?:pay|get|save|receive|enjoy|can)\b/.test(shape) && !IS_EVERYBODY.test(said))
      && (/O/.test(shape) || !isToAll(said)) && !FOR_ALL.test(isPointed ? said.replace(/\b(?:code|(?:any|our|every) sale)\b/gi, '') : said) && !IS_OTHER_MATTER.test(said) && isSound(withoutIf(isPointed ? said.replace(/ for:$/, '') : said), today, names);
  });
}

/** 'Get internet for $14.95 a month, if someone in your home participates in one of these programs:' */
const FOR_THOSE_WITH = /\b(?:if|when) (?:you|someone|somebody|anyone|a member|any member)\b[^.;:]{0,40}\b(?:participates?|receives?|gets?|qualif(?:y|ies)|enrolled|is on|are on|uses?)\b[^.;:]{0,30}\b(?:these|the following)(?: [a-z]+){0,2}:?$/i;
/** What is given by the program itself: 'It costs nothing.' */
const IS_A_GIFT = /^(?:it|this|(?:the|your|every|each) (?:[a-z-]+ ){0,3}(?:license|plan|membership|account|version|access|pass|subscription|edition))(?: is|'s| comes)?(?: [a-z]+)? F\b/;
const IS_A_LICENSE = /\b(?:academic|education(?:al)?|student|teacher|classroom|community|nonprofit|military|veteran|hero|access)\b.*\b(?:licen[sc]es?|plans?|memberships?|accounts?|versions?|editions?|access|pass(?:es)?|programs?)\b/i;

/**
 * The offers of a page about a program with a list of those who may take part.
 * @param {import('./html.mjs').Seen} seen
 * @param {{ names: string[], today?: string }} about
 * @returns {(import('./sentences.mjs').Offer & { place: object })[]}
 */
export function offersOfProgram(seen, about) {
  const heading = seen.head ? seen.blocks.slice(seen.head.from, seen.head.to).join(' ') : '';
  const pieces = piecesOf(seen);
  const savings = savingOf(pieces, seen, about);
  // 'The academic license is the complete version. It costs nothing.' above 'Eligible:' and the list.
  const gifts = pieces.filter(({ said, block }) => !seen.levels[block] && IS_A_GIFT.test(shapeOf(said).shape) && !/[GXOTNPCW]/.test(shapeOf(said).shape) && !FOR_ALL.test(said) && !IS_OTHER_MATTER.test(said) && isSound(said, about.today, about.names));
  const savingFor = (block) => savings.findLast((one) => one.block < block) ?? (IS_A_LICENSE.test(heading) ? gifts.findLast((one) => one.block < block) : undefined);
  // 'Approved homes pay $9.95 a month.' is a lower price when only people with little money can have it.
  const prices = pieces.filter(({ said, block }) => !seen.levels[block] && /^(?:(?:approved|eligible|qualif(?:ied|ying)|verified) O )?[^GXOTNFCW]*P[^GXOTNFCW]*$/.test(shapeOf(said).shape) && !IS_HOME.test(`${said} ${heading}`) && !IS_OTHER_MATTER.test(said) && isSound(said, about.today, about.names));
  const priceFor = (block) => prices.findLast((one) => one.block < block);
  const offerOf = (said, who, place) => (said.length <= MOST.said ? [{ groups: [...new Set(shapeOf(who).groups)], said, plain: [], isSettled: true, score: 20 - said.length / 60, place }] : []);
  const isOfProgram = [heading, seen.title].some((text) => IS_PROGRAM.test(text));
  const inLists = !isOfProgram ? [] : seen.blocks.flatMap((text, at) => {
    if (text.length > 120 || !SAYS_WHO.test(text) || IS_OTHER_MATTER.test(text) || isBadHead(text, about.today)) return [];
    const rows = rowsBelow(seen, at);
    if (rows.some((row) => isForAll(row.text))) return [];
    const { shape } = shapeOf(text);
    // 'Who can pay the reduced fare?' names the lower price itself.
    const isSaid = /[CW]/.test(shape) && !/[GXOPTN]/.test(shape) && !FOR_ALL.test(text);
    const forSome = isSaid ? undefined : savingFor(at);
    return rows.filter((row) => isPlainWho(row.text) && shapeOf(row.text).groups.length).flatMap((row) => {
      const saving = forSome ?? (!isSaid && shapeOf(row.text).groups.every((group) => group === 'assistance') ? priceFor(at) : undefined);
      return !isSaid && !saving ? [] : offerOf(`${saving ? `${ended(saving.said)} ` : ''}${joined(text, row.text)}`, row.text, saving ? { said: saving.said, block: saving.block } : { said: row.text, block: row.block });
    });
  });
  const inSentences = pieces.flatMap(({ said, block }) => {
    const [, name] = QUALIFIES.exec(shapeOf(said).shape) ?? [];
    const saving = name && heading.toLowerCase().includes(name.trim()) && isPlainWho(said) ? savingFor(block) : undefined;
    return saving ? offerOf(`${ended(saving.said)} ${said}`, said, { said: saving.said, block: saving.block }) : [];
  });
  const pointed = savingOf(pieces, seen, about, true).flatMap((saving) => {
    const at = pieces.indexOf(saving);
    // The saving itself points at them, or the sentence behind it.
    const next = pieces[at + 1]?.block === saving.block ? pieces[at + 1] : undefined;
    // A list of nothing but groups right below a saving needs no words that point at it.
    const pointer = [saving, next].find((one) => one && POINTS.test(one.said.replace(/[.!]$/, '')) && !IS_OTHER_MATTER.test(one.said));
    const listed = seen.rows[saving.block + 1] && !seen.rows[saving.block] ? pointedAt(seen, saving.block) : [];
    const isOfGroups = isOfProgram && !next && listed.length > 1 && listed.every(({ text }) => isPlainWho(text) && shapeOf(text).groups.length) && new Set(listed.flatMap(({ text }) => shapeOf(text).groups)).size > 1;
    const rows = pointer ? pointedAt(seen, saving.block) : isOfGroups ? listed : [];
    if (rows.some(({ text }) => isForAll(text))) return [];
    return rows.filter(({ text }) => isPlainWho(text) && shapeOf(text).groups.length)
      .flatMap(({ text }) => offerOf(`${!pointer || pointer === saving ? saving.said : `${ended(saving.said)} ${pointer.said}`} ${text}`, text, { said: saving.said, block: saving.block }));
  });
  // A price is a lower one when only those who get help with money can have it.
  const withAid = pieces.filter(({ said, block }) => FOR_THOSE_WITH.test(said) && /^[^GXTNFCW]*P[^GXTNFCW]*$/.test(shapeOf(said).shape) && !seen.levels[block] && !IS_OTHER_MATTER.test(said) && isSound(said.replace(FOR_THOSE_WITH, '').replace(/[, ]+$/, ''), about.today, about.names)).flatMap(({ said, block }) => {
    const rows = pointedAt(seen, block);
    const named = rows.filter(({ text }) => isPlainWho(text) && shapeOf(text).groups.length);
    return named.length && !rows.some(({ text }) => isForAll(text)) && named.every(({ text }) => shapeOf(text).groups.every((group) => group === 'assistance')) ? offerOf(`${said} ${named[0].text}`, named[0].text, { said, block }) : [];
  });
  return [...inLists, ...inSentences, ...pointed, ...withAid];
}

const ended = (said) => (/[.!?:]$/.test(said) ? said : `${said}.`);
