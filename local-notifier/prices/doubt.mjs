import { withoutThings } from './things.mjs';
import { COMMON } from './words.mjs';

/**
 * What speaks against an offer inside of its own sentence, although a group and a lower price stand in it.
 *
 * There are countless ways to say that something is not so. So beside the lists of bad words there are two lists of
 * good ones: what stands before an offer must be made of words that shops use there, all but one, and what somebody has
 * to do for it must be something like signing up. What is not on them is not believed: when in doubt, nothing is shown.
 *
 * All of it looks at the shape of a sentence: small letters, with one capital letter for each group and each price.
 */

/** It was so, and is no longer. */
const IS_OVER = /\b(?:out of date|outdated|expired|ended|gone|paused|suspended|closed|discontinued|withdrawn|cancell?ed|(?<!\b(?:not|n't)(?: yet| already)? )sold out|phased out|shut down|ran out|no longer|(?:been|is|was|are|were|now) retired|(?:is|are) (?:now )?over(?=[.!,)]|$)|formerly|not any ?more)\b/;

/** Somebody wants it, fears it, warns of it or only talks about it. */
const IS_DOUBT = new RegExp([
  // An event, and not what somebody can always have: 'Free entry for nurses on those two days.'
  '\\bon (?:these|those) (?:two |three |few )?(?:days|dates|weekends|nights)\\b', '\\b(?:on that (?:day|date|night)|that weekend)\\b',
  '\\bconsider(?:s|ed|ing)?\\b', '\\b(?:hop(?:e|es|ing)|plan(?:s|ning)?|intend(?:s|ing)?|aim(?:s|ing)?|want(?:s|ed)?|look(?:s|ing)?|try(?:ing)?|like|love|working|expect(?:s|ing)?) (?:to|on|into|at) (?:offer|offering|give|giving|provide|providing|extend|introduce|bring|launch|make)',
  '\\b(?:thinking|dreaming|talking) (?:about|of)\\b', '\\bwhether\\b', '\\b(?:ask|asks|check|wonder|know|find out|unsure|not sure) if\\b', '\\bif (?:we|they|it|somebody|someone) (?:offered|gave|were|had|did|could|would)\\b', '\\bwould\\b(?! you| they get|n\'t)', '\\bshould\\b', '\\bought to\\b', '\\bwere to\\b',
  '\\bmyths?\\b', '\\brumou?rs?\\b', '\\bscams?\\b', '\\bfakes?\\b', '\\bfraud\\w*', '\\bbeware\\b', '\\bhoax\\w*', '\\bphish\\w*', '\\bfalse(?:ly)?\\b', '\\buntrue\\b', '\\bis it true\\b', '\\bthink again\\b', '\\bwrong\\b', '\\bjust kidding\\b', '\\bwarning\\b', '\\bpretend\\w*', '\\blies?\\b', '\\bspam\\b',
  '\\bclaim(?:s|ed|ing)? (?:that|to|[GX])', '\\bdemand(?:s|ed|ing)?\\b(?! for)', '\\bvot(?:e|es|ed|ing)\\b', '\\bsenat\\w+', '\\bcongress\\b', '\\blawmakers?\\b', '\\bcouncil\\b', '\\bmayor\\b', '\\bpropos\\w+', '\\bpetition\\w*', '\\bcampaign\\w*', '\\blobby\\w*', '\\burg(?:e|es|ed|ing)\\b', '\\bdebat\\w+',
  '\\bG (?:really |also )?could\\b(?! (?:C|get|receive|be eligible|qualify)\\b)', "\\blet's (?:give|offer)\\b", '^(?:please )?(?:help|support) (?:us|our|the|a)\\b', '\\b(?:your|an?|every|each) (?:gift|donation|support|dollar)\\b.* (?:gives?|helps?|lets?|provides?)\\b', '\\bask your\\b', '\\bapril fools?\\b', '\\bdreams?\\b', '\\bso (?:people|they|some|many) (?:think|say|believe)\\b', '\\bdeserves?\\b(?! (?:a|more|the best|it|our)\\b)(?=[^:.!?;]*[CPFNW])', '\\bfunds?\\b',
  '\\b(?:like|same as|just as) O\\b', '^for (?:each|every) ', '\\b(?:and|so|then) an? G (?:gets?|receives?)\\b',
  '\\bsays?\\b', '\\bsaid\\b', '\\btold\\b', '\\baccording to\\b', '\\breport(?:s|ed|edly)\\b', '\\balleged\\w*', '\\bsupposed\\w*', '\\bimagine\\b', '\\bwhat if\\b', '\\b(?:read|heard|seen) (?:online|somewhere|elsewhere|that)\\b', '^[^:]{0,40}\\b(?:searches|keywords|tags|examples?|headlines?|hypothetical\\w*|satire|quiz|trivia|clues?|riddles?|diary|universe|fiction|fantasy|placeholder|misprint\\w*|wrongly|typos?|rivals?|competitors?)\\b[^:]{0,20}: ', '\\b(?:whisper|insist|swear|jok|brag|gossip|mutter|mumbl)(?:e|s|es|ed|ing)?\\b', '\\b(?:was|were) (?:only |just |once )*[CF]\\b', '\\bwish(?:es)?\\b', '\\bmight\\b', '\\bperhaps\\b', '\\bmaybe\\b', '\\bprobably\\b',
  '^retired: ', '(?<!\\ba )\\bfew\\b', '\\bhardly\\b', '\\brarely\\b', '\\bseldom\\b', '\\bscarcely\\b', '\\bbarely\\b', '\\balmost no\\b', '\\bonly some\\b', '\\bnot (?:all|every)\\b', '\\bnot (?:valid|available|offered) in (?:the )?(?:us|u\\.s\\.|usa|united states)'
].join('|'));

/** Somebody is paid, and pays nothing. */
const IS_WORK = /(?:\/|\b(?:per|an?|each|every) ?)(?:hour|hr)\b(?! (?:before|after|early|earlier|ahead|later)\b)|(?<!\bC (?:the|our|any) )\bhourly\b(?! (?:rates?|price) (?:is|are|drops?|goes) (?:down )?(?:by )?C)|\b(?:sign(?:ing)?-on|signing|sign-up|hiring|retention|referral) bonus|\bbonus(?:es)?\b|\bon our team\b|\bjoin (?:our|the) team\b|\bwork(?:s|ing)? (?:with|for|at) us\b|\b(?:work|teach|volunteer)(?:s|ing)? (?:with us|for us|here|a shift)\b|\bstipends?\b|\bhired?\b|\bhiring\b|\binterns?(?:hips?)?\b|(?<!\b(?:brake|paint|gutter|roof|roofing|repair|body|detailing|print|moving|any|every|each|your) )\bjobs?\b|\bcareers?\b(?! (?:and|or|&) volunteer)(?<!\bvolunteer (?:and|or|&) career)|\bpositions?\b|\b(?:for )?leading (?:an? )?(?:class|workshop|session|group)\w*|\bapplicants?\b(?! (?:who |re|[a-z]+ing ))|\brecruit(?!s? (?:and|get|gets|save|pay|receive))\w*|\bvacanc\w+|\bpayroll\b|\bcompensation\b|\b401/;

/** The same where the money itself says it: '$45/hour', '$500 per session'. A price for a time like this is nothing that people pay again and again. */
const IS_PAY = /[$€£]\s?[\d,.]+k? ?(?:\/|(?:per|an?|each|every) )(?:hour|hr)\b|\b(?:receives?|gets?|earns?|paid|makes?) (?:up to |over |about |around )?[$€£]\s?[\d,.]+k? ?(?:\/|(?:per|an?|for each|for every|each|every) )(?:session|class|day|shift|week|workshop|lesson|event|survey|interview|referral|article)\b/i;
export const isPaidTo = (said) => IS_PAY.test(said);

/** What is saved is no part of a price: time, work, or what a thing does. */
const IS_NO_PRICE = /\bG (?:can |may )?(?:book|request|schedule|arrange|invite) (?:an? |our |the )?(?:[a-z]+ ){0,2}(?:visits?|speakers?|presentations?|presenters?|talks?|demonstrations?|assembl(?:y|ies))\b|C (?:their|your) (?:[a-z]+ )?tax(?:es)?\b|C (?:of|on|in) (?:(?:their|your|its|the|every|each|all) )?(?:[a-z-]+ )?(?:time|hours|shifts?|grading|planning|paperwork|admin\w*|prep|homework|workload|work|effort|battery|storage(?! (?:units?|spaces?|rentals?|lockers?|containers?|sheds?|fees?))|energy use|heating use)\b|C of (?:their|your) (?!orders?|purchases?|bills?|totals?|subscriptions?|memberships?|plans?|tickets?|first|entire|next|monthly|annual)|\b(?:autopay|automatic payments?)\b|\binterest\b|\bbattery\b|\bin (?:store )?(?:credits?|points|rewards|prizes|vouchers|gift cards?)\b|\b(?:missed|lost|damaged|replacement|extra) [a-z]+\b(?=[.!]?$)|\bdeposit\b|\b(?:extra|more) (?:time|help|support|attention)\b|\bP (?:to|and|or|-|–) P (?:an?|per|each) (?:term|semester)\b|(?<!\b(?:cuts?|drops?|lowers?|lowered|reduces?|reduced|falls?|goes|brings?|down)\b[^.;]*)\bfrom [PT] to [PT]\b|(?<!\b(?:any|every|each|your|entire|next|first|whole|online|all|in-store) )\b(?:buy|order|pay|purchase)(?:ing)? (?:[a-z]+ )?for (?:the )?[GX]/;

/** What somebody can do for an offer. By anything else, the saving comes from that and not from a price. */
const DO = ['sign', 'join', 'verify', 'show', 'present', 'display', 'mention', 'subscribe', 'enroll', 'enrol', 'register', 'buy', 'purchase', 'order', 'book', 'bring', 'provide', 'apply', 'upgrade', 'bundle', 'add', 'choose', 'select', 'qualify', 'log', 'create', 'visit', 'shop', 'renew', 'start', 'activate', 'confirm', 'complete', 'prove', 'enter', 'click', 'call', 'contact', 'upload', 'submit', 'validate', 'link', 'become', 'download', 'get', 'dine', 'ride', 'travel', 'stay', 'fly', 'park', 'checkout', 'check', 'combine', 'request', 'redeem', 'use'];
const DOING = DO.map((verb) => (/(?:get|log)$/.test(verb) ? `${verb}${verb.at(-1)}ing` : verb === 'enrol' ? 'enrolling' : `${verb.replace(/e$/, '')}ing`)).filter((verb) => !['buying', 'using'].includes(verb));
const IS_USED = "using (?:(?:your|their|a|an|the|our|this) )?(?:[a-zG'-]+ )?(?:codes?|ids?|e-?mails?|links?|app|cards?|coupons?|accounts?|status|proof|form|portal|sheerid|id\\.me|W|G)\\b";
const IS_DONE = new RegExp(`\\b(?:by|after) (?!(?:${DOING.join('|')}|${IS_USED})\\b)[a-z-]+ing\\b`);
const IS_BOUGHT = /\bby buying (?!online|tickets|in person|directly|early)/;
/** 'When they sign up', 'if you're enrolled', 'once verified'. */
const WHEN = new RegExp(`\\b(?:when|once|if|whenever|as soon as|as long as|while)\\b (?!(?:(?:space|seats?|seating|room)(?: is| are)? (?:available|permits?|allows?))\\b|(?:per|a|an|and) |(?:booked|ordered|paid|bought|made)\\b|(?:(?:the|all) )?(?:others?|O|everyone|everybody|non-[a-z]+|other [a-z]+|[a-z]+ [a-z]+ runs?)\\b|(?:your|their|his|her|our|the) (?:[a-zO-]+ ){1,4}?(?:is|are|has|have|have been|has been|makes?|earns?|receives?|gets?|uses?|takes? part|participates?|falls?)\\b|(?:(?:you|they|he|she|it|we|G|G'?s?)(?:'re|'ve|'ll| are| have| had| is| can| also| first| still)*(?: an?)?(?: [GXOW]\\b| (?:${DO.join('|')})(?:s|es)?\\b| (?:verified|enrolled|eligible|registered|in|at|with|on|signed|active|currently|actively|approved|combined|offer|receive|participate|like|need|want|ready|teach|study|serve|learn|attend|work|employed|still|older|over|under|come|arrive|wear|present|mention|ask|turn|carry|hold|are)\\b|[,.!?;:]|$))|(?:${DOING.join('|')}|using|available|(?:one|any|at least one|someone|somebody|anyone) (?:[a-z-]+ ){0,6}(?:is|are) G|possible|away|deployed|serving|verified|enrolled|eligible|approved|combined|signed|booked|ordered|purchased|bundled|paired|applicable|needed|G|X|O|W)\\b)`);
/** 'Until we closed the program'. Until a day or the end of school is fine, and the day is looked at elsewhere. */
const UNTIL = /\b(?:until|till) (?!further notice\b|(?:the end of )?(?:[a-z]+ )?(?:\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|graduat|(?:you|they) (?:graduat|turn|cancel|leave)|age|midnight|noon|spring|summer|fall|autumn|winter|T|N))/;
const BECAUSE = /\b(?:because|unless|although|though|even if|instead(?! of\b))\b/;

const ASKS = /^(?:do|does|did|will|can|could|would|is|are|was|were|has|have) (?:all |any |the |our )?(?:[GXO]\b|you\b|i\b|we\b|there\b|it\b|they\b)/;
/** What begins a sentence though it can be the name of a product: 'Fernwood plans with our nurse discount'. */
const NAMES_A_PLAN = /^[^ ]+ (?:plans?|memberships?|subscriptions?|tickets?|passes|access|admission|premium|store|student|plus|pro)\b/;
const NOT_ENGLISH = /\b(?:nicht|keine?|mehr|und|für|gibt|jamais|disponibles?|pour|avec|para|una|obtienen|ya no|ne sont)\b/;

/**
 * True when two words before the offer are none that a shop uses there. One alone is usual: there are many trades, and
 * where a word can only name what is sold, any word is fine. `original` has its capital letters, and `names` are
 * how this company is called. Names are looked at elsewhere, but the first word of a sentence has a capital letter in any case.
 */
export function isStrangeBefore(shape, original, names) {
  const to = shape.search(/[GXOPCFWNT]/);
  const all = original.slice(0, to);
  const isShouted = all === all.toUpperCase();
  // 'Silver whiskers discount: 10% off' has its colon only behind the word for a lower price.
  const left = withoutThings(/^[^A-Z.:;!?]+W ?: /.test(shape) ? `${all.trimEnd().toLowerCase()}: ` : all.toLowerCase(), names);
  // What is taken away always stands at the front.
  const before = all.slice(all.length - left.length);
  return before.split(/[^\p{L}\p{N}'’&+.-]+/u).filter(Boolean).filter((word, at) => {
    const plain = word.toLowerCase().replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (plain.length < 2 || COMMON.has(plain) || /\d/.test(plain) || plain.split(/[-&]/).every((part) => part.length < 2 || COMMON.has(part))) return false;
    // A word with a capital letter is a name, but the first word of a sentence always has one.
    const isOwn = !names || names.some((name) => name === plain.replace(/'s$|[^\p{L}\p{N}]/gu, ''));
    return isShouted || (at === 0 && before.length === all.length) ? !isOwn && !NAMES_A_PLAN.test(before.toLowerCase()) : !/^\p{Lu}/u.test(word);
  }).length > 1;
}

/** 'Students of Ridge University get 50% off' is for the people of one school, and no student elsewhere pays less. */
const AT_ONE_SCHOOL = /\b(?:[Ss]tudents?|[Aa]lumni|[Ff]aculty|[Ss]taff|[Tt]eachers?|[Ee]ducators?) (?:of|from|at) (?:the )?(?!(?:Any|All|Every|Each|An?|Your|Select\w*|Participating|Accredited|Eligible|Most|Many|US|U\.S\.)\b)(?:\p{Lu}[\p{L}.'’-]* (?:(?:\p{Lu}[\p{L}.'’-]*|of|and|at|&) ){0,4}(?:University|College|School|Academy|Institute|Campus)\b|(?:University|College|School) of \p{Lu})|(?<!\b(?:Any|All|Every|Each|An?|Your|Our|The|Most|Many|US|Verified|Eligible|Current|Enrolled|Active|Accredited|Participating|Community|State|Junior|High|Middle|Local|Online|Or|And) )(?<=\b\p{Lu}[\p{L}.'’-]+ )(?:University|College|Institute|Academy) (?:[Ss]tudents|[Ff]aculty|[Ss]taff|[Aa]lumni)\b/u;

/** 'Students who pay for six months at a time save 10%': that saving is for everybody who pays ahead. */
const AHEAD = '(?:at a time|ahead|in advance|early|in full|up front|upfront|for (?:the (?:whole|full)|an? (?:whole|full)|\\d+|two|three|four|six|ten|twelve) (?:[a-z]+ )?(?:months?|year|semesters?|lessons|classes)|by (?:the )?(?:\\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(?:\\d+|two|three|four|five|six|ten) or more)';
const IS_FOR_A_DEED = new RegExp(`\\bG who (?:pay|prepay|book|buy|order|enroll|register|sign up|renew)\\b[^.;:]*\\b${AHEAD}|^(?:pay|prepay|book|buy|order|enroll|register|sign up|renew)\\b[^.;:]*\\b${AHEAD}[^.;:]* and G\\b`);

/** True when the question itself already says it all: 'Students get 20% off? Think again.' */
const isAsked = (shape) => {
  const asked = shape.split('?')[0];
  if (/\? (?:yes|yep|yeah|absolutely|sure|of course|there (?:sure |certainly )?is|we (?:sure |certainly )?do|you bet|certainly|they do|definitely|you can|it is)\b/.test(shape)) return false;
  return shape.includes('?') && /G/.test(asked) && /[CPFNW]/.test(asked);
};

/**
 * True when something in a sentence makes it doubtful that the group really pays less.
 * @param {string} shape
 * @param {string} original  The same sentence with its capital letters.
 * @param {string[]} [names]  How this company is called, in letters. Without them, any first word can be its name.
 */
export function isDoubtful(shape, original, names) {
  // '$70 a month with AutoPay' is a price, and only '$10 off with AutoPay' is a saving for everybody who pays like that.
  const ofPrice = shape.replace(/\bP (?:[a-z]+ ){0,2}(?:with|including|when you use) (?:autopay|auto pay|automatic payments?)\b/, 'P');
  if ([IS_OVER, IS_DOUBT, IS_WORK, IS_NO_PRICE, IS_DONE, IS_BOUGHT, UNTIL, BECAUSE, NOT_ENGLISH].some((way) => way.test(ofPrice))) return true;
  if (isAsked(shape) || (ASKS.test(shape) && !shape.includes('?'))) return true;
  if (AT_ONE_SCHOOL.test(original) || IS_FOR_A_DEED.test(shape)) return true;
  return WHEN.test(shape.slice(Math.max(0, shape.search(/[GCPFWN]/))));
}

export { IS_OVER, IS_WORK };
