import { MOST } from './answer.mjs';
import { isNoLess, payNoLess } from './compare.mjs';
import { dayIn, timeOf } from './dates.mjs';
import { IS_OVER, IS_WORK, isDoubtful, isPaidTo } from './doubt.mjs';

/**
 * Finds the sentences that give a lower price to a group of people, in the page's own words.
 *
 * A group and a price in one sentence are not enough: "Join 2 million students and get 20% off" is for everybody.
 * So each sentence is first turned into its shape: what matters in it becomes one capital letter, and the rest stays
 * in small letters. "Students and teachers save 71%." has the shape "G and G C.". Then the shape must fit one of a few
 * ways in which a price is given TO somebody. What fits none of them is not shown, even when it may have been true.
 *
 *   G  a group of people            C  a cut: '20% off', 'save $5', 'half price', 'no monthly fee'
 *   X  people who are not meant     P  a price: '$5.99 a month'
 *   O  everybody else, or families  F  something free
 *   T  money that is no offer       N  a percentage alone
 *                                   W  a word for a lower price, with no number: 'discount', 'reduced rates'
 *
 * @typedef {{ groups: string[], said: string, score: number }} Offer
 */

const DEGREE = '(?:(?:full|part)[- ]time |college |university |high[- ]school |graduate |grad |undergraduate |medical |nursing |law |k-12 |verified |eligible |qualified |qualifying |current |active |enrolled |registered |international |post-secondary )*';
const STAFF = '(?:professionals?|providers?|workers?|staff|personnel|employees?|heroes)';
const AGE = '(?:5[05]|6[0-9])';
const AID = '(?:snap|ebt|medicaid(?! (?:plans?|coverage|insurance|managed|providers?|services))|wic|tanf|ssi|calfresh|medi-cal|food stamps?|government[- ]assistance|public[- ]assistance)';

/** The words for each group. Those in `short` are also used to describe things, like 'military time' or 'senior manager'. */
const PEOPLE = [
  { group: 'assistance', words: `(?:${AID}(?: ?(?:,|or|and|\\/|&) ?)?)+(?: (?:ebt|(?:[a-z]+ )?card ?holders?|recipients?|participants?|beneficiaries|members|households|benefits|programs?))*|low-income (?:families|households|individuals|customers|people|members|riders)` },
  { group: 'medical', words: `(?:${DEGREE}|registered )nurses|(?:medical|health ?care|hospital|front-?line)(?: (?:and|&) (?:medical|health ?care|hospital))? ${STAFF}|nurse practitioners|doctors|physicians`, short: 'nurse' },
  { group: 'students', words: `${DEGREE}(?:students|undergraduates|undergrads)`, short: `${DEGREE}student` },
  { group: 'teachers', words: '(?:k-12 |certified |school |eligible |verified |qualified |full-time )*(?:teachers|educators|faculty(?: members?)?(?: (?:and|&) staff)?|professors|homeschoolers)', short: '(?:k-12 |certified |school |verified )*(?:teacher|educator|professor)' },
  { group: 'military', words: '(?:active[- ]duty |retired |former |u\\.?s\\.? |eligible |verified |qualified |current )*(?:members of the (?:u\\.?s\\.? )?(?:military|armed forces)|veterans|service ?members|servicemen|reservists|national guard(?: members?)?|armed forces(?: members?)?|military (?:members?|personnel|families|spouses|veterans|service ?members?|community|staff|customers|households)|active[- ]duty(?: members)?(?! (?:military|service)))', short: '(?:active[- ]duty |retired |former |u\\.?s\\.? |eligible |verified )*(?:military|veteran|service ?member)' },
  { group: 'seniors', words: `(?:aarp members|seniors|senior citizens?|older adults)(?:,? (?:age[sd]? )?${AGE} ?(?:\\+|(?:years? )?(?:and|or|&) (?:over|older|up|above|better)))?|(?:adults|guests|people|members|customers|riders|visitors|passengers|residents|patrons|those|anyone|age[sd]?)(?: who are)?(?: age[sd]?)? (?:${AGE}) ?(?:\\+|(?:years? )?(?:and|or|&) (?:over|older|up|above|better))|${AGE}\\+`, short: 'senior' },
  { group: 'responders', words: '(?:active |retired )*(?:first[- ]responders?|fire ?fighters?|police officers?|law enforcement(?: officers?| personnel)?|emts?|ems(?: (?:workers|personnel|professionals))?|paramedics?)', short: 'police' }
];

/** Short benefit names that are also plain words. Only in capital letters they are meant. */
const IN_CAPITALS = /\b(?:SNAP|WIC|SSI|EBT|TANF|EMTs?|EMS)\b/;
const PLAIN_TWINS = /\b(?:snap|wic|ssi|ebt|tanf|emts?|ems)\b/i;

/** Words that turn a lower price for a group into a thing with a name: 'student discount', 'senior tickets'. */
export const KIND = '(?:plans?|memberships?|subscriptions?|offers?|deals?|tiers?|tickets?|pass(?:es)?|admission|fares?|editions?|licen[sc]es?|specials?|promo(?:tion)?s?|pricing|prices?|rates?|savings|packages?|packs?)';
/** What shows that somebody belongs to a group. */
const PROOF = '(?:ids?|identification|cards?|e-?mails?(?: address)?|status|verification)';
/** 'Student monthly pass' is a student pass. */
const HOW_LONG = '(?:(?:monthly|annual|yearly|weekly|season|semester|summer|digital) )?';
/** After one of the short words, only this can follow. 'Senior manager' and 'military jacket' are no people with a price. */
const AFTER_SHORT = new RegExp(`^(?:['’]s)?(?:\\s*$|\\s*[,.;:)!?/&+|–—]|\\s+\\(|\\s+-\\s|\\s+(?:and|or|for|with|who|at|in|you|get|gets|save|saves|receive|receives|pay|pays|free|discount(?:s|ed)?|${HOW_LONG}${KIND}|${PROOF}|[$€£\\d(])(?![a-z])|\\s+(?:is|costs|starts at) (?:just |only )?[$€£])`);

/** People who are meant when such a word stands before them: customers of a school, or a crowd to be proud of. */
const NOT_THEM = /(?:\b(?:new|first[- ]time|beginner|prospective|incoming|future|their|his|her|these|million|millions|thousands?|hundreds?|(?<![$€£\d.,])\d+(?:[.,]\d+)*[km]?\+?)(?: of)?(?: (?:other|fellow|happy|active))?|-)\s*$/;
/** 'College seniors' are in their last year of school, and not old. */
const LAST_YEAR = /\b(?:high[- ]school|college|university|graduating|juniors (?:and|or|&))\s*$/;
/** 'Your students' are somebody else's customers, but 'your student ID' and 'our student plan' are about the reader. */
const SOMEBODYS = /\b(?:your|our|my)(?: [a-z]+)?\s*$/;
const THEIR_OWN = new RegExp(`^ (?:${PROOF}|discount(?:s|ed)?|${KIND})\\b`);
/** And these things are called after people, but are for everybody. */
const NOT_FOR_THEM = new RegExp(`^(?:'s?\\s+(?!discount|${KIND}\\b)[a-z]|\\s*(?:day|days|memorial|affairs|administration|hospitals?|homes?|association|union|living|center|housing|loans?|debt|athletes?|drivers?|of the)\\b)`);

const EVERYBODY = '(?:everyone|everybody|anyone|anybody|(?:all|new|existing|returning|other|regular|prime|premium|plus) (?:users|customers|members|people|guests|visitors|subscribers)|customers|members|subscribers|users|individuals?|famil(?:y|ies)|business(?:es)?|professionals|adults?|freelancers|parents|creators|beginners|companies|start-?ups|teams|friends|couples|hobbyists|first-time buyers)';

const AMOUNT = '[$€£]\\s?\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?';
const UP_TO = '(?:(?:up to|over|more than|at least|as much as|an?|extra|additional|flat|another|of) )*';
const PER = '(?: ?(?:usd|us))?(?: ?\\/ ?[a-z]{1,8}\\b|(?: (?:per|a|each|an|every) (?:month|mo|year|yr|week|wk|day|visit|class|night|person|ticket|user|seat|session))|(?: (?:monthly|annually|yearly|weekly|each)))*';
const PERCENT = '\\d{1,3}(?:\\.\\d+)?\\s?(?:%|percent)';

const CUT = [
  `${UP_TO}(?:${PERCENT}|${AMOUNT})${PER} (?:off|discounts?|savings?|less|cheaper|reduction)\\b`,
  `\\b(?:sav(?:e|es|ing|ings)|discounts?|reduction) ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER}(?: (?:off|or more))?`,
  '\\bhalf[- ](?:price|off|fares?)\\b',
  '(?<=\\bpays? )half\\b',
  '\\bhalf (?:of )?the (?:regular |usual |normal |full )?price\\b',
  '\\bno (?:(?:monthly|annual|maintenance|service|enrollment|sign-?up|activation|membership|joining|initiation|startup) )*(?:fees?|charge|cost)\\b',
  // 'At no extra cost' only says that a thing is included.
  '\\b(?:at )?no cost\\b',
  '\\b(?:fees?|costs?|charges?) (?:is|are|will be) waived\\b',
  '\\bwaived? (?:the |your |our )?(?:[a-z]+ ){0,3}fees?\\b'
].join('|');
/** 'Free' as in 'ad-free' or 'feel free' has nothing to do with money, and a free guide is no lower price. */
const FREE = "\\b(?:for free|free of charge|complimentary|(?<!\\bfeel )(?<![-'’])free)(?! (?:from|up|time|range|speech|spirit|guides?|resources?|content|toolkits?|curriculum|webinars?|workshops?|e-?books?|newsletters?|lesson plans?|lessons?|consultations?|quotes?|advice|worksheets?|templates?|downloads?|tools?|samples?|materials?|events?|and open|to (?:choose|cancel|ask|explore|contact|bring|call|go|leave|come|move|take|do|make|work|share|speak|say|add|change|stop|talk|reach|decide|roam)))(?![-'’])\\b";
const LOWER_WORD = '\\b(?:discounts?|discounted (?:[a-z]+ )?(?:rates?|prices?|pricing|memberships?|plans?|tickets?|admission|subscriptions?|fees?)|reduced (?:[a-z]+ )?(?:rates?|prices?|admission|fees?|pricing|fares?)|special (?:rates?|pricing|prices?)|lower (?:rates?|prices?)|(?:exclusive|special|extra|big) savings)\\b';

/** Money after one of these is what to spend first, or what it used to cost. */
const NO_OFFER_BEFORE = /\b(?:over|above|under|exceed(?:s|ing)?|at least|minimum(?: of)?|spend(?:ing)?|orders? (?:of|over)|purchases? (?:of|over)|worth(?: of)?|valued? (?:at|of)|regular(?:ly)?|normal(?:ly)?|usual(?:ly)?|original(?:ly)?|retail|instead of|compared (?:to|with)|was|were|more than)(?: price)?(?: of)?\s*$/;
/** A fee on top, like one for a costume or for parking, is no price of what the company sells. */
const A_FEE = /^(?: (?!(?:plus|and|with|no|or|without|per|admission|entry|entrance|membership|registration)\b)[a-z-]+){0,2} (?:fees?|deposit|charge|surcharge|fine|penalty|copay)\b/;
const MILLIONS = /^\s?(?:k|m|b|million|billion|thousand)\b/;

const pattern = (source) => new RegExp(source, 'g');
const MARKS = [
  ['C', pattern(CUT)],
  ['P', pattern(`${AMOUNT}${PER}`)],
  ['F', pattern(FREE)],
  ['W', pattern(LOWER_WORD)],
  ['N', pattern(`\\b${PERCENT}`)],
  ...PEOPLE.map(({ group, words }) => ['G', pattern(`\\b(?:${words})(?![a-z])`), group]),
  ...PEOPLE.filter(({ short }) => short).map(({ group, short }) => ['G', pattern(`\\b(?:${short})(?![a-z])`), group, true]),
  ['O', pattern(`\\b${EVERYBODY}\\b`)]
];

const MOST_MARKS = 14;
const count = (text, letter) => text.split(letter).length - 1;

/** What a place in the sentence really is, once its neighbours are known. */
function letterFor(letter, text, from, to, isShort) {
  const before = text.slice(0, from);
  const after = text.slice(to);
  if (letter === 'P' && (NO_OFFER_BEFORE.test(before) || MILLIONS.test(after) || A_FEE.test(after))) return 'T';
  // 'Members of the military' and 'their families' are a part of the group beside them.
  if (letter === 'O' && (/\btheir (?:immediate )?$/.test(before) || /^ of\b/.test(after))) return '';
  if (letter !== 'G') return letter;
  if (isShort && !AFTER_SHORT.test(after)) return 'X';
  if (/^seniors?$/.test(text.slice(from, to)) && LAST_YEAR.test(before)) return 'X';
  if (SOMEBODYS.test(before) && !THEIR_OWN.test(after)) return 'X';
  return NOT_THEM.test(before) || NOT_FOR_THEM.test(after) ? 'X' : 'G';
}

/**
 * The shape of a sentence, which group each of its G stands for, and all places that got a letter.
 * @returns {{ shape: string, groups: string[], marks: import('./compare.mjs').Mark[] }}
 */
function readShape(sentence) {
  const text = sentence.replace(/[’‘]/g, "'").replace(/[\u2010\u2011]/g, '-').replace(/\bw\/ ?(?=[\p{L}\d])/giu, 'with ').replace(/\s+/g, ' ');
  const low = text.toLowerCase();
  // Letters that change their length when they become small would move everything behind them.
  if (low.length !== text.length) return { shape: '', groups: [], marks: [] };
  const marks = [];
  for (const [letter, find, group, isShort] of MARKS) {
    for (const { 0: words, index } of low.matchAll(find)) {
      const to = index + words.trimEnd().length;
      if (!words.trim() || marks.some((mark) => index < mark.to && to > mark.from)) continue;
      if (group && PLAIN_TWINS.test(words) && !IN_CAPITALS.test(text.slice(index, to))) continue;
      const is = letterFor(letter, low, index, to, isShort);
      if (is) marks.push({ from: index, to, letter: is, group, words });
    }
  }
  marks.sort((one, other) => one.from - other.from);
  let shape = '';
  let at = 0;
  for (const mark of marks) {
    shape += `${low.slice(at, mark.from)}${mark.letter}`;
    at = mark.to;
  }
  shape += low.slice(at);
  return { shape: withoutMixed(shape), groups: marks.filter(({ letter }) => letter === 'G').map(({ group }) => group), marks };
}

/** The shape of a sentence, and which group each of its G stands for. */
export function shapeOf(sentence) {
  const { shape, groups } = readShape(sentence);
  return { shape, groups };
}

// Small building blocks of the ways below. A word is always in small letters, so no gap ever runs over another
// group, another price or other people.
const WORD = "[a-z0-9'.&+*®™%-]+";
// The space between two words is not optional: without it, one long word could be cut into words in countless ways.
const gap = (most) => `(?:,? ${WORD}){0,${most}}?`;
const AND = '(?:, ?(?:and |or |& ?|plus )?| and | or | and\\/or | & ?| ?\\/ ?| ?\\+ ?| as well as )';
/** One group or several in a row: 'students, teachers and military families'. */
const ONE = 'G(?: ?\\([^)CPFNWOXT]*\\))?';
const FAMILY = '(?:,? (?:and|or|&) (?:their|your) (?:[a-z]+ )?(?:famil(?:y|ies)(?: members)?|spouses?|dependents))?';
const OTHERS = `(?:,? (?:and|or|&) (?:${WORD} ){0,2}?(?:more|others|employees|workers)\\b)?`;
const WHO = `${ONE}(?:${AND}(?:${WORD},? ){0,3}?${ONE})*${FAMILY}${OTHERS}`;
const PRICE = '[CPF]';
const IS = "(?:can|may|could|will|now|also|always|still|both|all|who|automatically|each|even|only|'ll)";
const GET = '(?:get|gets|receive|receives|enjoy|enjoys|pay|pays|save|saves|qualify for|(?:are|be) eligible (?:for|to (?:receive|get))|(?:are|be) entitled to|join|joins|join for|subscribe at|sign up at|start at|starts at|start from|take|access|have access to|score|unlock|claim|redeem|try|subscribe for|sign up for|ride|rides|eat|eats|dine|stream|watch|listen|ski|golf|bowl|swim|climb|skate|enter|enters|attend|visit|train|play|fly|stay|park|use|travel|get in|upgrade)\\b';
const THAT = `(?:,? ?(?:with|who|at|in|from|enrolled|attending|over|under|age[sd]?|of) [^A-Z;:]{1,70}?,?)?`;

/** A chain that has everybody in it as well, like 'individuals, students and families', is not for a group. */
function withoutMixed(shape) {
  return shape.replace(new RegExp(`[GO](?:${AND}(?:${WORD} ){0,3}?[GO])+`, 'g'), (chain) => (chain.includes('O') ? chain.replaceAll('G', 'X') : chain));
}

/**
 * The ways in which a price is given to somebody. The part called `who` holds the groups that are meant.
 * `gap`, where there is one, is what stands between the price and the group: it is looked at again afterwards.
 */
const WAYS = [
  // "50% off Premium for verified students", "85% off, just for students", "free to all students"
  `(?<price>${PRICE})(?<gap>${gap(8)})[,–—-]? ?(?:,? ?(?:just|only|exclusively|available|exclusive))* (?:for|to) (?<who>(?:${WORD} ){0,3}?${WHO})`,
  // "We offer discounts to students and seniors"
  `\\b(?:offers?|offering|gets?|receives?|provides?|have|has|gives?|extends?|available|enjoys?) (?:${WORD} ){0,4}?(?<price>W)(?<gap>${gap(4)}) (?:for|to) (?<who>(?:${WORD} ){0,3}?${WHO})`,
  // "Special discounts for military and veterans", as a heading says it
  `(?:^|[–—-] )(?:(?:${WORD} ){0,3}?)(?<price>W)(?<gap>${gap(3)}) (?:for|to) (?<who>(?:${WORD} ){0,3}?${WHO})`,
  // "We offer all college students a free year", "We offer nurses unique discounts"
  `\\b(?:offers?|offering|gives?|giving) (?:${WORD} ){0,2}?(?<who>${WHO})(?<gap>${gap(5)}) (?<price>[CPFW])`,
  // "Yes, we offer military discounts on all plans", "Save with your student discount"
  `\\b(?:offers?|provides?|extends?|gives?|save with|enjoy|claim|unlock) (?:${WORD} ){0,5}?(?<who>${WHO}) (?<price>W)`,
  // "Military discount available to active and former members"
  `(?<who>${WHO}) (?<price>W)(?: (?:is|are))?(?: (?:also|now))? available\\b`,
  // "Students and teachers save 71%", "Students with a valid ID get a discounted rate"
  `(?<who>${WHO})${THAT}(?: ${IS})* ${GET}(?<gap>${gap(7)}) (?<price>[CPFW])`,
  `(?<who>${WHO})${THAT}(?: ${IS})* (?<price>C)`,
  // "If you're a teacher or a nurse, you get 25% off", "$9.99 a year while you're a verified student"
  `\\b(?:if|when|while|as long as) (?:you|they)(?:'re| are) (?:${WORD} ){0,4}?(?<who>${WHO})\\b[^?]*?(?<price>[CPFW])`,
  `(?<price>[CPFW])[^?;]*?\\b(?:if|when|while|as long as) (?:you|they)(?:'re| are) (?:${WORD} ){0,4}?(?<who>${WHO})`,
  `(?:^|[,.;:] ?)as an? (?:${WORD} ){0,3}?(?<who>${WHO}),? (?:you|they)[^?]*?(?<price>[CPFW])`,
  // "Subscribe as a student for just $1 a week", "Get 40% off as a verified student"
  `\\b(?:subscribe|join|sign up|register|enroll) as an? (?:${WORD} ){0,2}?(?<who>${WHO}) (?:for|at|from) (?:(?:just|only|an?) )?(?<price>[CPF])`,
  `(?<price>[CPF])(?<gap>${gap(4)}) as an? (?:${WORD} ){0,2}?(?<who>${WHO})(?= ?(?:$|[.,!)]))`,
  // "If you receive SNAP, you can get Premium for half price"
  `\\b(?:if|when) you (?:receive|have|get|use|qualify for|participate in|are on|are enrolled in) (?:${WORD} ){0,2}?(?<who>${WHO}),? [^?]*?(?<price>[CPF])`,
  // "Nurses, get 3 months free", "Seniors save big: $12 off every ticket", "For students, a year costs just $19"
  `^(?<who>${WHO})[,!] ${GET}(?<gap>${gap(7)}) (?<price>[CPF])`,
  `(?<who>${WHO}) (?:can )?save (?:big|more|even more)? ?[:!–—-] ?(?<price>C)`,
  `^for (?<who>${WHO}),(?<gap>${gap(6)}) (?:is|are|costs?|starts? at) (?:(?:just|only) )?(?<price>[CPF])`,
  // "Premium Student is just $4.99 a month", where the group is a part of the name of the plan
  `^(?!(?:the|an?|each|every|one|per|your|our|my) )(?:${WORD} ){1,3}?(?<who>G) (?:is|costs|starts at) (?:(?:just|only) )?(?<price>P)`,
  // "College students: unlimited digital access for $1 a week"
  `^(?<who>${WHO}) ?[:–—-] ?(?:${WORD} ){0,3}?(?:access|admission|entry|memberships?|subscriptions?|premium|plans?) (?:for|at|from) (?:(?:just|only) )?(?<price>[CPF])`,
  // "Are you a student? Get 50% off.", "Welcome teachers! Enjoy 40% off."
  `^(?:are you (?:an? )?(?:${WORD} ){0,3}?|(?:do you )?(?:qualify for|receive|have|on) |(?:welcome|attention|calling all|hey|hello|hi),? )?(?<who>${WHO})[?!] [^?]*?(?<price>[CPF])`,
  // "10% monthly student discount", "$5 senior tickets", "50% off the student plan"
  `(?<price>[CPFN])(?:,? (?:on|off|for|with))?(?<gap>(?: ${WORD}){0,4}?) (?<who>${WHO}) (?:W|${KIND})\\b`,
  // "Only $30 a month per line on our Basic plan with student savings"
  `(?<price>[CPF])(?<gap>(?: (?!when |if )${WORD}){0,10}?) (?:on|with) (?:${WORD} ){0,4}?(?<who>${WHO}) (?:W|${KIND})\\b`,
  // "Student plan: $4.99 a month", "Military discount – 15% off"
  `(?<who>${WHO}) (?:W|${HOW_LONG}${KIND})(?: (?:W|${KIND}))*(?<gap>(?:[ ,:–—-]+${WORD}){0,6}?)[ ,:–—-]+(?<price>[CPFN])`,
  // "Digital subscription for educators – $5 a month"
  `\\b(?:access|${KIND}) for (?<who>${WHO}) ?[:–—-] ?(?:(?:just|only|from) )?(?<price>[CPF])`,
  // "Premium Student free for 1 month", "Students: 50% off", "Seniors (65+) $12"
  `(?:^|[,.;:|(•] ?|\\b(?:premium|plus|pro|prime|individual) )(?:(?:all|active|verified|retired) )*(?<who>${WHO})(?: ?[:–—-] ?(?<gap>(?:${WORD} ){0,3}?)| (?:(?:just|only|now|are|is|go|in|at|for|from|an?|your|the|first) ){0,3}?)(?<price>[CPF])`,
  // "50% off (verified students)"
  `(?<price>[CPF])(?<gap>${gap(3)}) ?[(–—:-]{1,2} ?(?:${WORD} ){0,2}?(?<who>${WHO})(?= ?(?:\\)|$|[.!*]))`,
  // "Show your student ID and get 10% off"
  `\\b(?:with|show|showing|present|presenting|bring|using|use|provide|verify|verifying|confirm) (?:${WORD} ){0,4}?(?<who>${WHO}) ${PROOF}\\b[^?]*?(?<price>[CPFW])`,
  `(?<price>[CPFW])[^?;]*?\\b(?:with|show|showing|present|presenting|bring|using|use|provide|verify|verifying|confirm) (?:${WORD} ){0,4}?(?<who>${WHO}) ${PROOF}\\b`
].map((way) => new RegExp(way, 'dg'));

/** Sentences about something else, however much money and however many students they name. */
const ABOUT_OTHERS = /\b(?:donat\w*|proceeds|scholarships?|grants?|sweepstakes?|contests?|win|winners?|raffles?|raised|charit\w*|fundrais\w*|average|late|overdue|penalt(?:y|ies)|fine[sd]|(?:bring|refer|invite)(?:s|ing)? (?:an?|your|their) friends?|surve(?:y|yed)|salar(?:y|ies)|wages?|earn(?:s|ed|ing)?|hir(?:e|ing)|tutors?|tuition|loans?|refinanc\w*|cash ?back|apr|apy|copays?|deductibles?|i|i'm|i've|my)\b/;
/** What was, what may come, or what is not. */
const NOT_SO = /\b(?:used to (?:offer|have|give|get|be|provide)|previously offered|stopped|discontinued|unable|neither|nor|coming soon|in the future|not|no|never|cannot|can't|don't|doesn't|isn't|aren't|won't|without|exclud\w+|except|ineligible|unavailable|expired?|ended)\b/;
const NO_HARM = /\b(?:not (?:just|only)|no (?:commitment|code|credit card|contract|strings|matter|extra|ads?|hidden|additional|promo)|don't (?:miss|forget|wait|worry))\b/g;
/** Somebody else does it, or it is told of them. */
const TOLD_OF_THEM = /\b(?:of|by|with|help|helps|helping|helped|among|like|than|about|from|hire|find|meet|how|why|what|where|because|watch) (?:the )?$/;
/** 'Classes for seniors start at $12' names a class, while 'Tickets for seniors start at $12' has a price for them. */
const isNameOfAThing = (before) => {
  const thing = /([a-z]+) for (?:the )?$/.exec(before)?.[1];
  return thing !== undefined && !SERVICES.test(thing);
};
/** 'Students with a teacher get 20% off' is not for teachers, and 'with a student plan you pay $4' is for students. */
const WITH_ONE = /\b(?:with|of|by) an? $/;
const DOES = /^(?: (?:can|will|may|also))* (?:gets?|receives?|saves?|pays?|enjoys?|enters?)\b/;
/** Lists where the price belongs to a thing and not to what the company sells. */
const SAFE_PLURALS = new Set(['orders', 'plans', 'memberships', 'subscriptions', 'tickets', 'purchases', 'prices', 'rates', 'classes', 'sessions', 'months', 'weeks', 'days', 'years', 'products', 'items', 'services', 'courses', 'passes', 'accounts', 'fees', 'programs', 'visits', 'licenses', 'options', 'features', 'tools', 'rides', 'fares', 'stays', 'meals', 'entrees', 'accessories', 'discounts', 'times', 'dues', 'offers', 'deals', 'taxes', 'takes', 'gives', 'gets', 'saves', 'means', 'costs', 'months',
  'is', 'as', 'this', 'plus', 'its', 'us', 'always', 'access', 'pass', 'class', 'fitness', 'express', 'news', 'yes', 'press', 'less', 'process', 'business', 'sports', 'sunglasses', 'starts', 'includes', 'comes', 'applies']);

/**
 * Whether what stands between the price and the group leaves them together. "$5 lunches for seniors" is the price of
 * a lunch, while "50% off all plans for seniors" is an offer. A word with a capital letter is the name of a product.
 */
function isTogether(words, original) {
  // "Students get one credit, and the exam is $95": a new thing begins behind the comma, and the price is its own.
  if (/, (?:and|but|while) (?:[a-z-]+ ){1,4}?(?:is|are|costs?)$|, (?:and|but|while) (?:[a-z-]+ ){1,4}?(?:is|are|costs?) /.test(words.trimEnd())) return false;
  const names = new Set(original.split(/[^\p{L}\p{N}'’]+/u).filter((word) => /^\p{Lu}/u.test(word)).map((word) => word.toLowerCase()));
  return words.split(/[^a-z']+/).every((word) => !/[a-z]{2}s$/.test(word) || SAFE_PLURALS.has(word) || names.has(word));
}

/** What somebody has a subscription, a ticket or an order for. Every other thing could be one that is called 'for students'. */
const SERVICES = new RegExp(`^(?:${KIND}|everything|anything|all|each|every|any|off|on|order|purchase|booking|visit|stay|ride|trip|trips|class|course|entry|access|service|internet|broadband|wireless|fiber|data|streaming|music|delivery|shipping|bill|dues|fees?|year|month|week|season|day|term|semester|premium|plus|pro|online|in-store|stores?|here|now|time|more|cost|parking|transit|streaming|coaching|training|care|insurance|checkout|sitewide|digital|print|news|tuition|available|only|just|exclusively|free|annual|annually|monthly|yearly|regular|today|menu|meal|food|books|shoes|scrubs|apparel|clothing|gear|supplies|software|apps?|accounts?|suite|version|period|trial|cash|charge)$`);
/** '50% off desk for students' and '$20 off the laptop for students' are things with that name, and who pays is not said. */
const THING = /\b(?:off|on|for|of)(?: (?:the|an?|our|this|your|any|every|each|all))* ((?:[a-z-]+ )*[a-z-]+)$/;
const isForAThing = (between, original) => {
  const thing = THING.exec(between.trimEnd())?.[1];
  const last = thing?.split(' ').at(-1);
  return Boolean(last) && !SERVICES.test(last) && !SAFE_PLURALS.has(last) && !new RegExp(`\\b${last[0].toUpperCase()}${last.slice(1)}\\b`).test(original);
};

/** What follows a question like 'Are you a student?' must speak to that reader, and not to everybody. */
const SPEAKS_TO_THEM = /^(?:(?:then|just|now|yes|great|good news|well)[,!:]? )?(?:get|enjoy|save|take|join|start|try|claim|unlock|receive|subscribe|sign up|show|verify|use|you|we (?:offer|give|have)|pay|here|this|your|it|for you|grab|redeem|with|[CPFW])/;
const FOR_ALL = /O|\b(?:sitewide|storewide|site-wide|store-wide|all orders|(?:spring|summer|fall|winter|holiday|annual|flash|big|our) sale)\b/;
/** True when a question or a greeting names the group, and the sentence behind it gives something to others. */
function isOnlyBeside(shape) {
  const [, first, second] = /^([^?!]*[?!]+) (.+)$/.exec(shape) ?? [];
  return Boolean(first) && /G/.test(first) && !/G/.test(second) && /[CPFW]/.test(second) && (FOR_ALL.test(second) || !SPEAKS_TO_THEM.test(second));
}

/** The groups that a way of giving a price leads to, or none when something in the sentence speaks against it. */
function groupsBy(way, { shape, groups }, original) {
  const found = [];
  for (const fit of shape.matchAll(way)) {
    const { who, gap: between = '', price } = fit.groups;
    const [from, to] = fit.indices.groups.who;
    const start = Math.max(0, ...[';', '. ', '! ', ' but ', ': '].map((stop) => shape.lastIndexOf(stop, fit.index)));
    const around = `${shape.slice(start, fit.index + fit[0].length)}${shape.slice(fit.index + fit[0].length).split(/[,;.(–—]/)[0].split(' ').slice(0, 7).join(' ')}`;
    const before = shape.slice(0, from);
    const isTold = from === fit.index && (TOLD_OF_THEM.test(before) || (WITH_ONE.test(before) && DOES.test(shape.slice(to))) || isNameOfAThing(before));
    const isTheirs = /\b(?:your|our|my|every|each|\d+)\b/.test(who.replace(/\([^)]*\)/g, ''));
    if (isTold || isTheirs || NOT_SO.test(around.replace(NO_HARM, ' ')) || !isTogether(between, original) || (/(?:for|to) $/.test(before) && isForAThing(`${price}${between}`.replace(/^C/, 'off'), original))) continue;
    const first = count(shape.slice(0, from), 'G');
    found.push({ price, groups: groups.slice(first, first + count(shape.slice(from, to), 'G')) });
  }
  return found;
}

/** A page that shows its own building blocks: '{{plan-name}}' was to become a word. */
const UNFINISHED = /\{\{|\}\}|\$\{|\[object /;
/**
 * The fullest of 384 real pages had 36 sentences with a group and a price, and 1,600 sentences in all. What a page has
 * beyond these is not looked at, so that no page can keep the server busy.
 */
const MOST_TELLING = 80;
export const MOST_SENTENCES = 4_000;
/** A quick first look: without a group and a price in it, a sentence needs no second one. */
const MAY_TELL = [/[$€£%\d]|free|complimentary|discount|half|percent|no cost|waive|reduced|special|lower|savings/i, new RegExp(PEOPLE.map(({ words, short }) => (short ? `${words}|${short}` : words)).join('|'), 'i')];

/** The sentences that name a group and a price at all. Only these are worth a closer look. */
export function tellingOf(sentences) {
  const telling = [];
  for (const sentence of sentences.slice(0, MOST_SENTENCES)) {
    if (telling.length === MOST_TELLING) break;
    if (sentence.length > MOST.said || !MAY_TELL.every((way) => way.test(sentence))) continue;
    const { shape } = shapeOf(sentence);
    if (shape.includes('G') && /[CPFNW]/.test(shape)) telling.push(sentence);
  }
  return telling;
}

/** True when something in a sentence speaks against an offer, whoever it is for. */
export const isAgainst = (said, shape) => UNFINISHED.test(said) || ABOUT_OTHERS.test(shape) || NOT_SO.test(shape.replace(NO_HARM, ' '));
/** True when fifteen letters in a row stand in it twice. */
const saysTwice = (said) => {
  for (let at = 0; at + 30 <= said.length; at++) if (said.indexOf(said.slice(at, at + 15), at + 15) >= 0) return true;
  return false;
};
/** True for a sentence with a beginning and an end. Half a sentence is shown only when there is no whole one. */
export const isWhole = (said) => /^[\p{Lu}\p{N}$€£“"]/u.test(said) && /[.!”"]$/.test(said);

const WORTH = { C: 30, P: 28, N: 28, F: 24, W: 8 };

/** The quick look: a group and something lower, and no word of another matter. */
const isPromising = (shape) => shape.includes('G') && /[CPFNW]/.test(shape) && !ABOUT_OTHERS.test(shape) && !shape.endsWith('?');
/** Accessories and the like are for sale beside what somebody pays for again and again. */
const BESIDE = /\b(?:select|accessor(?:y|ies)|devices?|hardware|merch(?:andise)?|apparel|parking|shipping|workshops?|gift shop|food|drinks?)\b/i;

/**
 * What a sentence offers and to whom, or null when it does not truly give a group a lower price.
 * @param {string} sentence
 * @param {string} [today]  Like '2027-01-01'. Without it, no sentence with a date in it is an offer.
 * @param {string[]} [names]  How this company is called, in letters.
 * @returns {Offer | null}
 */
export function offerIn(sentence, today, names) {
  const said = sentence.replace(/^[\s•·*–—-]+(?=[\p{L}\p{N}$€£])/u, '').trim();
  if (said.length < 12 || said.length > MOST.said || said.split(' ').length < 3 || UNFINISHED.test(said)) return null;
  const shaped = readShape(said);
  const { shape } = shaped;
  // So much in one sentence is a table or a menu that ran together, and no sentence.
  if (count(shape, /[GXOPCFWNT]/) > MOST_MARKS) return null;
  if (!isPromising(shape) || isDoubtful(shape, said, names) || isPaidTo(said) || isNoLess(said, shape) || isOnlyBeside(shape) || timeOf(said, dayIn(today)) !== 'now') return null;
  const found = WAYS.flatMap((way) => groupsBy(way, shaped, said));
  if (!found.length) return null;
  const dear = payNoLess(shaped.marks);
  const groups = [...new Set(found.flatMap((one) => one.groups))].filter((group) => !dear.has(group)).slice(0, MOST.groups);
  if (!groups.length) return null;
  const worth = Math.max(...found.map(({ price }) => WORTH[price]));
  const hasNumber = /[\d]\s?(?:%|percent)|[$€£]\s?\d/.test(said) ? 4 : 0;
  // Some pages say everything twice, once for the eye and once for those who listen to it.
  const isDoubled = saysTwice(said) ? 12 : 0;
  const goesOn = /[:,]$/.test(said) ? 6 : 0;
  return { groups, said, score: worth + hasNumber + (isWhole(said) ? 3 : 0) + Math.min(groups.length, 3) - said.length / 60 - isDoubled - goesOn - (BESIDE.test(said) ? 6 : 0) };
}

/** What ends with a dot and is no end of a sentence. */
const SHORTENED = /(?:^|[\s(])(?:u\.s|u\.k|e\.g|i\.e|vs|no|st|dr|mr|mrs|ms|mo|yr|approx|dept|est|jr|sr|a\.m|p\.m|max|min|incl|excl|[a-z])\.$/i;

/** The sentences of one piece of text. A line break ends one, unless the next line plainly goes on. */
export function sentencesIn(block) {
  const lines = [];
  for (const line of block.split('\n')) {
    const goesOn = lines.length > 0 && (/^[\p{Ll}(&]/u.test(line) || /(?:,|&|\b(?:and|or|for|to|the|a|an|with|of|on))$/i.test(lines.at(-1).slice(-8)));
    if (goesOn) lines.push(`${lines.pop()} ${line}`);
    else lines.push(line);
  }
  return lines.flatMap((line) => {
    const sentences = [];
    let from = 0;
    for (const { 0: stop, index } of line.matchAll(/(?<![.!?…])[.!?…]+["'”’)*]*\s+/g)) {
      const to = index + stop.length;
      const isEnd = !/^\p{Ll}/u.test(line.slice(to)) || /[!?]/.test(stop);
      if (!isEnd || (stop.startsWith('. ') && SHORTENED.test(line.slice(Math.max(from, index - 12), index + 1)))) continue;
      sentences.push(line.slice(from, to).trim());
      from = to;
    }
    sentences.push(line.slice(from).trim());
    // "Are you a student? Get 50% off.", "Welcome teachers! Enjoy 40% off." says it only as a whole.
    return sentences.filter(Boolean).flatMap((one, at, all) => (/[?!]$/.test(one) && all[at + 1] ? [one, `${one} ${all[at + 1]}`] : [one]));
  });
}

/** A label that names a group and waits for its price, and a price that stands alone. */
const IS_LABEL = /^(?:[a-z]+ )?G(?: ?\([^)]*\))? ?:$/;
const IS_PRICE = /^[PF]$/;

/**
 * Rows of a list of prices, where the group is one piece of text and its price the next: 'Seniors (65+):' and '$24'.
 * Only a colon shows that the two belong together. In a table without one the price may be the one of the next column.
 * @param {string[]} blocks
 */
export const rowsIn = (blocks) => rowsAt(blocks).map(({ said }) => said);

/** The same with the place where each of them stands. */
export function rowsAt(blocks) {
  // Only so many rows are looked at, for the same reason.
  const rows = blocks.flatMap((block, at) => (block.endsWith(':') && block.length < 80 && (blocks[at + 1] ?? '').length < 40 ? [at] : [])).slice(0, MOST_TELLING);
  return rows.flatMap((at) => {
    const block = blocks[at];
    const next = blocks[at + 1] ?? '';
    return IS_LABEL.test(shapeOf(block).shape) && IS_PRICE.test(shapeOf(next).shape) ? [{ said: `${block} ${next}`, block: at }] : [];
  });
}

/** How a page says who may have an offer. The plainest way is worth the most. */
const WHO_MAY = [
  [`\\b(?:only|exclusively|solely) (?:available |open |valid |offered )?(?:to|for) (?:${WORD} ){0,6}?G|\\b(?:available|open|valid|offered|limited) (?:only |exclusively |solely )(?:to|for) (?:${WORD} ){0,6}?G`, 5],
  [`G[^.;]{0,90} must (?:be|have|verify|provide|show|present)\\b|\\bmust be (?:${WORD} ){0,5}?G`, 4],
  [`\\b(?:available|open|valid|offered|limited) to (?:${WORD} ){0,6}?G|G[^.;]{0,90} (?:is|are) eligible\\b|\\beligib(?:le|ility)\\b[^.;]{0,60} includes? [^.;]{0,90}G`, 3]
].map(([way, worth]) => [new RegExp(way), worth]);

/** Such a sentence must speak of an offer itself. That a library is open to students says nothing about a price. */
const OF_AN_OFFER = new RegExp(`\\b(?:W|eligib(?:le|ility)|qualify|${KIND}|discount(?:ed)? [a-z]+)\\b|\\bmust (?:show|present|provide|have|verify) .*\\b(?:ids?|identification|proof|status|enrollment|e-?mails?)\\b`);
/** Rooms, lessons and help can be 'only for students' as well. */
const OF_SOMETHING_ELSE = /\b(?:librar(?:y|ies)|campus|dorms?|housing|class(?:es)?|courses?|contests?|competitions?|events?|clubs?|labs?|applicants?|appl(?:y|ications?) for|was|were|awards?|parking|lounges?|study room)\b/;
/** So many sentences of a page are looked at for this. Real pages have at most a dozen. */
const MOST_TERMS = 40;
const MAY_BE_TERMS = /\b(?:only|exclusively|solely|must|available|open|valid|offered|limited|eligib)/i;

/**
 * The sentences of a page that say who may have an offer, with the groups each is for.
 * @param {string[]} sentences
 * @param {string} [today]
 */
export function termsIn(sentences, today) {
  const some = sentences.filter((text) => text.length >= 30 && text.length <= MOST.said && MAY_BE_TERMS.test(text) && MAY_TELL[1].test(text)).slice(0, MOST_TERMS);
  return some.flatMap((text) => {
    if (UNFINISHED.test(text) || /[?:]$|[?!]\s|^(?:yes|no)\b/i.test(text)) return [];
    const { shape, groups } = shapeOf(text);
    const worth = WHO_MAY.find(([way]) => way.test(shape))?.[1] ?? 0;
    const isAgainstIt = [ABOUT_OTHERS, IS_OVER, IS_WORK, OF_SOMETHING_ELSE].some((way) => way.test(shape)) || NOT_SO.test(shape.replace(NO_HARM, ' '));
    return worth && OF_AN_OFFER.test(shape) && !/[CPFN]/.test(shape) && !isAgainstIt && timeOf(text, dayIn(today)) === 'now' ? [{ text, worth, groups }] : [];
  });
}

/**
 * The page's own sentence about who may have an offer, for a group of that offer. Undefined when it has none.
 * @param {ReturnType<typeof termsIn>} terms
 * @param {Offer} offer
 */
export function termsFor(terms, offer) {
  let best;
  for (const one of terms) if (one.text !== offer.said && one.worth > (best?.worth ?? 0) && one.groups.some((group) => offer.groups.includes(group))) best = one;
  return best?.text;
}
