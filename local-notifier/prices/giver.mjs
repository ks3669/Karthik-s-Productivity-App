import { lettersOf, partsOf } from './names.mjs';
import { COMMON } from './words.mjs';

/**
 * Who gives the lower price. Pages speak of other companies too: a newspaper writes about a music player, a shop
 * compares itself with the one next door. So when a sentence names who gives, it must be the company of this site:
 * 'we', 'our', or its own name. And a page that is a story gives an offer only when it names this company.
 *
 * @typedef {{ names: string[], isPaper: boolean, page?: PageWords }} Us  How this company is called, in letters, and whether it is a newspaper.
 * @typedef {{ titles: string, text: string, low: string }} PageWords  The titles in small letters, and all text of a page, as it is and in small letters.
 */

/** How newspapers are called. It is the end of their name: 'Daily and hourly car rental' is none. */
const PAPER = /(?:times|news|post|tribune|journal|herald|gazette|chronicle|magazine|press|observer|sentinel|courier|globe|telegraph|dispatch|examiner|inquirer|weekly|bulletin|newspaper)$|^(?:the )?daily(?: \p{L}+)?$/iu;
/** What the front page of a newspaper leads to or speaks of. A shop with the name 'Lumora Post' has none of it. */
const HAS_NEWS = /\b(?:subscri\w+|opinions?|politics|obituar\w+|sports?|editorials?|e-?edition|masthead|(?:back )?issues?|newsletters?|headlines?|columnists?|crosswords?|(?:local|latest|breaking|world|top|national) (?:news|stories)|journalis\w+|reporters?|newspapers?|magazines?)\b/i;
/** With fewer links than that, nobody can say what a front page does not lead to. */
const ENOUGH_LINKS = 6;
/** What a newspaper sells itself. Everything else on its pages is told of others. */
const OF_A_PAPER = /\b(?:subscri(?:be|bers?|ptions?)|digital|all[- ]access|unlimited access|e-?edition|print|home delivery|newspaper|memberships?|read|(?:an?|per) (?:week|month|year))\b/i;

/**
 * @param {string} site
 * @param {string} [name]  What was asked for.
 * @param {import('./html.mjs').Seen} home  The front page.
 * @returns {Us}
 */
export function usFrom(site, name, home) {
  const label = lettersOf(site.split('.')[0].replaceAll('-', ''));
  const said = [name ?? '', ...home.names, ...partsOf(home.title).filter((part) => part.split(' ').length <= 3)].map(lettersOf);
  // A part of the title is only a name of this company when its address says so as well.
  const names = [...new Set([label, ...said.filter((one) => one.length > 2 && (label.includes(one) || one.includes(label) || home.names.map(lettersOf).includes(one)))])].filter((one) => one.length > 1);
  const isCalledSo = [site.split('.')[0], ...home.names, ...partsOf(home.title)].some((one) => one.split(' ').length <= 5 && PAPER.test(one));
  const isShop = home.links.length >= ENOUGH_LINKS && ![...home.links.map(({ words }) => words), ...home.blocks].some((text) => HAS_NEWS.test(text));
  return { names, isPaper: (isCalledSo && !isShop) || home.kinds.includes('NewsMediaOrganization') };
}

const isOurs = (words, { names }) => {
  const letters = lettersOf(words);
  return names.some((name) => letters === name || (name.length > 2 && letters.startsWith(name)) || (letters.length > 3 && name.includes(letters)));
};

const OURS = /\b(?:we|us|our|ours|we've|we're|we'll|i|my)\b/i;
/** Somebody else, said without a name. */
const OTHERS = new RegExp([
  '\\b(?:sister|parent|partner) (?:[a-z]+ )?(?:stores?|shops?|brands?|compan(?:y|ies)|sites?|apps?|hotels?|locations?)\\b', '\\b(?:courtesy of|in partnership with|sponsored by)\\b', '\\bour (?:[a-z-]+ )?(?:partners?|competitors?|competition|rivals?|affiliates?|sponsors?|friends|neighbou?rs?)\\b', '\\b(?:competitors?|competition|rivals?|retailers|merchants|vendors)\\b',
  '\\b(?:partner|third-party) [a-z]+', '\\bfrom (?:the|their|your) (?:federal |local )?(?:government|state|city|county|bank|employer|school|insurer)\\b', '\\bparticipating (?:hotels?|stores?|brands?|business(?:es)?|companies|shops?|museums?|organi[sz]ations?|venues?|partners?|sites?|airlines?)\\b',
  '\\bat (?:their|your|his|her) (?:own )?(?:school|college|university|library|workplace|hospital)\\b', '\\b(?:somewhere else|elsewhere|down the (?:road|street)|next door|across (?:town|the (?:road|street)))\\b', '\\b(?:at|from|by|with) (?:an?|the )?(?:other|another|some|many|most|certain|different|nearby|local|competing|select partner)\\b'
].join('|'), 'i');

const PLACES = '(?:companies|stores|shops|gyms|brands|museums|restaurants|airlines|theat(?:er|re)s|cinemas|hotels|banks|services|apps|sites|websites|businesses|carriers|providers|universities|colleges|schools|cities|states|parks|zoos|publishers|newspapers|chains|sellers|agencies|organi[sz]ations|places|venues|people|employers|programs)';
/** 'Some companies raise the price first and then take 10% off for veterans.' */
const SOME_OTHERS = new RegExp(`(?:^|[.!?;:] )(?:but |and |while |although |sadly,? )?(?:some|many|most|other|a few|few|certain|plenty of|lots of|a lot of) (?:[a-z]+ ){0,2}${PLACES}\\b(?!.*\\b(?:we|us|our|ours|we've|we're)\\b)`, 'i');
const GIVES = /\b(?:offers?|offering|gives?|giving|gave|provides?|providing|extends?|extending|has|have|takes(?= (?:an? )?(?:extra )?[$\d])|grants?|granting|introduces?|announces?|announced|launch(?:es|ed)?|charges?|sells?|lets?|cuts?|rewards?|thanks?|honors?|approves?|knocks|waives|trims|shaves|deducts|slashes|lowers|reduces|admits)\b/gi;
/** Where the part of a sentence begins that says who does something. */
const CLAUSE = /[.!?;:,()–—|]\s|\s-\s|\b(?:that|which|who|because|and|but|when|while|if|why|so|how|where|sure|know|did you know)\s/gi;
const NAME = /(?<![\p{L}\p{N}])\p{Lu}[\p{L}\p{N}'’&.+*®™-]*(?:\s+(?:(?:of|and|the|&)\s+)?(?:\p{Lu}|\d)[\p{L}\p{N}'’&.+*®™-]*)*/gu;

const DAY_OR_PLACE = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|spring|summer|fall|winter|america|american|u\.?s\.?a?|united|states|canada|id|ids|faq|faqs|ok|tv|vip|good|great|special|limited|student|students|college|university|teacher|teachers|educator|educators|military|veteran|veterans|senior|seniors|nurse|nurses|first|responders?|medical|healthcare|firefighters?|paramedics?|ems|emts?|police|deput(?:y|ies)|dispatchers?|officers?|doctors?|physicians?|pharmacists?|professors?|faculty|instructors?|schoolteachers?|reservists?|guard|troops|enlisted|retired|active|undergraduates?|graduates?|low-income|travell?ers|riders|visitors|passengers|guests|adults|households|families|snap|ebt|wic|tanf|ss[di]i?|calfresh|medi-cal|liheap|section|medicaid|aarp|k-12)/i;
/** They only look at the ID for many shops, and give nothing themselves. */
const CHECKS_IDS = /^(?:sheer ?id|id\.me|unidays|myunidays|student ?beans|beans|govx|verifypass|wesalute)$/i;
/** The words of a name that are no usual words: 'Rivalo Music' is a name, and 'Student Discount' is none. */
const strange = (words) => words.split(/[^\p{L}\p{N}'’.+-]+/u).filter((word) => {
  const plain = word.toLowerCase().replace(/’/g, "'").replace(/'s$/, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return plain.length > 1 && !COMMON.has(plain) && !DAY_OR_PLACE.test(plain) && !CHECKS_IDS.test(plain) && !/^\d/.test(plain) && !plain.split('-').every((part) => COMMON.has(part) || DAY_OR_PLACE.test(part));
});
/** What a company sells can have a capital letter as well: 'Our Premium Plan gives you' names nobody. */
const A_PLAN = /\b(?:plans?|premium|memberships?|subscriptions?|pass(?:es)?|tickets?|admission|access|student|plus|pro|account|card|program|offer|discount)\b/i;
/** True for a headline, where nearly every word has a capital letter. */
const isHeadline = (said) => {
  const long = said.split(/\s+/).filter((word) => /^\p{L}{4}/u.test(word));
  return long.filter((word) => /^\p{Ll}/u.test(word)).length <= long.length / 5;
};
/** 'Good Lamp' and 'Bright' can be names, though they are made of usual words. Only inside of a usual sentence the capital letters show it. */
/** 'It takes $9 off', 'This gives you', and the programs of the state that lower the bill of every company that takes part. */
const IS_A_WORD_FOR_IT = /^(?:(?:the )?(?:it|this|that|these|those|each|everybody|everyone|which)|(?:the )?(?:federal )?(?:lifeline|liheap|weatherization|wap|lihwap)(?: (?:program|benefit|credit|discount))?)$/i;
const isPlainName = (words, us) => /^(?:the )?\p{Lu}[\p{L}'’&-]*(?: \p{Lu}[\p{L}'’&-]*)*$/u.test(words) && !A_PLAN.test(words) && !IS_A_WORD_FOR_IT.test(words) && !DAY_OR_PLACE.test(words.replace(/^the /i, '')) && !CHECKS_IDS.test(words) && !isOurs(words, us);

/** True when a row of words holds the name of somebody that is not this company. */
function namesAnother(words, us) {
  for (const [name] of words.matchAll(NAME)) {
    const odd = strange(name);
    // A plan of the company 'Lumora Lights' can be called 'Lights Unlimited'.
    const isPartOfOurs = odd.every((word) => lettersOf(word).length > 3 && us.names.some((own) => own.includes(lettersOf(word))));
    if (!odd.length || isPartOfOurs || IS_A_WORD_FOR_IT.test(name) || isOurs(name, us)) continue;
    // 'Yes, Lumora' and 'At Lumora' are this company with a usual word before it.
    const from = name.indexOf(odd[0]);
    if (!isOurs(name.slice(from), us)) return true;
  }
  return false;
}

/** True when a page writes the name of this company right before a name, like 'Lumora Studio'. Then it is a thing of its own. */
const isProduct = (name, { names, page }) => Boolean(page) && strange(name).every((word) => names.some((own) => page.low.includes(`${own} ${word.toLowerCase()}`)));

/** All words of a page, for the questions below. Only asked for when there is an offer on it. */
export const wordsOfPage = (seen, home) => {
  const text = seen.blocks.join('\n');
  return { titles: `${seen.title}\n${home.title}`.toLowerCase(), text, low: text.toLowerCase() };
};

/** True for a word that is no name: the page also uses it with a small letter, or its title has it. */
const isUsualOn = (page, word) => COMMON.has(word.replace(/s$/, '')) || page.titles.includes(word) || new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(page.text);
/** Kinds of students that need no name before them. */
const KINDS = /^(?:working|practi[cs]ing|licensed|registered|travel(?:l?ing)?|full-time|part-time|local|public|private|charter|middle|high|deployed|uniformed|residential|commercial|existing|current|active|retired|eligible|qualified|undergrad\w*|grad\w*|post-?grad\w*|nursing|law|medical|dental|pharmacy|veterinary|art|music|dance|design|film|drama|theat(?:er|re)|architecture|engineering|business|trade|vocational|culinary|homeschool\w*|transfer|exchange|foreign|domestic|adult|esl|stem|mba|phd|doctoral|masters?|postsecondary|secondary|elementary|international)$/i;
/** 'Rivalo students get 50% off' is for the people of one place. */
const areOfOnePlace = (said, { page, names }) => {
  const [, word] = /(?:^|[.!?:] )(\p{Lu}[\p{L}'’-]+) (?:students|teachers|nurses|members)\b/u.exec(said) ?? [];
  return Boolean(word && page) && strange(word).length > 0 && !KINDS.test(word) && !names.includes(lettersOf(word)) && !isUsualOn(page, word.toLowerCase());
};

/** Words that stand in a sentence and in no name: 'Scholars Save More' is no shop. */
const IN_NO_NAME = /\b(?:for|your|our|you|we|us|is|are|be|can|get|save|enjoy|how|why|what|when|where|who|with|without|to|from|more|all|every|any|this|that|it|do|does|not|no|yes|free|now|see|find|meet|start|try|join|choose|about|questions?|offers?|discounts?|plans?|pricing|prices?)\b/i;
/** What shops call their own programs and days by: 'Valor Pass', 'Golden Wednesday', 'Open Doors'. */
const OF_A_PROGRAM = /^(?:doors?|prime|valor|honou?r\w*|salutes?|hero(?:es)?|anchor|golden|silver|sixty|fifty|liberty|liberties|fares?|rates?|ease|hours?|caregivers?|savers?|basics?|essentials?|assist\w*|access|starts?|first|simple|together|ways?|bridges?|hands?|neighbou?rs?|neighborhood|thank\w*|lifeline|connects?|riders?|uniforms?|blue|purple|line|badges?|apples?|chalk|scholars?|wise|wisdom|legacy|classics?|stars?|sunrise|sunset|exceptions?|exemptions?|eligibility|waivers?|reductions?|explorers?|adventurers?|early|birds?|matin[eé]es?|relief|warm\w*|lights?|bright|care|caring|cares|share|sharing|helping|promise|pledge|stripes|boots|chalkboards?|recess|campus|circle|community|citizens?|service|served?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|nights?|\d+\+?)$/i;
/** A heading with a group in it is no name of a company. */
const NAMES_A_GROUP = /\b(?:seniors?|students?|militar(?:y|ies)|veterans?|vets|teachers?|educators?|nurses?|health ?care|responders?|police|firefighters?|emts?|paramedics?|frontline|snap|ebt)\b/i;

/**
 * True when the heading above an offer is the name of somebody else, or says that it is theirs: 'Burger Barn' on a page
 * with the perks of a student card. A word that the page also uses with a small letter is a usual one, and a name in
 * the title of the page is that of something this company makes.
 * @param {string} heading
 * @param {Us & { page: PageWords }} us
 */
export function isTheirHeading(heading, us) {
  if (!heading || heading.length > 60 || heading.endsWith('?')) return false;
  const words = heading.split(/\s+/).filter((word) => /\p{L}/u.test(word));
  const isName = words.length <= 5 && !NAMES_A_GROUP.test(heading) && words.every((word) => /^\P{L}*\p{Lu}/u.test(word) || /^(?:of|and|the|at|by|&)$/.test(word)) && !IN_NO_NAME.test(heading);
  const [, at = ''] = /\b(?:at|from|by|with|through) (?:the )?((?:\p{Lu}\S*\s?){1,4})/u.exec(heading) ?? [];
  return [isName ? heading : '', at].some((name) => {
    if (!name || !namesAnother(name, us) || isProduct(name, us)) return false;
    return strange(name).some((word) => !OF_A_PROGRAM.test(word) && !isUsualOn(us.page, word.toLowerCase().replace(/['’]s$|[^\p{L}\p{N}]+$/gu, '')));
  });
}

/** Who does the giving, for each verb that gives: the words between the beginning of that part and the verb. */
function giversIn(said) {
  return [...said.matchAll(GIVES)].flatMap(({ 0: verb, index }) => {
    // 'See offers for students': here it is a thing, and nobody gives.
    if (/^(?: (?:for|on|from|and|in|at|that|below|available|of|with)\b|[.,!:;)]|$)/.test(said.slice(index + verb.length))) return [];
    const before = said.slice(Math.max(0, index - 90), index);
    const starts = [...before.matchAll(CLAUSE)];
    const last = starts.at(-1);
    const words = before.slice(last ? last.index + last[0].length : 0).trim();
    // 'Firefighters in Ashgrove County have half of their tuition waived': they are given something.
    return /^(?:has|have)$/i.test(verb) && NAMES_A_GROUP.test(words) ? [] : [{ verb, words }];
  });
}

/** 'Lumora Music: Students get 50% off' tells in front whose offer it is. */
const labelOf = (said) => {
  const label = /^(.{2,60}?)(?::|\s[–—|-])\s/.exec(said)?.[1] ?? '';
  // 'Save big this fall: …' and 'Bingo, brunch and bargains: …' begin with a usual word, which has its capital letter only because it is the first.
  return /^\p{Lu}[\p{L}'’-]*,? (?!(?:for )?(?:student|teacher|educator|military|veteran|senior|nurse))\p{Ll}/u.test(label) ? label.replace(/^\S+ /, '') : label;
};
const AT = /\b(?:at|from|through|via|thanks to|(?:offered|provided|given|brought to you|sponsored|available) (?:by|from|at|through)|(?<!\b(?:verified|verification|powered|confirmed|checked) )by) (?:the )?(?=\p{Lu})/giu;
/** What somebody has to belong to for the offer: 'when they subscribe to Rivalo Music'. */
const BELONGS = /\b(?:subscri(?:be|bing|ption|bers?) (?:to|of|with|for)|sign(?:ing|ed)? up (?:with|at)|(?:members?|customers?|users?) (?:of|at)|accounts? (?:with|at)) (?:the )?(?=\p{Lu})/giu;
/** Another name with a plan, sold by this company: '50% off Rivalo Premium with Lumora'. */
const SOLD_HERE = /\b(?:off|on) ((?:\p{Lu}[\p{L}\p{N}&.*®™-]*\s+){1,2}(?:Premium|Plus|Pro|Music|TV|Prime|Unlimited)|\p{Lu}[\p{L}\p{N}&.-]*\+) (?:with|from|through|at|by) ([^,.;:!?()]{2,40})/gu;
/** The name right before the offer: 'the Rivalo student discount', 'Rivalo's student plan'. */
const OF = /((?:\p{Lu}[\p{L}\p{N}&.+*®™-]*\s+){0,2}\p{Lu}[\p{L}\p{N}&.+*®™-]*(?:['’]s)?) (?:new |own )?(?:student|military|veterans?|teacher|educator|senior|nurse|first responder|healthcare) (?:discount|plan|offer|deal|rate|pricing|price|membership|subscription|ticket|program)/giu;

/** 'Fare Ease cuts the price' on the page of that name: the program of this company, and no other one. */
const isOwnProgram = (words, us) => Boolean(us.page) && /\S \S/.test(words) && words.split(/\s+/).every((word) => OF_A_PROGRAM.test(word) || COMMON.has(word.toLowerCase())) && us.page.low.split('\n').includes(words.toLowerCase());

/** 'They offer', 'many companies offer', 'museums offer'. 'The zoo offers' is the zoo of this site. */
function anotherGives(said, us) {
  const isPlain = !isHeadline(said);
  const isOther = ({ verb, words }) => !OURS.test(words) && (/(?:^|\s)they$/i.test(words) || new RegExp(`^(?:[a-z-]+ ){0,3}${PLACES}(?: [a-z]+)?$`, 'i').test(words) ||
    namesAnother(words, us) || (!isOwnProgram(words, us) && isPlain && /s$/.test(verb) && isPlainName(words.replace(/ (?:also|now|currently|still|always|proudly)$/, ''), us)));
  return giversIn(said).some(isOther) || namesAnother(labelOf(said), us);
}

/** 'Students get 50% off at Rivalo'. */
function isAtAnother(said, us) {
  const isPlain = !isHeadline(said);
  return [...said.matchAll(AT)].some(({ 0: at, index }) => {
    // 'Students at Ridge College' are who is meant, and not where they pay less.
    if (/(?:students|teachers|nurses|educators|faculty|staff|enrolled|school|college|university) $/i.test(said.slice(0, index))) return false;
    // 'Firefighters from Franklin County' as well.
    if (/^(?:\p{Lu}\S* ){1,3}(?:County|City|State|Valley|Island|Parish)\b/u.test(said.slice(index + at.length))) return false;
    // 'Through Blue Star Theatres we give …' and 'Through our Helping Hand program': this company gives it.
    const rest = said.slice(index + at.length);
    if (/^(?:through|via|thanks|by|with)/i.test(at) && (/^our (?:own )?(?:[\p{L}'’-]+ ){1,4}(?:program|plan|club|fund|initiative|discount|offer)\b/iu.test(rest) || /^[^.;:!?]{2,60}? we (?:(?:also|now|still|proudly|happily|gladly) )?(?:give|offer|extend|provide|take|waive|cut)\b/i.test(rest))) return false;
    // 'From Basic to Premium' are two plans.
    if (/^from/i.test(at) && /^\S+(?: \S+)? to \p{Lu}/u.test(said.slice(index + at.length))) return false;
    // 'At no charge with a VA card': the place ends where it says for whom or how.
    const where = /^[^,.;:!?()]*/.exec(said.slice(index + at.length))[0].split(/ (?:with|when|if|for|by|every|on) /)[0].split(' ').slice(0, 5).join(' ');
    return namesAnother(where, us) || (isPlain && isPlainName(/^(?:\p{Lu}\S*(?: (?=\p{Lu}))?)+/u.exec(where)?.[0].trim() ?? 'us', us));
  });
}

/** 'Rivalo's tutor is half price', 'the Rivalo student discount'. */
function isOfAnother(said, us) {
  const owners = [...said.matchAll(/(?:^|\b(?:off|on|of|to|for) )(\p{Lu}[\p{L}\p{N}&.-]*)['’]s (?=\p{L})/gu)].map(([, name]) => name);
  return [...said.matchAll(OF)].some(([, name]) => namesAnother(name.replace(/['’]s$/, ''), us)) ||
    owners.some((name) => namesAnother(name, us) && !isProduct(name, us) && !(us.page && isUsualOn(us.page, name.toLowerCase())));
}

/** 'When they subscribe to Rivalo Music', '50% off Rivalo Premium with Lumora'. */
function belongsToAnother(said, us) {
  const isTheirs = (name) => namesAnother(name, us) && !isProduct(name, us);
  return [...said.matchAll(BELONGS)].some(({ 0: to, index }) => isTheirs(/^(?:\p{Lu}\S*(?: (?=\p{Lu}))?){1,4}/u.exec(said.slice(index + to.length))?.[0] ?? '')) ||
    [...said.matchAll(SOLD_HERE)].some(([, name, seller]) => isTheirs(name) && !namesAnother(seller, us) && isOurs(seller.replace(/^(?:the|our) /i, ''), us));
}

/**
 * Whether a sentence says who gives: 'us', 'other', or undefined when it says nothing about it.
 * @param {string} said
 * @param {Us} us
 */
/** The cards of soldiers and veterans are called by letters that look like the name of a shop. */
const WITH_THEIR_CARD = /\bwith (?:an? |your |their )?(?:valid |current )?(?:CAC|DoD ID|VHIC|VA (?:ID|card))\b/g;
export function giverIn(sentence, us) {
  const said = sentence.replace(WITH_THEIR_CARD, 'with ID');
  if (OTHERS.test(said) || SOME_OTHERS.test(said) || [anotherGives, isAtAnother, isOfAnother, belongsToAnother].some((is) => is(said, us))) return 'other';
  if (OURS.test(said)) return 'us';
  return [...said.matchAll(NAME)].some(([name]) => isOurs(name, us) || (strange(name).length > 0 && isOurs(name.slice(name.indexOf(strange(name)[0])), us))) ? 'us' : undefined;
}

const headingOf = ({ blocks, head }) => (head ? blocks.slice(head.from, head.to).join(' ').slice(0, 200) : '');
const STORY_KIND = /^(?:\w*Article|BlogPosting|Report|Review|LiveBlogPosting)$/;
/** Addresses of stories: a part of the site for them, or a day in the address. */
const STORY_PATH = /\/(?:news(?:room)?|blogs?|articles?|stor(?:y|ies)|press(?:-releases?)?|opinions?|posts?|magazine|media|insights?)(?:\/|$)|\/20\d\d\/\d\d?\//i;
const STORY_TITLE = /^(?:press release|case study|news:|where to (?:find|get)|(?:the |a |your )?(?:ultimate |complete )?guide to)\b|^(?:the )?\d+ (?:[\p{L}-]+ ){0,4}(?:best|ways|places|things|tips|brands|companies|stores|shops|discounts|deals|apps|reasons)\b|\b\d+ best\b|^(?:the )?best (?:[\p{L}-]+ ){0,3}(?:discounts|deals)\b|^how (?:to|i|we)\b/iu;
const isStoryPath = (url) => URL.canParse(url) && (STORY_PATH.test(new URL(url).pathname) || /^(?:blog|news|press|newsroom)\./.test(new URL(url).hostname));

/** True for a page that tells something, like a news article, and sells nothing. */
export const isStory = (seen, link) => seen.kinds.some((kind) => STORY_KIND.test(kind)) || [seen.title, headingOf(seen)].some((text) => STORY_TITLE.test(text)) || isStoryPath(link);

/** The words of all links on a page that lead to a story. Such a headline is no offer of this site. */
export const headlinesIn = (seen, link) => seen.links.filter(({ href, words }) => words.length > 20 && URL.canParse(href, link) && isStoryPath(new URL(href, link).href)).map(({ words }) => words);

/** A page about work here, where money is what somebody is paid. */
const JOBS = /\b(?:jobs|careers|hiring|join our team|work(?:ing)? (?:with|for|at) us|vacanc(?:y|ies)|interns?(?:hips?)?|(?<!\b(?:your|of) )employment|open positions?|job (?:openings?|offers?|board|listings?))\b/i;
/** 'Work at Lumora', while 'Plans that work for you' is about no job. */
const WORK_AT = /^(?:Why )?Work(?:ing)? (?:[Ww]ith|[Ff]or|[Aa]t) \p{Lu}/u;
const isAJob = (words) => JOBS.test(words) || WORK_AT.test(words);
export const isAboutJobs = (seen, link) => seen.kinds.includes('JobPosting') || isAJob(seen.title) || isAJob(headingOf(seen)) || /\/(?:careers?|jobs?|employment|vacancies|internships?)(?:\/|$)/i.test(new URL(link).pathname);

/**
 * True when a sentence is an offer of this company.
 * @param {string} said
 * @param {Us} us
 * @param {boolean} isTold  True when it stands in a story, or is the headline of one.
 * @param {string} [heading]  The nearest one above it.
 */
export function isOurOffer(said, us, isTold, heading = '') {
  const giver = giverIn(said, us);
  if (giver === 'other' || areOfOnePlace(said, us) || (giver !== 'us' && isTheirHeading(heading, us))) return false;
  return giver === 'us' || !(isTold || (us.isPaper && !OF_A_PAPER.test(said)));
}
