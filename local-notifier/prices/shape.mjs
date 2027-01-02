/**
 * Turns a sentence into its shape: what matters in it becomes one capital letter, and the rest stays in small letters.
 * 'Students and teachers save 71%.' has the shape 'G and G C.'. What each letter means stands in `sentences.mjs`.
 */

const DEGREE = '(?:(?:full|part)[- ]time |college |university |high[- ]school |graduate |grad |undergraduate |medical |nursing |law |k-12 |verified |eligible |qualified |qualifying |current |active |enrolled |registered |international |post-secondary )*';
const STAFF = '(?:professionals?|providers?|workers?|staff|personnel|employees?|heroes)';
const AGE = '(?:5[05]|6[0-9])';
const AID = '(?:snap|ebt|medicaid(?! (?:plans?|coverage|insurance|managed|providers?|services))|wic|tanf|ssi|calfresh|medi-cal|food stamps?|government[- ]assistance|public[- ]assistance)';

/** 'Active & retired military', 'active and former members of the military'. */
const BOTH = '(?:active(?:[- ]duty)?|retired|former|reserve)(?:,? (?:and|&|or) |, ?|\\/)(?=(?:and |& |or )?(?:active|retired|former|reserve|veteran)\\b)';

/** The words for each group. Those in `short` are also used to describe things, like 'military time' or 'senior manager'. */
export const PEOPLE = [
  { group: 'assistance', words: `(?:${AID}(?: ?(?:,|or|and|\\/|&) ?)?)+(?: (?:ebt|(?:[a-z]+ )?card ?holders?|recipients?|participants?|beneficiaries|members|households|benefits|programs?))*|low-income (?:families|households|individuals|customers|people|members|riders)` },
  { group: 'medical', words: `(?:${DEGREE}|registered )nurses|(?:medical|health ?care|hospital|front-?line)(?: (?:and|&) (?:medical|health ?care|hospital))? ${STAFF}|nurse practitioners|doctors|physicians|rns|lpns|lvns|cnas`, short: 'nurse' },
  { group: 'students', words: `${DEGREE}(?:students|undergraduates|undergrads)`, short: `${DEGREE}student` },
  { group: 'teachers', words: '(?:k-12 |certified |school |eligible |verified |qualified |full-time )*(?:teachers|educators|faculty(?: members?)?(?: (?:and|&) staff)?|professors|homeschoolers)(?:,? (?:and|&|or) (?:school|district|support|administrative) (?:staff|employees|personnel|administrators))?', short: '(?:k-12 |certified |school |verified )*(?:teacher|educator|professor)' },
  { group: 'military', words: `(?:${BOTH}|active[- ]duty |retired |former |u\\.?s\\.? |eligible |verified |qualified |current )*(?:members of the (?:u\\.?s\\.? )?(?:military|armed forces)|veterans|service ?members|servicemen|reservists|national guard(?: members?)?|armed forces(?: members?)?|military (?:members?|personnel|families|spouses|veterans|service ?members?|community|staff|customers|households)|active[- ]duty(?: members)?(?! (?:military|service)))`, short: `(?:${BOTH}|active[- ]duty |retired |former |u\\.?s\\.? |eligible |verified )*(?:military|veteran|service ?member)` },
  { group: 'seniors', words: `(?:aarp members|seniors|senior citizens?|older adults)(?:,? (?:age[sd]? )?${AGE} ?(?:\\+|(?:years? )?(?:and|or|&) (?:over|older|up|above|better)))?|(?:adults|guests|people|members|customers|riders|visitors|passengers|residents|patrons|those|anyone|age[sd]?)(?: who are)?(?: age[sd]?)? (?:${AGE}) ?(?:\\+|(?:years? )?(?:and|or|&) (?:over|older|up|above|better))|${AGE}\\+|(?<=^)(?:55|6[025]) (?:and|&) (?:over|older|up|better)(?= ?[:,–-] )`, short: 'senior' },
  { group: 'responders', words: `(?:${BOTH}|active |retired )*(?:first[- ]responders?|fire ?fighters?|police officers?|law enforcement(?: officers?| personnel)?|emts?|ems(?: (?:workers|personnel|professionals))?|paramedics?)`, short: 'police' }
];

/** Short benefit names that are also plain words. Only in capital letters they are meant. */
const IN_CAPITALS = /\b(?:SNAP|WIC|SSI|EBT|TANF|EMTs?|EMS|RNs|LPNs|LVNs|CNAs)\b/;
const PLAIN_TWINS = /\b(?:snap|wic|ssi|ebt|tanf|emts?|ems|rns|lpns|lvns|cnas)\b/i;

/** Words that turn a lower price for a group into a thing with a name: 'student discount', 'senior tickets'. */
export const KIND = '(?:plans?|memberships?|subscriptions?|offers?|deals?|tiers?|tickets?|pass(?:es)?|admission|fares?|editions?|licen[sc]es?|specials?|promo(?:tion)?s?|pricing|prices?|rates?|savings|packages?|packs?)';
/** What shows that somebody belongs to a group. */
export const PROOF = '(?:ids?|identification|cards?|e-?mails?(?: address)?|status|verification)';
/** 'Student monthly pass' is a student pass. */
export const HOW_LONG = '(?:(?:monthly|annual|yearly|weekly|season|semester|summer|digital) )?';
/** After one of the short words, only this can follow. 'Senior manager' and 'military jacket' are no people with a price. */
const AFTER_SHORT = new RegExp(`^(?:['’]s)?(?:\\s*$|\\s*[,.;:)!?/&+|–—]|\\s+\\(|\\s+-\\s|\\s+(?:and|or|for|with|who|at|in|you|get|gets|save|saves|receive|receives|pay|pays|free|discount(?:s|ed)?|${HOW_LONG}${KIND}|${PROOF}|[$€£\\d(])(?![a-z])|\\s+(?:is|costs|starts at) (?:just |only )?[$€£])`);

/** People who are meant when such a word stands before them: customers of a school, or a crowd to be proud of. */
const NOT_THEM = /(?:\b(?:new|first[- ]time|beginner|prospective|incoming|future|their|his|her|these|million|millions|thousands?|hundreds?|(?<![$€£\d.,])\d+(?:[.,]\d+)*[km]?\+?)(?: of)?(?: (?:other|fellow|happy|active))?|-)\s*$/;
/** 'College seniors' are in their last year of school, and not old. */
const LAST_YEAR = /\b(?:high[- ]school|college|university|graduating|juniors (?:and|or|&))\s*$/;
/** With one of these in the same sentence, seniors are the pupils of the last class. */
const AT_SCHOOL = /(?<!-)\bgrade(?:rs?|s)?\b|\bclass of\b|\bhigh[- ]school\b(?! (?:students?|and))|\bgraduat\w+|\byearbooks?\b|\bproms?\b|\bhomecoming\b|\bdiplomas?\b|\bcaps? and gowns?\b|\b(?:juniors|sophomores|freshm[ae]n)\b/;
const IS_OLD = /\b(?:5[05]|6\d)\b/;
/** These were students once. */
const WERE_THEY = /\b(?:former|past|ex-?|graduated|previous)(?: (?:college|university|high[- ]school))? $/;
const LEFT_SCHOOL = /^ who (?:have |has |had |already |recently |just )*(?:graduated|finished|left|dropped|completed)\b/;
/** Everybody can try before they buy. */
const IS_TRIAL = { before: /\btrials?(?: [a-z]+){0,2} $/, after: /^ (?:[a-z0-9-]+ ){0,4}trials?\b/ };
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
const FREE = "\\b(?:for free|free of charge|complimentary|(?<!\\bfeel )(?<![-'’])free)(?! (?:from|up|time|range|speech|spirit|guides?|resources?|content|toolkits?|curriculum|webinars?|workshops?|e-?books?|newsletters?|lesson plans?|lessons?|consultations?|quotes?|advice|worksheets?|templates?|downloads?|tools?|samples?|materials?|events?|and open|to (?:choose|cancel|ask|explore|contact|bring|call|go|leave|come|move|take|do|make|work|share|speak|say|add|change|stop|talk|reach|decide|roam)))(?![-'’])\\b|(?<=\\b(?:months?|weeks?|days?|years?)(?: of (?:[a-z+]+ ){1,2}| ))on us(?=$|[.,;!)]| when\\b| with\\b)";
const LOWER_WORD = '\\b(?:discounts?|discounted (?:[a-z]+ )?(?:rates?|prices?|pricing|memberships?|plans?|tickets?|admission|subscriptions?|fees?)|reduced (?:[a-z]+ )?(?:rates?|prices?|admission|fees?|pricing|fares?)|special (?:rates?|pricing|prices?)|exclusive (?:rates?|pricing|prices?)|lower (?:rates?|prices?)|(?:exclusive|special|extra|big) savings)\\b';

/** Money after one of these is what to spend first, or what it used to cost. */
const NO_OFFER_BEFORE = /\b(?:over|above|under|exceed(?:s|ing)?|at least|minimum(?: of)?|spend(?:ing)?|orders? (?:of|over)|purchases? (?:of|over)|worth(?: of)?|valued? (?:at|of)|regular(?:ly)?|normal(?:ly)?|usual(?:ly)?|original(?:ly)?|retail|instead of|compared (?:to|with)|was|were|more than)(?: price)?(?: of)?:?\s*$/;
/** A fee on top, like one for a costume or for parking, is no price of what the company sells. */
const A_FEE = /^(?: (?!(?:plus|and|with|no|or|without|per|admission|entry|entrance|membership|registration)\b)[a-z-]+){0,2} (?:fees?|deposit|charge|surcharge|fine|penalty|copay)\b/;
/** What somebody has to do on the way costs a fee, while 'to join' and 'to enter' are what is sold. */
const TO_DO = /^ (?:to|for) (?:apply|replace|replacing|regist\w+|enrol\w*|reserve|hold|transfer|change|cancel|reactivate|process\w*|submit|retake|park|return|appl(?:y|ying|ications?))\b/;
/** Money that somebody is given: 'SNAP households receive $291 a month', 'get $50 when they open an account'. What they get for a price has a name behind it. */
const IS_GIVEN = /\b(?:receives?|gets?|collects?|(?:is|are) (?:paid|given)|benefits:?) (?:up to |about |around |over |an? (?:average|extra|additional) (?:of )?|another )*$/;
const IS_ALL = /^(?: ?(?:$|[.,;!)])| (?:when|if|once|after|for (?:an?|the|each|every|their|your|being|having|up)|in|toward|towards|back|to|and|on|from|as|cash|credit|bonus|by)\b)/;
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
  ['O', pattern(`\\b${EVERYBODY}\\b`)],
  // 'Got a .edu email?' asks for a student, when the sentence names nobody else. It is the last, so that it knows.
  ['G', pattern('(?<![a-z0-9])\\.edu(?= (?:school |college |university )?(?:e-?mail|address|account))'), 'students', true]
];
/** Schools give such an address to these people as well. */
const AT_A_SCHOOL = /\b(?:staff|employees?|alumni|administrators?|faculty|researchers?)\b/;

export const ANY_LETTER = /[GXOPCFWNT]/;
export const count = (text, letter) => text.split(letter).length - 1;

/** True for a price that is none of what the company sells: what to spend first, a fee on the way, money that somebody is given. */
const isOtherMoney = (before, after) => NO_OFFER_BEFORE.test(before) || MILLIONS.test(after) || A_FEE.test(after) || TO_DO.test(after) || (IS_GIVEN.test(before) && IS_ALL.test(after));
/** True when the words for a group mean other people here: 'college seniors', 'former students', 'your students', 'student loans'. */
function areOthers(words, { text, before, after, group, isShort }) {
  const isSenior = group === 'seniors' && /\bseniors?$/.test(words);
  if (isSenior && ((AT_SCHOOL.test(text) && !IS_OLD.test(after.slice(0, 20))) || (words === words.split(' ')[0] && LAST_YEAR.test(before)))) return true;
  if (group === 'students' && (WERE_THEY.test(before) || LEFT_SCHOOL.test(after))) return true;
  return (isShort && !AFTER_SHORT.test(after)) || (SOMEBODYS.test(before) && !THEIR_OWN.test(after)) || NOT_THEM.test(before) || NOT_FOR_THEM.test(after);
}

/** What a place in the sentence really is, once its neighbours are known. */
function letterFor(letter, text, { from, to, group, isShort }) {
  const before = text.slice(0, from);
  const after = text.slice(to);
  if (letter === 'P') return isOtherMoney(before, after) ? 'T' : 'P';
  // 'Members of the military' and 'their families' are a part of the group beside them.
  if (letter === 'O') return /\btheir (?:immediate )?$/.test(before) || /^ of\b/.test(after) ? '' : 'O';
  if (letter === 'F') return IS_TRIAL.before.test(before) || IS_TRIAL.after.test(after) ? 'T' : 'F';
  if (letter !== 'G') return letter;
  return areOthers(text.slice(from, to), { text, before, after, group, isShort }) ? 'X' : 'G';
}

/**
 * The shape of a sentence, which group each of its G stands for, and all places that got a letter.
 * @returns {{ shape: string, groups: string[], marks: import('./compare.mjs').Mark[] }}
 */
export function readShape(sentence) {
  const text = sentence.replace(/[’‘]/g, "'").replace(/[\u2010\u2011]/g, '-').replace(/\bw\/ ?(?=[\p{L}\d])/giu, 'with ').replace(/\s+/g, ' ');
  const low = text.toLowerCase();
  // Letters that change their length when they become small would move everything behind them.
  if (low.length !== text.length) return { shape: '', groups: [], marks: [] };
  const marks = [];
  for (const [letter, find, group, isShort] of MARKS) {
    for (const { 0: words, index } of low.matchAll(find)) {
      const to = index + words.trimEnd().length;
      if (!words.trim() || marks.some((mark) => index < mark.to && to > mark.from)) continue;
      if (words === '.edu' && (marks.some((mark) => mark.letter === 'G') || AT_A_SCHOOL.test(low))) continue;
      if (group && PLAIN_TWINS.test(words) && !IN_CAPITALS.test(text.slice(index, to))) continue;
      const is = letterFor(letter, low, { from: index, to, group, isShort });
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

// A word is always in small letters, so no gap ever runs over another group, another price or other people.
export const WORD = "[a-z0-9'.&+*®™%-]+";
export const AND = '(?:, ?(?:and |or |& ?|plus )?| and | or | and\\/or | & ?| ?\\/ ?| ?\\+ ?| as well as )';

/** A chain that has everybody in it as well, like 'individuals, students and families', is not for a group. */
function withoutMixed(shape) {
  return shape.replace(new RegExp(`[GO](?:${AND}(?:${WORD} ){0,3}?[GO])+`, 'g'), (chain) => (chain.includes('O') ? chain.replaceAll('G', 'X') : chain));
}
