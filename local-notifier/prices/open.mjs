import { besideOthers, othersIn, pricesIn } from './compare.mjs';
import { ANY_LETTER, count } from './shape.mjs';

/**
 * One wide rule for all sentences that fit none of the usual ways. People say the same thing in countless ways: 'Ten
 * percent off? For nurses, always.' So here the order of the words counts less, and three things count instead:
 * - the sentence itself has to show that somebody pays less: a cut, or the dearer price of others beside the own one;
 * - the group stands where those stand who get something, and not where somebody is only spoken of;
 * - nothing in it tells of another matter: no news, no work, no sale for everybody, and nothing that is called after them.
 */

/** Words that are never near an offer of today: what somebody did, what was, and who earns or owns what. */
const TELLS = new RegExp(`\\b(?:${[
  'raised|sold|bought|won|wins|spent|owe[sd]?|owing|worked|died|voted|asked|responded|arrested|surveyed|polled|studied|founded|began|hired|recovered|wrote|written|invented|lost|loses?|rose|fell|jumped|climbed',
  '(?:built|made|designed|led|taught|owned|run|trusted|loved|written) by|opened in|paid (?:for|back|[PT])|cost (?:the|them|us|her|him)|hit with|favorite of|popular with|made up|on average|studies show|a new report|(?:used|going|about) to|will be getting|mother says',
  'costume|toy|picture book|novel|memoir|auction|lawsuit|judge|debt|pension|taxpayers?|levy|tax credit|stipend|turnover|replica|surplus|\\d stars|legend|listed in|out of date|read online|searches',
  'some G; |up from|rises|raises?|increases?|higher|(?:the|by the) state (?:pays|decides|sets|covers)'
].join('|')})\\b`);
/** 'Perfect for students', 'gifts for teachers', 'jobs for nurses': they are spoken of, and nothing is given to them. */
const IS_ABOUT = /\b(?:groups?|part(?:y|ies)|class(?:es)?|trays|seats) (?:of|for) [^.;:]*$|\b(?:perfect|great|ideal|best|made|designed|built|popular|suited|suitable|written|tested|(?:approved|recommended)(?= by)|recommended|known|famous|sized|gifts?|presents?|tips|guides?|(?<!\bgood )news|stories|ideas|resources|jobs?|careers?|lessons?|training|housing|apartments?|homes?|shoes|clogs|scrubs|uniforms?|bags?|kits?|planners?|books?|toys?|care|help|support|hospital|center|hall|association|funds?|like|than|unlike|with our|by|among|between|from our|about|of our|of the|hire|helping|serving|teach|train|trains|feeds?|how|why|what|where|see|meet|join|read|watch|(?<!\b(?:spouses|wives|husbands|widows|families|children|parents|members|dependents|holders|households|status|discount|card|form|kind|type|proof|copy) )of) (?:for |by |to |with |of )?(?:the |our |all |most |many |some |local )?$/;
/** A sale for all who come. */
const FOR_ALL = /\b(?:sitewide|storewide|site-wide|store-wide|clearance|this week only|(?:spring|summer|fall|winter|holiday|annual|flash|big|our|weekend|labor day|memorial day|black friday|presidents' day|mid-season) (?:sale|blowout))\b|[CF][^.;:]{0,60} (?:for|to) O\b(?! (?:who|with|in|at|on|employed|approved|aged?))/;
/** Before these words stands who it is for. */
const LEADS = /^ ?[,|–—:-] ?$|(?:^|\b(?:for|to|if|when|who|with|as|while|once|whose|from|gives?|offers?|lets?|show|showing|present|presenting|bring|bringing|flash|using|use|verify|verifying|confirming|displaying|by|have|has|work|works|mention|tell|hold|wear|wearing|you're|you are))\b[^.;!?CPFN]*$/;
const MOST_BETWEEN = 16;
const wordsIn = (text) => text.split(/\s+/).filter((word) => /[a-z0-9]/.test(word)).length;

/** What ends one statement and begins another. */
const STOPS = /[.;!?](?= |$)/;
/** What follows a question or a greeting has to be said to the same people. */
const SPEAKS_ON = /^ ?(?:(?:then|just|yes|absolutely|great|good news|well|yep|sure|there sure is|now)[,.!:]? )?(?:get|enjoy|save|take|join|start|try|claim|unlock|receive|subscribe|sign|show|verify|use|you|your|we|we'll|we've|pay|here|this|it|for you|redeem|with|bring|present|ask|mention|flash|from|at|[CPFWN])\b/;
/** Right behind a group: what they do there is told of them, and given to nobody. */
const DID = /^ ?(?:, they |and (?:split|share)|(?:(?!(?:employed|enrolled|stationed|aged|retired|interested|deployed|licensed|certified|registered|approved|based|led|need|exceed)\b)[a-z]+ed|got|said|say|says|recommend|love|like|prefer|trust|know|think|believe|made|make|went|came|took|found|were|was|had|did|gave|teach|lead|run|work|write|live in|lose|often|tell|told|want|use (?!code|promo|the code|coupon|your)|share|wear|ask|earn|spend|and the|are not|should)\b)/;

/** '20% off if your dog is a veteran' asks for no customer of that kind. */
export const WHO_IS_ASKED = 'household|family|child|kids?|student|spouse|husband|wife|partner|parent|mother|father|income|party|group|table|driver|vehicle|car|rider|passenger|account|membership|guest|customer|member|holder|owner|patient|buyer|renter|homeowner|job|work|school|class';
const IF_IT = new RegExp(`\\b(?:if|when) (?:the|your|our|his|her) (?!(?:${WHO_IS_ASKED})\\b)[a-z]+ (?:is|are|has|was)\\b`);
/** True when the words between a group and its saving leave them together. `between` is a part of the shape. */
function isOneStatement(between, isGroupFirst) {
  if (IF_IT.test(between)) return false;
  if (/[XO]/.test(between) && !/\b(?:your|our|their|any|his|her) O\b/.test(between)) return false;
  if (wordsIn(between) > MOST_BETWEEN || (isGroupFirst && DID.test(between))) return false;
  const parts = between.split(STOPS);
  if (parts.length === 1) return true;
  if (!isGroupFirst) return parts.length === 2 && /^ (?:only |just )?for $/.test(parts[1]);
  return parts.length <= 3 && parts.slice(1).every((part) => SPEAKS_ON.test(part.trim() ? part : 'C'));
}

/** True when all groups on the way to a price stand in one row: 'teachers, school nurses and students'. */
function isOneRow(between) {
  return between.split('G').slice(0, -1).every((part) => /,|\/|&|\||\b(?:and|or|as well as)\b/.test(part) && !/\b(?:pays?|gets?|are|is|saves?|receives?|enters?|has|have|with|for|who)\b|[.;:!?]/.test(part.replace(/\([^)]*\)/g, '')));
}

/** Who has to show a paper does not get what all others get. */
const HAS_TO_SHOW = /\bG (?:(?:photo|student|military) )?(?:ids?|cards?|badges?|identification|status)\b|\b(?:proof of|with (?:an? |your |valid )*id|valid id|verif(?:y|ied)|plates|dd-?214)\b/;

/** 'Gloves for doctors and nurses': what stands before the first one of a row is said of all. */
const IN_A_ROW = /(?:G(?:,? (?:and|or|&) |, ?))+$/;
/** Each letter of a shape with its place. */
const placesOf = (shape) => [...shape.matchAll(new RegExp(ANY_LETTER, 'g'))].map(({ 0: letter, index }, at) => ({ letter, index, at }));

/** Where two prices stand in one sentence, one of these words says that the other one is for others. */
const IN_CONTRAST = /\b(?:or|instead|rather|not|versus|vs|regular(?:ly)?|reg|others?|public|otherwise|normally|usually|ordinar(?:y|ily)|under \d\d\?|standard|value|general|without|non|while|whereas|compared|walk-up|at the door|list|full|down|drops?|reduced|lowered|cuts?|trainee|adults?)\b|O/;

const GOES_TO = /^ (?:[a-z'-]+ ){0,5}?(?:for|to|if|when|with) (?:[a-z'-]+ ){0,5}$|^ (?:[a-z-]+ ){0,2}$/;

/** The price that belongs to a group, when every other price of the sentence is a dearer one of the same kind. */
function ownPriceOf(who, places, { shape, marks }) {
  const money = places.filter(({ letter }) => /[PT]/.test(letter));
  if (money.length < 2) return undefined;
  // '$5 for seniors', or the first price behind them: 'Seniors 65+ pay just $5'.
  const own = money.findLast((one) => one.index < who.index && GOES_TO.test(shape.slice(one.index + 1, who.index))) ?? money.find((one) => one.index > who.index) ?? money.at(-1);
  const mine = pricesIn(marks[own.at].words);
  const others = money.filter((one) => one !== own).flatMap((one) => pricesIn(marks[one.at].words));
  return besideOthers(mine, others) === 'less' ? own : undefined;
}

/**
 * @param {string} said  With its prices in digits.
 * @param {{ shape: string, groups: string[], marks: import('./compare.mjs').Mark[] }} shaped
 * @param {{ areOne: (fit: { gap?: string, deed?: string, price: string, who: string }, about: { before: string, name: string, original: string }) => boolean, isNameOfAThing: (before: string) => boolean }} checks
 *   Whether the words between a price and a group leave the two together: '20% off backpacks for students' are things.
 *   And whether the group is a part of the name of a thing: 'Gloves for doctors, 20% off.'
 * @returns {{ price: string, words: string, groups: string[], isLess: true }[]}  Like the usual ways: each saving with its groups.
 */
export function openlyIn(said, { shape, groups, marks }, { areOne, isNameOfAThing }) {
  if (!/[CPFTN]/.test(shape) || TELLS.test(shape) || FOR_ALL.test(shape)) return [];
  const places = placesOf(shape);
  const others = othersIn(said);
  const hasWord = shape.includes('W');
  const isProven = HAS_TO_SHOW.test(shape);
  const isSaving = ({ letter, index, at }) => letter === 'C' || (letter === 'N' && hasWord) || (letter === 'F' && (others.length > 0 || (isProven && /^F(?: ?$|[.,;!)]| (?:with|on|admission|entry|rides?|delivery|parking)\b)/.test(shape.slice(index))))) ||
    (letter === 'P' && others.length > 0 && besideOthers(pricesIn(marks[at].words), others) === 'less');
  const savings = places.filter(isSaving);
  const found = [];
  for (const who of places.filter(({ letter }) => letter === 'G')) {
    const before = shape.slice(0, who.index);
    if ((IS_ABOUT.test(before) && !/^ (?:discount )?program\b/.test(shape.slice(who.index + 1))) || (/\b(?:with|of|by) an? $/.test(before) && !HAS_TO_SHOW.test(shape.slice(who.index)))) continue;
    const isNear = (one) => {
      const isGroupFirst = who.index < one.index;
      // 'Students pay full price, but seniors get 20% off': between the two stands somebody else.
      if (isGroupFirst && (!isOneRow(shape.slice(who.index + 1, one.index)) || (isNameOfAThing(before.replace(IN_A_ROW, '')) && !/\bnews for (?:G.*)?$/.test(before)))) return false;
      const between = isGroupFirst ? shape.slice(who.index + 1, one.index) : shape.slice(one.index + 1, who.index);
      if (!isOneStatement(between, isGroupFirst)) return false;
      const gap = between.replace(/ (?:for|to) $/, '');
      return isGroupFirst || (LEADS.test(between) && (gap === between || areOne({ gap, price: one.letter, who: 'G' }, { before, name: marks[who.at].words, original: said })));
    };
    const own = IN_CONTRAST.test(shape) ? ownPriceOf(who, places, { shape, marks }) : undefined;
    const near = savings.find(isNear) ?? (own && isNear(own) ? own : undefined);
    // A price alone is no lower one yet. What stands around it has to show that.
    const isOwn = (one) => one.index < who.index || areOne({ deed: shape.slice(who.index + 1, one.index), price: 'P', who: 'G' }, { before, name: '', original: said });
    const plain = near ? undefined : places.find((one) => one.letter === 'P' && isNear(one) && isOwn(one));
    const price = near ? near.letter.replace(/[^F]/, 'C') : 'P';
    if (near ?? plain) found.push({ price, words: marks[(near ?? plain).at].words, groups: [groups[count(before, 'G')]] });
  }
  return found;
}
