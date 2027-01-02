import { MOST } from './answer.mjs';
import { isNoLess, pricesIn } from './compare.mjs';
import { dayIn, timeOf } from './dates.mjs';
import { isDoubtful } from './doubt.mjs';
import { groupsIn, isCheaperThing, isOfPrices } from './lists.mjs';
import { headsAbove, isBadHead } from './neighbours.mjs';
import { partsOf } from './names.mjs';
import { isSavingInNumbers } from './ownplace.mjs';
import { isAgainst, offerIn, sentencesIn, shapeOf } from './sentences.mjs';
import { isToAll } from './shape.mjs';

/**
 * Offers that only two pieces of text say together. Many pages name the group in the heading and the saving below it:
 * 'Student discount' and 'Get 15% off when you verify with UNiDAYS'. Others name the price first and who may have it
 * behind it: '$14.95 a month' and 'You qualify if someone in your home receives SNAP'.
 *
 * One piece alone proves nothing: below 'Student discount' there can be a sale for everybody. So the saving counts only
 * when somebody has to prove who they are for it, or when it is taken off the regular price. Both pieces are shown, in
 * the page's own words.
 *
 * @typedef {{ said: string, block: number, shape: string, groups: string[] }} Piece  One sentence and where it stands.
 */

/** So many sentences of a page are looked at. */
const MOST_PIECES = 600;
const LONGEST = 220;
const MOST_UNITS = 40;

/** Firms that only look at the papers of somebody for a shop. */
const FIRMS = 'sheer ?id|unidays|id\\.me|student ?beans|govx|wesalute|verifypass|vetcheck';
const PAPERS = '(?:staff|faculty|school|student|college|university|academic|work|military|government|teacher|department|employee|badge|valid|current|photo|va|service|hospital|senior|state) ';
/** What shows that not everybody can have it. To verify an e-mail address or a phone number proves nothing. */
export const PROVES = new RegExp([
  `\\b(?:${FIRMS})\\b`, `\\b${PAPERS}(?:[a-z]+ )?(?:ids?|identification|cards?|e-?mails?|badges?)\\b`, '\\b(?:with|show|present|bring|flash) (?:(?:an?|your|their) )?(?:ids?|identification|badges?)\\b', '\\byour badge\\b', '\\.edu\\b', '\\baccredited\\b',
  '\\bproof of (?:enrol?lment|service|age|employment|eligibility|status|income|military|student|teaching|benefits|assistance)', '\\b(?:confirm|verif|prov)\\w* (?:your |their |of )?(?:enrol?lment|service|status|job|employment|eligibility|identity|age|student|military|teach\\w+|income|you (?:are|work|serve))', '\\b(?:verify|get verified|once verified|after verification)\\b(?! (?:your |an? |the )?(?:e-?mail|phone|number|account|address|payment|card))', '\\benrolled (?:in|at) (?:an? )?(?:[a-z]+ ){0,2}(?:school|college|university|program|degree)\\b', '\\bin uniform\\b', '\\byour (?:date of birth|birth ?date|age)\\b'
].join('|'));
/** A saving that is measured by what others pay. 'Regular-priced items' are in every sale. */
const OFF_THE_REGULAR = /\bC (?:(?:of|from|on|than) )?(?:(?:the|our|your) )?(?:regular|normal|standard|full|usual|list|retail|individual)(?! ?-?priced\b) (?:(?!price[ds]? (?:items?|styles?|products?|merchandise))[a-z]+ ){0,2}(?:price|rate|plan|admission|fare|cost|tuition|membership|subscription)\b/;
/** What everybody can have, also below such a heading. */
const FOR_ALL = /\b(?:trials?|newsletters?|inbox|sms|refer\w*|clearance|(?:end of|big|our|summer|winter|spring|fall|holiday|semi-annual|annual|flash|[a-z]+day) sale|sale (?:items?|styles?|prices?|ends?)|black friday|cyber monday|new (?:customers?|members?|subscribers?)|everyone|everybody|all (?:customers|members|guests|visitors|shoppers)|code|no (?:id|proof|verification|documents?|papers?) (?:is |are )?(?:needed|required|necessary))\b|\bfor all[.!]?$/;

/** All sentences of a page in their order, each with its shape. */
export function piecesOf({ blocks }) {
  const pieces = [];
  for (const [block, text] of blocks.entries()) {
    if (pieces.length >= MOST_PIECES) break;
    for (const said of text.length > 2_000 ? [] : sentencesIn(text)) if (said.length <= LONGEST) pieces.push({ said, block });
  }
  return pieces;
}

const IS_PRICE_ALONE = /^(?:(?:from|only|just|now) )?[PC](?: [a-z]+){0,3}[.!]?$/;
/** Headings say it shorter than sentences: 'Healthcare', '55 and up'. */
const ALSO_IN_HEADS = [[/^(?:for )?(?:health ?care|medical)(?: (?:workers?|heroes|community|discount|offer|pricing))?$/i, 'medical'],
  // Questions in the words of who asks: 'I teach fourth grade. Is there anything for me?'
  [/^i teach\b|^i(?:'m| am) (?:an? )?(?:[a-z-]+ )?(?:teacher|educator)\b/i, 'teachers'], [/^i(?:'m| am) (?:in|going to|enrolled in) (?:college|school|grad school|university)\b/i, 'students'], [/^i (?:served|serve|was)\b.{0,20}\b(?:army|navy|air force|marines|military|guard)\b/i, 'military'], [/^i(?:'m| am) (?:on|over|getting) (?:medicaid|snap|ebt|food stamps|disability)\b/i, 'assistance']];
/** 'Senior Day', 'Student Thursdays'. 'Veterans Day' is a holiday. */
const DAY_OF = /^(?:our |weekly |monthly )?(?<who>senior|student|college|teacher|educator|military|hero(?:es)?|first responder|nurse)s?['’]? (?:days?|nights?|hours?|mornings?|matinees?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)(?: (?:discount|special|deal|savings))?$/i;
const WHOSE_DAY = { senior: 'seniors', student: 'students', college: 'students', teacher: 'teachers', educator: 'teachers', military: 'military', 'first responder': 'responders', nurse: 'medical' };
export const groupOfDay = (text) => WHOSE_DAY[DAY_OF.exec(text)?.groups.who.toLowerCase()];

/** 'Gifts for nurses' are bought by others. */
const IS_A_THING_FOR = /^(?:[a-z-]+ ){0,2}(?:gifts?|presents?|jobs|careers|resources|tips|ideas|products|books|gear|supplies|housing|loans|activities) for (?:[a-z]+ )?G/;

/** The groups of a heading, or undefined when it names nobody, or others as well. */
function groupsOfHead(text, today) {
  const { shape, groups } = shapeOf(text);
  const ofDay = groupOfDay(text);
  if (ofDay) return [ofDay];
  if (text.length > 100 || /[XO]/.test(shape) || IS_A_THING_FOR.test(shape) || isBadHead(text, today) || (!text.endsWith('?') && isAgainst(text, shape))) return undefined;
  const all = groups.length ? groups : ALSO_IN_HEADS.filter(([way]) => way.test(text)).map(([, group]) => group);
  return all.length ? [...new Set(all)] : undefined;
}

/** The nearest heading above a piece that names a group. Only a heading that names no people at all may stand between. */
function headFor(seen, block, today, isNearOnly) {
  for (const text of headsAbove({ ...seen, levels: seen.levels.with(block, seen.levels[block] || 9) }, block)) {
    const { shape } = shapeOf(text);
    const groups = groupsOfHead(text, today);
    if (groups) return { text, groups };
    if (/[GXO]/.test(shape) || isBadHead(text, today) || (isNearOnly && !IS_PRICE_ALONE.test(shape))) return undefined;
  }
  // 'You served. We say thanks.' names nobody, and the title of the page does.
  const named = isNearOnly ? [] : partsOf(seen.title).flatMap((text) => (groupsOfHead(text, today) ? [{ text, groups: groupsOfHead(text, today) }] : []));
  return named[0];
}

export const joined = (head, said) => (/[?:!.]$/.test(head) ? `${head} ${said}` : `${head}: ${said}`);
const ended = (said) => (/[.!?:]$/.test(said) ? said : `${said}.`);
/** What may be said of the time it takes to prove something: 'once we have confirmed your job' is no doubt. */
const withoutProof = (text) => text.replace(/,? \b(?:once|when|after|as soon as|if) (?:you(?:'re| are|'ve| have)?|we(?:'ve| have)?|[a-z.]+(?: has)?) (?:verif|confirm|prov|show|sign|log)[a-z]*\b[^,.;:!?]*/i, '').replace(/ with auto ?pay\b/i, '').replace(/,? (?:for )?(?:as long as|while|every (?:year|month)) you(?:'re| are) (?:still )?(?:enrolled|eligible|verified|teaching|serving|in (?:school|college|service|uniform)|on (?:active )?duty)\b/i, '');
/** True when nothing in a sentence that names nobody speaks against it. */
export const isSound = (said, today, names) => {
  const plain = withoutProof(said.replace(/[’‘]/g, "'"));
  const { shape } = shapeOf(plain);
  return !/[?:]$/.test(said) && !isAgainst(plain, shape) && !isDoubtful(shape, plain, names) && !isNoLess(said, shape) && timeOf(said, dayIn(today)) === 'now';
};

/** 'One line is $35 a month instead of $50, and two lines are $60 instead of $90.' */
const IN_PLACE_OF = /^[^GXOCF]*\bP\b(?: [a-z]+){0,3} (?:instead of|rather than|down from) (?:the )?(?:[a-z]+ ){0,2}[PT]\b/;
/** 'The account holder must be 55 or older.' */
const MUST_BE = /\b(?:must|have to|has to|need to) be (?:an? |at least )?(?:[a-z-]+ ){0,3}G/;
/** True when a page says that somebody must be of one of these groups. */
const isOnlyFor = (pieces, groups) => pieces.map(({ said }) => shapeOf(said)).some((one) => MUST_BE.test(one.shape) && one.groups.some((group) => groups.includes(group)));
/** How a sentence that names nobody shows that its price is lower than another one. */
function lowerIn(seen, { said, block }, { plans = [] }) {
  const { shape } = shapeOf(said);
  // 'All Digital Access is $4 every 4 weeks', while the same costs $16 elsewhere on this site.
  const isLess = /P/.test(shape) && isOfPrices(seen, block) && isCheaperThing(said, pricesIn(said), plans);
  const isInPlace = IN_PLACE_OF.test(shape);
  return { isLess, isInPlace, isLower: !seen.levels[block] && (isInPlace || (!/T/.test(shape) && (isLess || /[CF]/.test(shape)))) };
}
/** So many sentences behind a saving, up to the next heading, can ask for the paper that it needs. */
const ASKS_LATE = 4;
/** True when what stands behind a saving in its part of the page asks for a proof: 'Bring your student ID on the day you move in.' */
function isAskedBehind(seen, pieces, at) {
  const { block } = pieces[at];
  const end = seen.levels.findIndex((level, to) => to > block && level > 0);
  return pieces.slice(at + 1, at + 1 + ASKS_LATE).some((one) => (end < 0 || one.block < end) && PROVES.test(one.said.toLowerCase()) && !/[CPFXO]/.test(shapeOf(one.said).shape));
}

/** 'Student discount' and 'Get 15% off when you verify with UNiDAYS.' */
function belowHead(seen, pieces, at, about) {
  const { today, names } = about;
  const { said, block } = pieces[at];
  const { shape } = shapeOf(said);
  const low = said.toLowerCase().replace(/[’‘]/g, "'");
  const { isLess, isInPlace, isLower } = lowerIn(seen, pieces[at], about);
  if (!isLower || /[GX]/.test(shape) || isToAll(said) || FOR_ALL.test(low)) return [];
  // 'Get 15% off any order. Sign in with your school e-mail to get it.'
  const isProof = PROVES.test(low) || isAskedBehind(seen, pieces, at);
  if (!isProof && !isLess && !isInPlace && !OFF_THE_REGULAR.test(shape)) return [];
  const head = headFor(seen, block, today, !isProof);
  if (!isProof && isInPlace && !isOnlyFor(pieces, head?.groups ?? [])) return [];
  return head && isSound(said, today, names) ? [{ groups: head.groups, said: joined(head.text, said), place: { said, block } }] : [];
}

/** How a page says who may have what stands beside it. */
const WHO_MAY = new RegExp([
  '\\bmust be (?:an? |at least )?(?:[a-z-]+ ){0,3}G', '\\b(?:available|open|offered|limited|reserved|only|exclusively)(?: (?:only|exclusively|just))? (?:to|for) (?:[a-zO-]+ ){0,6}?G', '\\b(?:you(?:\'ll)?|your (?:household|home|family)) (?:may |can |also )?(?:qualify|(?:are|is) eligible) if\\b.*G', '^to (?:qualify|be eligible),? .*G', '^(?:if|when) you(?:r [a-z]+)? .*G.* you (?:may |can )?(?:qualify|(?:are|\'re) eligible)'
].join('|'));
/** 'You may qualify if you take part in' and the list below it: 'SNAP', 'Medicaid'. */
const OPENS_WHO = /\b(?:qualif(?:y|ies)|eligible|approved|apply|sign up|enrol?l)\b.*\b(?:if|participat\w*|take part|receiv\w*|enrolled|one of|following|programs?)\b/i;
function whoOfList(seen, { said, block }) {
  const row = seen.rows[block + 1];
  // 'Do I qualify?' above 'You do if someone in your home receives one of these:'.
  const [asked = ''] = headsAbove(seen, block).slice(0, 1).filter((text) => text.endsWith('?'));
  if (!row || seen.rows[block]?.list === row.list || !OPENS_WHO.test(`${asked} ${said}`) || /\b(?:not|no|never)\b|n['’]t\b/i.test(said)) return undefined;
  const items = [];
  for (let to = block + 1; seen.rows[to]?.list === row.list && items.length < 4; to++) {
    const { shape, groups } = shapeOf(seen.blocks[to]);
    if (groups.length && seen.blocks[to].length < 60 && !/[XOCPFNWT]/.test(shape)) items.push({ text: seen.blocks[to], groups });
  }
  const groups = [...new Set(items.flatMap((item) => item.groups))];
  return groups.length ? { groups, said: `${said.replace(/[:.]$/, '')}: ${items.map(({ text }) => text).join(', ')}` } : undefined;
}
/** 'Who qualifies' above 'Your household does if anyone in it is on SNAP.' */
const IS_WHO_HEAD = /^(?:who (?:qualifies|(?:can|may) (?:get|have|join|apply|sign up|qualify)|is (?:eligible|it for))|eligibility|(?:do|am|are|can) (?:i|you) (?:qualif|eligib|get|join))/i;
const ANSWERS_WHO = /^(?:you|your (?:household|family|home)|anyone|people|homes|families) (?:do(?:es)?|qualif(?:y|ies)|can|may|are|is) (?:if|when)\b[^CPFNTXW]*G/;
const isWho = ({ said }, today) => {
  const { shape } = shapeOf(said);
  return WHO_MAY.test(shape) && !/[CPFNTX]/.test(shape) && !isAgainst(said, shape) && !/[?:]$/.test(said) && timeOf(said, dayIn(today)) === 'now';
};
/** Where somebody lives is for those people alone, and costs them what it costs. */
export const IS_HOME = /\b(?:apartments?|rents?|rentals?|(?<!\bstorage )units?|homes?(?! (?:internet|delivery|phone|pay|gets?|customers?)\b)|residences?|bedrooms?|studios?|leas\w+|floor ?plans?|villas?|condos?|communit(?:y|ies)|dorms?)\b/i;

/** Who may have what a piece names, as the next sentences say it, or the part right below it with a heading like 'Who qualifies'. */
function whoBehind(seen, pieces, at, today) {
  const piece = pieces[at];
  const isNear = (one) => one && one.block >= piece.block && !(seen.levels[one.block] && one.block !== piece.block);
  const behind = pieces.slice(at + 1, at + 4);
  const listed = behind.map((one) => whoOfList(seen, one)).find(Boolean);
  const said = listed ?? behind.find((one, far) => isNear(one) && (!far || isNear(pieces[at + 1])) && isWho(one, today));
  if (said) return said;
  const next = behind.find((one) => one.block > piece.block);
  const answer = next && seen.levels[next.block] && IS_WHO_HEAD.test(next.said) ? pieces[pieces.indexOf(next) + 1] : undefined;
  if (!answer || seen.levels[answer.block]) return undefined;
  const { shape } = shapeOf(answer.said);
  return ANSWERS_WHO.test(shape) && !isAgainst(answer.said, shape) ? answer : undefined;
}

/** '$14.95 a month' and 'You qualify if someone in your home receives SNAP.' */
function besideWho(seen, pieces, at, { today, names }) {
  const piece = pieces[at];
  const { shape } = shapeOf(piece.said);
  if (!/[CP]/.test(shape) || /[GXOTN]/.test(shape) || (/F/.test(shape) && !/C.*F/.test(shape)) || isToAll(piece.said) || FOR_ALL.test(piece.said.toLowerCase())) return [];
  const who = whoBehind(seen, pieces, at, today);
  if (!who || !isSound(piece.said, today, names)) return [];
  const { groups } = who.groups ? who : shapeOf(who.said);
  const [near = '', above = ''] = headsAbove({ ...seen, levels: seen.levels.with(piece.block, seen.levels[piece.block] || 9) }, piece.block);
  const heads = [near, above].filter((text) => text && text.length <= 80);
  // A price alone must be that of a plan with the group in its name, or be meant for people with little money.
  const isOfPlan = heads.some((text) => groupsIn(text, names)?.some((group) => groups.includes(group)));
  if (!/C/.test(shape) && ((!isOfPlan && !groups.includes('assistance')) || IS_HOME.test(`${piece.said} ${heads.join(' ')}`))) return [];
  const head = heads.find((text) => !isBadHead(text, today) && !text.endsWith('?'));
  const said = `${head ? joined(head, piece.said) : piece.said}`;
  return [{ groups: [...new Set(groups)], said: `${ended(said)} ${who.said}`, place: { said: piece.said, block: piece.block } }];
}

/** 'Same goes for anybody who has worn the uniform.' */
const SAME_GOES = /^(?:and )?(?:the )?same (?:goes|is true|applies|deal|discount|price|rate|offer|saving|savings|thing)(?: is good| is true| applies| goes)?(?: too| also)? (?:for|to) (?:[a-z]+ )?G[^CPFNT]*$/;
const THE_SAME = /^(?:(?:and|so do|our) )?(?:[a-z]+ )?G.* (?:get|gets|receive|receives|enjoy|qualify for|(?:are|is) eligible for) the same (?:savings?|discounts?|deals?|offers?|rates?|prices?|benefits?|perks?)(?: too| as well)?[.!]?$/;
/** 'Police and EMS get 40% off voice lines.' and 'Nurses and doctors get the same savings.' */
function likeBefore(pieces, at, { today, names }) {
  const { said, block } = pieces[at];
  const { shape, groups } = shapeOf(said);
  const before = pieces[at - 1];
  if (!before || !(THE_SAME.test(shape) || SAME_GOES.test(shape)) || /[XO]/.test(shape) || before.block < block - 1) return [];
  const offer = offerIn(before.said, today, names);
  return offer && !offer.plain.length && /C|P.*[PT]/.test(shapeOf(before.said).shape) ? [{ groups: [...new Set(groups)], said: `${before.said} ${said}`, place: { said, block } }] : [];
}

/** 'The application fee is $30.' and 'It is waived for service members and veterans.' */
const IT_IS_WAIVED = /^(?:it|this|that|this fee|the fee)(?: is|'s| will be| can be) waived for (?:[a-z-]+ ){0,3}G/;
function waivedBehind(pieces, at, { today, names }) {
  const { said, block } = pieces[at];
  const { shape, groups } = shapeOf(said);
  const before = pieces[at - 1];
  if (!before || before.block !== block || !(IT_IS_WAIVED.test(shape) || /^C for (?:[a-z-]+ ){0,3}G/.test(shape) && /^(?:this|the|that) fee/i.test(said)) || /[XO]/.test(shape)) return [];
  const isFee = /\b(?:fees?|charges?|costs?|deposit)\b/i.test(before.said) && !isBadHead(before.said, today) && !/[?:]$/.test(before.said);
  return isFee && isSound(said, today, names) ? [{ groups: [...new Set(groups)], said: `${before.said} ${said}`, place: { said, block } }] : [];
}

const OPENS = /^(?:these|the following|all of these)\b[^:]*:$|\b(?:for|to)(?: (?:the following|these|our|all|any)(?: [a-z]+)?)?:$/;
/** 'Educators' and below it 'The same 15%, whatever grade you teach.' */
const THE_SAME_CUT = /^(?:get |enjoy |save )?the same N(?: off)?/;
/**
 * Groups side by side, each below its own small heading and each with its own saving: 'Student', 'Half off any plan',
 * 'Medical', '30% off any plan'. What stands there belongs to that group, since a sale for all would stand there once.
 */
function sideBySide(seen, pieces, { today, names }) {
  const units = [];
  let parents = [];
  for (const [block, text] of seen.blocks.entries()) {
    if (units.length === MOST_UNITS) break;
    const level = seen.levels[block];
    if (level) parents = [...parents.filter((one) => one.level < level), { level, block }];
    const [line] = level ? [text] : text.split('\n');
    // A card with two pieces of text: 'SENIORS 65+ AND VETERANS' and '10% off any repair'.
    const isCard = !level && line === text && !seen.rows[block] && !seen.levels[block + 1] && !seen.rows[block + 1];
    if (!level && ((line === text && !isCard) || line.length > 60 || /[.!?:]$/.test(line))) continue;
    const groups = groupsOfHead(line, today);
    if (groups) units.push({ head: line, groups, isLine: !level && !isCard, isCard, block, parent: parents.findLast((one) => one.block < block)?.block ?? -1 });
  }
  const isOffer = (unit, said) => /P/.test(shapeOf(said).shape) && Boolean(offerIn(said, today, names)?.groups.some((group) => unit.groups.includes(group)));
  const all = units.map((unit) => {
    const next = seen.levels.findIndex((level, at) => at > unit.block && level > 0);
    const body = pieces.filter(({ said, block }) => (unit.isLine ? block === unit.block && said !== unit.head : unit.isCard ? block === unit.block + 1 : block > unit.block && (next < 0 || block < next)));
    return { ...unit, body, savings: body.filter(({ said }) => (/C/.test(shapeOf(said).shape) && isSavingInNumbers(said)) || THE_SAME_CUT.test(shapeOf(said).shape)) };
  });
  // 'Student rush' with '$15 with a student ID' beside it is one of them as well.
  const filled = all.filter(({ savings }) => savings.length);
  return filled.flatMap((unit) => {
    const isBeside = all.filter((one) => one.savings.length || one.body.some(({ said }) => isOffer(one, said))).some((one) => one.parent === unit.parent && one.isLine === unit.isLine && one.isCard === unit.isCard && !one.groups.some((group) => unit.groups.includes(group)));
    const { said, block } = unit.savings.find((one) => !/[GXOTN]/.test(shapeOf(one.said).shape.replace(THE_SAME_CUT, 'C')) && !isToAll(one.said) && !FOR_ALL.test(one.said.toLowerCase()) && isSound(one.said, today, names)) ?? {};
    return isBeside && said ? [{ groups: unit.groups, said: joined(unit.head, said), place: { said, block } }] : [];
  });
}

const IS_CHEAPER = /C|\bP\b.*\b(?:instead of|down from|rather than|regular(?:ly)?|normally|usually) (?:the )?(?:[a-z]+ )?[PT]/;
/** 'These riders pay $1.10 instead of $2.25:' and the rows below it: 'Adults 65 and older'. */
function inOpenedList(seen, pieces, at, { today, names }) {
  const { said, block } = pieces[at];
  const { shape } = shapeOf(said);
  const plain = said.replace(/:$/, '').replace(/ instead of [^:]*$/i, '');
  if (!OPENS.test(shape) || !IS_CHEAPER.test(shape) || /[GXO]/.test(shape) || !isSound(plain, today, names)) return [];
  const list = seen.rows[block + 1]?.list;
  const rows = [];
  for (let to = block + 1; list && seen.rows[to]?.list === list && rows.length < 20; to++) rows.push(to);
  return rows.flatMap((to) => {
    const { shape: row, groups } = shapeOf(seen.blocks[to]);
    return groups.length && !/[XOCPFNWT]/.test(row) && !isAgainst(seen.blocks[to], row) ? [{ groups: [...new Set(groups)], said: `${said} ${seen.blocks[to]}`, place: { said: plain, block } }] : [];
  });
}

/** 'Bags that fly free', 'Who gets in free', 'Free admission:'. 'Free guides' are for everybody who can use them. */
const IS_FREE_LIST = /^[^GXOCPWNT]*\b(?:fly|flies|rides?|enters?|gets? in|(?:is|are) admitted|travels?|goes?|comes? in|visits?|parks?|swims?|skates?|skis?|plays?) F[:?]?$|^(?:always )?F(?: (?:admission|entry|entrance|rides?|fares?|tickets?|checked bags?|bags?))?(?: for)?:?$/;
/** 'Veterans with ID', 'Up to five checked bags for active-duty military'. */
const WHO_IN_ROW = /^(?:(?:[a-z0-9-]+ ){1,6}for (?:[a-z-]+ )?)?G\b[^GXOCPFWNT?]*(?:G[^GXOCPFWNT?]*)*$/;
/** The rows below such a line that name a group. */
function freeRows(seen, pieces, at, { today }) {
  const { said, block } = pieces[at];
  const list = seen.rows[block + 1]?.list;
  if (!list || seen.rows[block]?.list === list || !IS_FREE_LIST.test(shapeOf(said).shape) || /\b(?:not|never|no longer|nobody)\b|n['’]t\b/i.test(said) || isBadHead(said, today)) return [];
  const rows = [];
  for (let to = block + 1; seen.rows[to]?.list === list && rows.length < 20; to++) rows.push(seen.blocks[to]);
  return rows.flatMap((row) => {
    const { shape, groups } = shapeOf(row);
    // Below 'Free', 'Guides for teachers' are things, and only what flies free has somebody it flies for.
    const isFine = WHO_IN_ROW.test(shape) && (/^G/.test(shape) || !/^(?:always )?f(?:ree)?\b/i.test(said)) && !isAgainst(row, shape) && timeOf(row, dayIn(today)) === 'now';
    return isFine ? [{ groups: [...new Set(groups)], said: joined(said, row), place: { said, block } }] : [];
  });
}

const MAY_BE_ONE = /[$€£%]|free|half|waive|\bsame\b/i;
/**
 * The offers that a heading and a sentence, or two sentences, say together.
 * @param {import('./html.mjs').Seen} seen
 * @param {{ names: string[], today?: string }} about
 * @returns {(import('./sentences.mjs').Offer & { place: object })[]}
 */
export function offersTogether(seen, about) {
  const pieces = piecesOf(seen);
  return [...sideBySide(seen, pieces, about), ...pieces.flatMap((piece, at) => (MAY_BE_ONE.test(piece.said) ? [
    ...belowHead(seen, pieces, at, about), ...besideWho(seen, pieces, at, about), ...likeBefore(pieces, at, about), ...waivedBehind(pieces, at, about), ...inOpenedList(seen, pieces, at, about), ...freeRows(seen, pieces, at, about)
  ] : []))].filter(({ said }) => said.length <= MOST.said)
    .map((offer) => ({ ...offer, plain: [], isSettled: true, score: 12 - offer.said.length / 60 }));
}
