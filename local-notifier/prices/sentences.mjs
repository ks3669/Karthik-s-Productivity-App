import { MOST } from './answer.mjs';
import { besideOthers, isNoLess, othersIn, payNoLess, pricesIn, rowsOfOthers } from './compare.mjs';
import { dayIn, timeOf } from './dates.mjs';
import { inDigits } from './digits.mjs';
import { IS_OVER, IS_WORK, isDoubtful, isPaidTo, isStrangeBefore } from './doubt.mjs';
import { WHO_IS_ASKED, openlyIn } from './open.mjs';
import { AID, PEOPLE } from './people.mjs';
import { AND, ANY_LETTER, HOW_LONG, KIND, PROOF, WORD, count, readShape, shapeOf } from './shape.mjs';
import { withoutReason } from './things.mjs';

export { shapeOf };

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
 * @typedef {{ groups: string[], said: string, score: number, plain: Plain[] }} Offer
 * @typedef {{ group: string, own: import('./compare.mjs').Price[], isProven: boolean }} Plain  A group for which there is
 *   only a price: 'Students pay $5'. That is no lower price until something shows that others pay more. `isProven` is
 *   true when the sentence itself shows it. `proof.mjs` looks around it for the rest.
 */

// Small building blocks of the ways below.
// The space between two words is not optional: without it, one long word could be cut into words in countless ways.
const gap = (most) => `(?:,? ${WORD}){0,${most}}?`;
/** One group or several in a row: 'students, teachers and military families'. */
const ONE = 'G(?: ?\\([^)CPFNWOXT]*\\))?';
const KIN = '(?:(?:immediate|eligible|household|accompanying) )?(?:famil(?:y|ies)(?: members?)?|spouses?|partners?|dependents?|children|kids|parents|members|guests?|friends?|caregivers?)';
/** 'And their spouses, children and parents', 'and up to five family members' come with the group. */
const FAMILY = `(?:,? (?:and|or|&|plus|with) (?:their|your|one|an?|up to (?:[a-z]+|\\d+)) ${KIN}(?:(?:, (?:and |or )?| and | or | & )${KIN})*(?![a-z])|,? (?:and|or|&) (?:eligible )?(?:spouses|dependents))?`;
const OTHERS = `(?:,? (?:and|or|&) (?:${WORD} ){0,2}?(?:more|others|employees|workers|staff|personnel|administrators|librarians|(?:recent )?grad(?:uate)?s|alumni)\\b)?`;
const WHO = `${ONE}(?:${AND}(?:${WORD},? ){0,3}?${ONE})*${FAMILY}${OTHERS}`;
const PRICE = '[CPF]';
/** Others in the same row of people: 'Seniors, riders with disabilities and card holders pay half'. Each of them ends like people do, and nobody speaks in between. */
const ONE_MORE = "(?:(?!(?:and|or|we|you|our|your|it|this|that|they|their|i|is|are|was|were|gets?|saves?|receives?|pays?|who|now|for|to|if|when|can|may|will|but|so|not|no|from|at|by) )[a-z0-9'-]+ ){0,4}(?:[a-z-]{3,}s|youth|personnel|staff|with disabilities)";
const AMONG = `(?:(?:, (?:and |or )?| (?:and|or|&) )${ONE_MORE}(?= ))*`;
/** The same with other people between two groups: 'riders 65 and over, riders with disabilities and holders of a veteran ID'. */
const MANY = `${WHO}(?:${AMONG}${AND}(?:${WORD} ){0,3}?${ONE})?`;
const IS = "(?:can|may|could|will|now|also|always|still|both|all|who|automatically|each|even|only|'ll)";
const GET = '(?:have (?:enjoyed|received|saved)(?=[^.]{0,60} since\\b)|get|gets|receive|receives|enjoy|enjoys|pay|pays|save|saves|qualify for|(?:are|be) eligible (?:for|to (?:receive|get))|(?:are|be) entitled to|join|joins|join for|subscribe at|sign up at|start at|starts at|start from|take|access|have access to|(?:apply|ask|qualify|register|sign up) (?:for|to (?:get|receive))|(?:are|is) (?:offered|given|granted|charged|admitted|billed)|buy|purchase|book|rent|read|audit|check|ship|board|have|see|explore|tour|score|unlock|claim|redeem|try|subscribe for|sign up for|ride|rides|eat|eats|dine|stream|watch|listen|ski|golf|bowl|swim|climb|skate|enter|enters|attend|visit|train|play|fly|stay|park|use|travel|get in|upgrade)\\b';
const THAT = `(?:,? ?(?:with|without|employed|who|at|in|from|enrolled|attending|stationed|serving|living|working|on|over|under|age[sd]?|of) [^A-Z;:]{1,70}?,?)?`;

/** What people do who get nothing for it: they think, make, teach or look for something. What they did is told with '-ed'. */
const NO_TAKING = '(?:(?!(?:enlisted|retired|licensed|registered|certified|uniformed|qualified|disabled|wounded|need)\\b)[a-z]+ed|alumni|former|can|may|will|now|also|always|still|both|automatically|each|even|only|got|love|like|prefer|recommend|ask|say|tell|know|think|believe|trust|choose|want|need|hope|wish|deserve|report|rate|rank|vote|agree|find|found|spend|spent|owe|earn|make|made|build|built|create|teach|taught|write|wrote|help|volunteer|donate|raise|run|ran|lead|led|work|win|won|lose|lost|sell|sold|host|design|develop|produce|face|struggle|graduate|learn|study|look|search|complain|and|or|but|who|that|which|in|at|of|for|to|on|from|with|by|as|is|are|was|were|be|been|do|does|did|have|has|had|not|never|no|should|would|could|might|must|cannot|how|why|what|when|where|if|because|than|then|so|plus|however|we|you|i|it|they|he|she|this|these|our|your|their|the|an?|all|went|came|told|said|knew|saw|felt|gave|began|wear|share|split|meet|borrow|lend|post|compete|discover|notice|talk|bring|carry|star)';
/** 'Camp free', and not 'use our free app'. */
const FREE_HERE = `(?:[CP]|F(?= (?:${KIND}|general admission|entry|rides?|parking|shipping|delivery|months?|weeks?|days?|nights?|visits?|lessons?|class(?:es)?|meals?|drinks?|coffee|checking)\\b| ?(?:$|[.,;!)(–—-])| (?:with|on|in|at|before|after|every|all|when|from|during|for|and|until|through|each|as|while|if|daily|any|by)\\b))`;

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
  `\\b(?:offers?|provides?|extends?|gives?|save with|enjoy|claim|unlock|get(?= (?:your |our |an? )?(?:exclusive|special|preferred|discounted))) (?:${WORD} ){0,5}?(?<who>${WHO}) (?<price>W)`,
  // "Military discount available to active and former members"
  `(?<who>${WHO}) (?<price>W)(?: (?:is|are))?(?: (?:also|now))? available\\b`,
  // "Students and teachers save 71%", "Students with a valid ID get a discounted rate"
  `(?<who>${WHO})(?:${AMONG}|${THAT})(?: ${IS})* ${GET}(?<gap>${gap(7)}) (?<price>[CPFW])`,
  `(?<who>${WHO})(?:${AMONG}|${THAT})(?: ${IS})* (?<price>C)`,
  // "Riders on Medicaid load value onto their card at half price", "Veterans camp free": whatever they do there
  `(?:^|[.:;!?] )(?:(?!${NO_TAKING} )${WORD} ){0,2}?(?<who>${WHO})(?:${AMONG}|${THAT})(?: ${IS})* (?!${NO_TAKING} )[a-z']+(?: (?:in|up|out|off|down|over|on))?(?<deed>(?:,? ${WORD}){0,9}?),? (?<price>${FREE_HERE})`,
  // "30% off every class goes to nurses"
  `(?<price>C)(?<gap>${gap(5)}) (?:goes|go|is given|is extended|extends) to (?<who>(?:${WORD} ){0,3}?${MANY})`,
  // "The same lower price is open to firefighters", "Half Fare is for riders 65 and over"
  `(?<price>[CW]) (?:is|are) (?:(?:also|now|only) )?(?:(?:open|available|offered|extended|good|valid|given) (?:to|for)|for) (?<who>(?:${WORD} ){0,3}?${MANY})`,
  // "Connect Home is available to eligible low-income households for $15 a month"
  `\\b(?:is|are) (?:(?:also|now) )?(?:available|open|offered|sold) (?:to|for) (?<who>(?:${WORD} ){0,2}?${WHO}),? (?:for|at|from) (?:(?:just|only) )?(?<price>[CPF])`,
  // "Firefighters: we trim 10% from your premium", "Teachers, your coffee is on us"
  `^(?:${WORD} ){0,3}?(?<who>${MANY}) ?[:,–—-] ?(?:we(?:'ll)?|you(?:'ll)?|your) [^?;.:CPFWNOXTG]{0,50}?(?<price>[CF])`,
  // "Pay with EBT and any box costs 50% less"
  `\\b(?:pay|shop|order|check out) (?:with|using) (?:(?:an?|your) )?(?<who>${WHO})(?: (?:cards?|benefits))?(?: and|,) [^?;.NOX]*?(?<price>[CPF])`,
  // "10% off when one guest in the room is 62 or older"
  `(?<price>[CF])[^?;.NOXG]*? (?:if|when) (?:one|any|at least one|someone|anyone|somebody|(?:the|your)(?= (?:[a-z-]+ ){0,2}(?:${WHO_IS_ASKED})\\b)) (?:${WORD} ){0,6}?(?:is|are) (?<who>${WHO})`,
  // "For low-income households the share is $15"
  `^for (?<who>${WHO}),? (?:the|our|an?) (?:${WORD} ){1,3}?(?:is|are|costs?) (?:(?:just|only) )?(?<price>[CPF])`,
  // "5 x 5 unit for college students: $49 a month"
  `^(?:${WORD} ){1,5}for (?<who>${WHO}) ?[:–—-] ?(?:(?:just|only|from) )?(?<price>[CPF])`,
  // "If you're a teacher or a nurse, you get 25% off", "$9.99 a year while you're a verified student"
  `\\b(?:if|when|while|as long as) (?:you|they)(?:'re| are) (?:${WORD} ){0,4}?(?<who>${WHO})\\b[^?]*?(?<price>[CPFW])`,
  `(?<price>[CPFW])[^?;]*?\\b(?:if|when|while|as long as) (?:you|they)(?:'re| are) (?:${WORD} ){0,4}?(?<who>${WHO})`,
  `(?:^|[,.;:] ?)as an? (?:${WORD} ){0,3}?(?<who>${WHO}),? (?:you|they)[^?]*?(?<price>[CPFW])`,
  // "Subscribe as a student for just $1 a week", "Get 40% off as a verified student"
  `\\b(?:subscribe|join|sign up|register|enroll) as an? (?:${WORD} ){0,2}?(?<who>${WHO}) (?:for|at|from) (?:(?:just|only|an?) )?(?<price>[CPF])`,
  `(?<price>[CPF])(?<gap>${gap(4)}) as an? (?:${WORD} ){0,2}?(?<who>${WHO})(?= ?(?:$|[.,!)]))`,
  // "If you work in a hospital, you get 10% off", "Do you work in a school? Take 15% off"
  `^(?:if|when|do) (?<who>${WHO})[,?] [^?NXO]*?(?<price>[CPFW])`,
  // 'Active-duty military may check two bags free'
  `(?<who>${WHO}) (?:can|may) (?:check(?=[^.;]{0,30}\\b(?:bags?|luggage|suitcases?)\\b)|bring|fly|ride|travel|swim|skate|bowl|golf|camp|park|ski|enter|visit|attend|tour|climb|ship|dine|eat)(?: [a-z0-9-]+){0,5}? (?<price>F)`,
  // "If your family gets SNAP or Medicaid, Premium is free for your student"
  `\\b(?:if|when) (?:your [XO]|(?:your|the) (?:household|child|student|parent)|(?:someone|anyone|a member|any member|somebody) (?:in|of) your (?:home|household|family)) (?:receives?|gets?|has|have|uses?|qualif(?:y|ies) for|participates? in|is on|is enrolled in|are enrolled in) (?:${WORD} ){0,2}?(?<who>${WHO}),? [^?]*?(?<price>[CPF])`,
  // "We also extend the same 10% to police officers"
  `\\b(?:extend|extends|extending|offers?|gives?|giving) (?:the |that |this )?same (?<price>[NC])(?: (?:rate|off))? to (?<who>${WHO})`,
  // "Lumora is free for eligible schools, including all students and teachers"
  `(?<price>[CF]) (?:for|to) (?:${WORD} ){0,4}?(?:schools|universities|colleges|institutions|districts),? (?:including|and) (?:(?:all|their|your) )*(?<who>${WHO})`,
  // "Students, rejoice! Lumora is now 50% off."
  `^(?<who>${WHO}),? (?:rejoice|listen up|heads up|take note|good news|unite|(?:this|these) (?:one |is |one is |are )*for you|we(?:'ve| have) got you(?: covered)?)[!.:–—-]+ (?:${WORD} ){0,5}?(?:is|are|for|get|save|enjoy|now) (?:(?:now|just|only) )*(?<price>[CF])`,
  // "If you receive SNAP, you can get Premium for half price"
  `\\b(?:if|when) you (?:receive|have|get|use|qualify for|participate in|are on|are enrolled in) (?:${WORD} ){0,2}?(?<who>${WHO}),? [^?]*?(?<price>[CPF])`,
  // "Nurses, get 3 months free", "Seniors save big: $12 off every ticket", "For students, a year costs just $19"
  `^(?<who>${WHO})[,!] (?:you(?: can| now|'ll)? )?${GET}(?<gap>${gap(7)}) (?<price>[CPF])`,
  // "Students: get your first 3 months free, then $4.99/month."
  `^(?<who>${WHO}) ?[:–—-] ?${GET}(?<gap>${gap(7)}) (?<price>[CPF])`,
  // "Teachers, this one's for you: 20% off every purchase."
  `^(?<who>${WHO}), (?:this|these|here)[^.:;!?CPFWNOX]{0,30} (?:for|to) you ?[:!–—-] ?(?<price>[CF])`,
  // "Military & Veterans | 15% off"
  `^(?<who>${WHO}) ?\\| ?(?<price>C)(?: ${WORD}){0,4}[.!]?$`,
  // "Your student status gets you 20% off."
  `\\byour (?<who>${WHO}) ${PROOF} (?:gets?|saves?|unlocks?|earns?|gives?) (?:you )?(?<price>C)`,
  // "Students can pause, cancel or switch anytime and still get 50% off."
  `(?<who>${WHO}) (?:can|may) [^.:;!?CPFWNOXT]{3,60}? and still ${GET}(?<gap>${gap(4)}) (?<price>[CF])`,
  // "Get 50% off if you receive SNAP or Medicaid."
  `(?<price>[CF])[^?;.]*? if you (?:receive|qualify for|participate in|are on|are enrolled in) (?<who>${WHO})`,
  `(?<who>${WHO}) (?:can )?save (?:big|more|even more)?(?: with ${WORD}(?: ${WORD})?)? ?[:!–—-] ?(?<price>C)`,
  `^for (?<who>${WHO}),(?<gap>${gap(6)}) (?:is|are|costs?|starts? at) (?:(?:just|only) )?(?<price>[CPF])`,
  // "Premium Student is just $4.99 a month", where the group is a part of the name of the plan
  `^(?!(?:the|an?|each|every|one|per|your|our|my) )(?:${WORD} ){1,6}?(?<who>G) (?:is|are|costs?|starts? at) (?:(?:just|only) )?(?<price>P)`,
  // "College students: unlimited digital access for $1 a week"
  `^(?<who>${WHO}) ?[:–—-] ?(?:${WORD} ){0,3}?(?:access|admission|entry|memberships?|subscriptions?|premium|plans?) (?:for|at|from) (?:(?:just|only) )?(?<price>[CPF])`,
  // "Are you a student? Get 50% off.", "Welcome teachers! Enjoy 40% off."
  `^(?:are you (?:an? )?(?:${WORD} ){0,3}?|(?:so )?you(?:'re| are) an? |(?:got|have) an? |(?:(?:do|does|are|is|has|have) (?:you|your (?:household|family|home|child)|(?:someone|anyone) in your (?:household|family|home)) )?(?:qualif(?:y|ies) for|receiv(?:e|es|ing)|have|has|on|gets?|getting|uses?|using|enrolled in) (?:an? )?|(?:welcome|attention|calling all|hey|hello|hi),? )?(?<who>${WHO})(?: (?:e-?mail|address|account|ids?|cards?|benefits)(?: address)?)?[?!] [^?NXO]*?(?<price>[CPF])`,
  // "Calling all students: unlock 20% off everything."
  `^(?:calling all|attention|hey|hello|hi|welcome|dear),? (?<who>${WHO}) ?[:,–—-] ?${GET}(?<gap>${gap(4)}) (?<price>[CF])`,
  // "10% monthly student discount", "$5 senior tickets", "50% off the student plan"
  `(?<price>[CPFN])(?:,? (?:on|off|for|with))?(?<gap>(?: ${WORD}){0,4}?) (?<who>${WHO}) (?:W|${KIND})\\b`,
  // "Only $30 a month per line on our Basic plan with student savings"
  `(?<price>[CPF])(?<gap>(?: (?!when |if )${WORD}){0,10}?) (?:on|with) (?:${WORD} ){0,4}?(?<who>${WHO}) (?:W|${KIND})\\b`,
  // "Student plan: $4.99 a month", "Military discount – 15% off"
  `(?<who>${WHO}) (?:W|${HOW_LONG}${KIND})(?: (?:W|${KIND}))*(?<gap>(?:[ ,:–—-]+${WORD}){0,6}?)[ ,:–—-]+(?<price>[CPFN])`,
  // "Digital subscription for educators – $5 a month"
  `\\b(?:access|${KIND}) for (?<who>${WHO}) ?[:–—-] ?(?:(?:just|only|from) )?(?<price>[CPF])`,
  // "Premium Student free for 1 month", "Students: 50% off", "Seniors (65+) $12"
  `(?:^|[,.;:|(•] ?|\\b(?:premium|plus|pro|prime|individual) )(?:(?:all|active|verified|retired) )*(?<who>${WHO})(?: ?[:–—-] ?(?<gap>(?:${WORD},? ){0,4}?)| (?:(?:just|only|now|are|is|go|in|at|for|from|an?|your|the|first|admitted|always|also|enter|ride|eat|welcome) ){0,3}?)(?<price>[CPF])`,
  // "50% off (verified students)"
  `(?<price>[CPF])(?<gap>${gap(3)}) ?[(–—:-]{1,2} ?(?:${WORD} ){0,2}?(?<who>${WHO})(?= ?(?:\\)|$|[.!*]))`,
  // "Show your student ID and get 10% off"
  `\\b(?:with|show|showing|present|presenting|bring|flash|carry|swipe|scan|using|use|provide|verify|verifying|confirm) (?:${WORD} ){0,4}?(?<who>${WHO})(?: (?:or|and) [a-z]+)? ${PROOF}\\b[^?]*?(?<price>[CPFW])`,
  `(?<price>[CPFW])[^?;]*?\\b(?:with|show|showing|present|presenting|bring|flash|carry|swipe|scan|using|use|provide|verify|verifying|confirm) (?:${WORD} ){0,4}?(?<who>${WHO})(?: (?:or|and) [a-z]+)? ${PROOF}\\b`
];
const LONG_WAYS = WAYS.map((way) => new RegExp(way, 'dg'));
/**
 * Who comes along with a group makes every way much longer, and a long pattern takes long to build. Without one of these
 * words nobody comes along, and then the same ways without that part find exactly the same.
 */
const COMES_ALONG = new RegExp(`${KIN}|dependents|more|others|employees|workers|staff|personnel|administrators|librarians|grad|alumni`);
const SHORT_WAYS = WAYS.map((way) => new RegExp(way.replaceAll(`${FAMILY}${OTHERS}`, ''), 'dg'));
const waysFor = (shape) => (COMES_ALONG.test(shape) ? LONG_WAYS : SHORT_WAYS);

/** Sentences about something else, however much money and however many students they name. */
const ABOUT_OTHERS = /^(?:join|sign up|register|create an account) (?:for )?F\b|\b(?:(?:card|sign-?up|signing up|joining) is (?:always )?F|donat\w*|proceeds|scholarships?|grants?|sweepstakes?|contests?|win|winners?|raffles?|raised|charit\w*|fundrais\w*|(?<!\b(?:an?|minimum) (?:[ab][+-]? |\d\.\d )(?:grade )?)average|late|overdue|penalt(?:y|ies)|fine[sd]|(?:bring|refer|invite)(?:s|ing)? (?:an?|your|their) (?:friends?|G(?! (?:[a-z]+ )?(?:ids?|cards?|badges?|e-?mails?|status|W|identification)))\b|surve(?:y|yed)|salar(?:y|ies)|wages?|earn(?:s|ed|ing)?|hir(?:e|ing)|tutors?(?! (?:is|are) C)|tuition (?:assistance|reimbursements?|help|payments?|aid|benefits?)|(?<![CWF][^.;]*)tuition(?![^.;]*[CWF])|loans?|refinanc\w*|cash ?back|apr|apy|copays?|deductibles?|i|i'm|i've|my)\b/;
/** What was, what may come, or what is not. */
const NOT_SO = /\b(?:used to (?:offer|have|give|get|be|provide)|previously offered|stopped|discontinued|unable|neither|nor|coming soon|in the future|not|no|never|cannot|can't|don't|doesn't|isn't|aren't|won't|without|exclud\w+|except|ineligible|unavailable|expired?|ended)\b/;
const NO_HARM = /\b(?:that|which) (?:is|are) not (?:yet |already )?sold(?: out\b|$)|(?<=[,;.!(–—-] ?|\b(?:everything|anything)(?: [a-z]+){0,5} )(?:(?:but|and|this|offer|these|discounts?|it|some [a-z]+|sale items|alcohol|gift cards) )*(?:is |are )?(?:excludes?|excluding|excluded|except(?: for)?|exclusions|not valid|not combinable|(?:cannot|can't|may not|not) (?:to )?be (?:combined|used|sold|stacked|bought|redeemed|applied))\b[^.;GXOCPF]*|\bdon't (?:pay|worry|wait|miss|forget|shovel)[^.;,!CPF]*[.,!]|\bso (?:we|you) don't have to\b|\bnot (?:the )?[PT]\b|\b(?:if|when) you(?:'re| are)? (?:not|don't|aren't)[.]?$|\bno [a-z]+(?: [a-z]+)? (?:needed|required|necessary)\b|\bwithout (?:it|one|assistance|an? [a-z]+), (?:it's|you pay)|\b(?:not (?:just|only)|no (?:commitment|limit|minimum|code|credit card|contract|strings|matter|extra|ads?|hidden|additional|promo)|matter|don't (?:miss|forget|wait|worry)|without (?:insurance|coverage))\b/g;
/** Somebody else does it, or it is told of them. */
const TOLD_OF_THEM = /\b(?:of|by|with|help|helps|helping|helped|among|like|than|about|from|hire|find|meet|how|why|what|where|because|watch) (?:the )?$/;
/** 'Ask for the military discount', 'open for teachers': here 'for' follows no thing. */
const IS_NO_THING = /^(?:approved|asks?|asking|apply|applying|look|search|register|up|qualif(?:y|ies)|eligible|available|open|reserved|valid|good|only|just|exclusively|especially|specially|also|now|even)$/;
/** 'Classes for seniors start at $12' names a class, while 'Tickets for seniors start at $12' has a price for them. */
const isNameOfAThing = (before) => {
  const thing = /([a-z]+) for (?:the )?$/.exec(before)?.[1];
  return thing !== undefined && !IS_NO_THING.test(thing) && !SERVICES.test(thing);
};
/** 'Students with a teacher get 20% off' is not for teachers, and 'with a student plan you pay $4' is for students. */
const WITH_ONE = /(?<!\b(?:anyone|anybody|everyone|those|people) )\b(?:with|of|by) an? $/;
const DOES = /^(?: (?:can|will|may|also))* (?:gets?|receives?|saves?|pays?|enjoys?|enters?)\b/;
/** Lists where the price belongs to a thing and not to what the company sells. */
const SAFE_PLURALS = new Set(['orders', 'plans', 'memberships', 'subscriptions', 'tickets', 'purchases', 'prices', 'rates', 'classes', 'sessions', 'months', 'weeks', 'days', 'years', 'products', 'items', 'services', 'courses', 'passes', 'accounts', 'fees', 'programs', 'visits', 'licenses', 'options', 'features', 'tools', 'rides', 'fares', 'stays', 'meals', 'entrees', 'accessories', 'discounts', 'times', 'dues', 'offers', 'deals', 'taxes', 'takes', 'gives', 'gets', 'saves', 'means', 'costs', 'months',
  'is', 'as', 'this', 'plus', 'its', 'us', 'always', 'access', 'pass', 'class', 'fitness', 'express', 'bags', 'lines', 'bus', 'gas', 'news', 'yes', 'press', 'less', 'process', 'business', 'sports', 'sunglasses', 'starts', 'includes', 'comes', 'applies', 'charges', 'bills', 'fares', 'seats', 'rooms', 'nights', 'tests', 'exams', 'drinks', 'visits', 'repairs', 'rentals', 'sailings', 'policies', 'premiums', 'treatments', 'appointments']);

/** "Students get one credit, and the exam is $95": a new thing begins behind the comma, and the price is its own. */
const isOneMatter = (words) => !/, (?:now|all|only|just)\b/.test(words) && !/, (?:and|but|while) (?:[a-z-]+ ){1,4}?(?:is|are|costs?)(?= |$)/.test(words.trimEnd());

/**
 * Whether what stands between the price and the group leaves them together. "$5 lunches for seniors" is the price of
 * a lunch, while "50% off all plans for seniors" is an offer. A word with a capital letter is the name of a product.
 */
function isTogether(words, original) {
  if (!isOneMatter(words)) return false;
  const names = new Set(original.split(/[^\p{L}\p{N}'’]+/u).filter((word) => /^\p{Lu}/u.test(word)).map((word) => word.toLowerCase()));
  return words.split(/[^a-z']+/).every((word) => !/[a-z]{2}s$/.test(word) || SAFE_PLURALS.has(word) || names.has(word));
}

/** What somebody has a subscription, a ticket or an order for. Every other thing could be one that is called 'for students'. */
const SERVICES = new RegExp(`^(?:${KIND}|everything|anything|all|each|every|any|off|on|order|purchase|booking|visit|stay|ride|trip|trips|class|course|entry|access|service|internet|broadband|wireless|fiber|data|streaming|music|delivery|shipping|bill|dues|fees?|year|month|week|season|day|term|semester|premium|plus|pro|online|in-store|stores?|here|now|time|more|cost|parking|transit|streaming|coaching|training|care|insurance|checkout|sitewide|digital|print|news|tuition|available|only|just|exclusively|free|annual|annually|monthly|yearly|regular|today|menu|meal|food|books|rent|shoes|scrubs|apparel|clothing|gear|supplies|software|apps?|accounts?|change|wash|tune-up|haircuts?|rooms?|suite|version|period|trial|cash|charge)$`);
/** '50% off desk for students' and '$20 off the laptop for students' are things with that name, and who pays is not said. */
const THING = /\b(?:off|on|for|of)(?: (?:the|an?|our|this|your|any|every|each|all))* ((?:[a-z-]+ )*[a-z-]+)$/;
const isForAThing = (between, original, who) => {
  // A desk is for students. What is 'for teachers and school staff' or 'for military and veterans' is for people.
  if (/ (?:and|or|&) |, /.test(who)) return false;
  // 'For drivers 60 and older' and 'for verified students' say who somebody is, and name no thing.
  if (/\d|\b(?:verified|eligible|current|active|members|personnel|all)\b/.test(who)) return false;
  const thing = THING.exec(between.trimEnd())?.[1];
  const last = thing?.split(' ').at(-1);
  return Boolean(last) && !SERVICES.test(last) && !SAFE_PLURALS.has(last) && !new RegExp(`\\b${last[0].toUpperCase()}${last.slice(1)}\\b`).test(original);
};

/** What follows a question like 'Are you a student?' must speak to that reader, and not to everybody. */
const SPEAKS_TO_THEM = /^(?:(?:then|just|now|yes|great|good news|well)[,!:]? )?(?:get|enjoy|save|take|join|start|try|claim|unlock|receive|subscribe|sign up|show|verify|use|you|we (?:offer|give|have)|pay|here|everything|this|your|it|for you|admission|entry|tickets?|grab|redeem|with|[CPFW])/;
/** 'Thursday shows are $12 for you.' */
const SPEAKS_OF_THEM = /\b(?:you|your|yours)\b/;
const FOR_ALL = /O|\b(?:sitewide|storewide|site-wide|store-wide|all orders|(?:spring|summer|fall|winter|holiday|annual|flash|big|our) sale)\b/;
/** 'Teacher? Your kid swims all summer for $20 instead of $60': what is cheaper than usual is meant for somebody. */
const IS_IN_PLACE_OF = /\b(?:your|you)\b[^.;]*(?:\bP\b[^.;]{0,30}\b(?:instead of|rather than|not)|C instead of) [PT]\b/;
/** True when a question or a greeting names the group, and the sentence behind it gives something to others. */
function isOnlyBeside(shape) {
  const [, first, second] = /^([^?!]*[?!]+) (.+)$/.exec(shape) ?? [];
  return Boolean(first) && /G/.test(first) && !IS_IN_PLACE_OF.test(second) && !/G/.test(second) && /[CPFW]/.test(second) && (FOR_ALL.test(second) || !(SPEAKS_TO_THEM.test(second) || SPEAKS_OF_THEM.test(second)));
}

const FOR_THE_OTHERS = new RegExp(`^(?: ${WORD}){0,5} (?:for|to) O`);

/** What stands around a fit, up to where another part of the sentence begins. Only there a 'not' speaks of this price. */
function aroundFit(shape, { index, 0: fit }) {
  const start = Math.max(0, ...[';', '. ', '! ', ' but ', ': '].map((stop) => shape.lastIndexOf(stop, index)));
  const behind = shape.slice(index + fit.length).split(/[,;.(–—]/)[0].split(' ').slice(0, 7).join(' ');
  return `${shape.slice(start, index + fit.length)}${behind}`;
}

/** True when it is told of the group, or when the group belongs to a thing: 'help for students', 'classes for seniors'. */
function isTold(before, after) {
  return TOLD_OF_THEM.test(before.replace(/\b(?:that|this|which)(?: is|'s) why $/, '')) || (WITH_ONE.test(before) && DOES.test(after)) || isNameOfAThing(before);
}

/** 'No monthly fee and no minimum balance for students': both are for them. */
const AND_NO_MORE = /^,? (?:and|or) (?:no (?:[a-z-]+ ){0,2}[a-z-]+|(?:[a-z-]+ ){0,2}(?:balance|fees?|deposit|minimums?))$/;

/**
 * True when the words between a price and a group leave the two together.
 * @param {{ gap?: string, deed?: string, price: string, who: string }} parts  `gap` stands between the two. `deed` is
 *   what they buy or do, and there it is already said that they pay: 'book midweek rooms from $99'. But what is free can
 *   be free for all, like books in a library.
 * @param {{ before: string, name: string, original: string }} about  `name` are the words for the group.
 */
function areOne({ gap = '', deed = '', price, who }, { before, name, original }) {
  const between = price === 'C' ? gap.replace(AND_NO_MORE, '') : gap;
  // '20% off frames and lenses for teachers and school staff' is for people, while a 'desk for students' is a thing.
  const isOfMany = /G.* (?:and|or|&) |G, /.test(who) || / (?:and|or|&) /.test(name);
  if (!(price === 'C' && isOfMany ? isOneMatter(between) : isTogether(between, original))) return false;
  if (!(price === 'F' ? isTogether(deed.replace(/\b(?:buses|trains|ferries|games|events|shows|trails|museums|concerts|movies|performances|pools|courts|lanes|exhibits|parks)\b/g, 'it'), original) : isOneMatter(deed))) return false;
  return isOfMany || !/(?:for|to) $/.test(before) || !isForAThing(`${price}${between}`.replace(/^C/, 'off'), original, name);
}

/** The groups that a way of giving a price leads to, or none when something in the sentence speaks against it. */
function groupsBy(way, { shape, groups, marks }, original) {
  const found = [];
  // To look for all places costs much more than to see that there is none.
  if (shape.search(way) < 0) return found;
  for (const fit of shape.matchAll(way)) {
    const { who, price } = fit.groups;
    const [from, to] = fit.indices.groups.who;
    const [priceFrom, priceTo] = fit.indices.groups.price;
    const before = shape.slice(0, from);
    const name = marks[count(before, ANY_LETTER)]?.words ?? '';
    const isTheirs = /\b(?:your|our|my|every|each|\d+)\b/.test(who.replace(/\([^)]*\)/g, ''));
    if (isTheirs || (from === fit.index && isTold(before, shape.slice(to))) || NOT_SO.test(aroundFit(shape, fit).replace(NO_HARM, ' ')) || !areOne(fit.groups, { before, name, original })) continue;
    // 'Students save big with coupons: 50% off for everyone.'
    if (from < priceFrom && FOR_THE_OTHERS.test(shape.slice(priceTo))) continue;
    const first = count(before, 'G');
    const { words } = marks[count(shape.slice(0, priceFrom), ANY_LETTER)];
    found.push({ price, words, groups: groups.slice(first, first + count(shape.slice(from, to), 'G')) });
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
/** So many sentences get a closer look. The fullest of 619 real pages had 35 with a group and something like a price. */
const MOST_LOOKED = 400;
/** A quick first look: without a group and a price in it, a sentence needs no second one. */
const MAY_TELL = [/[$€£%]|without (?:any )?(?:charge|cost)\b|(?:senior|student|child(?:ren['’]s)?|youth|military|veteran) (?:rate|price|fare)|(?:exclusive|preferred|discounted) [a-z ]{5,20} (?:pricing|prices?|rates?|savings)|\d\.\d\d\b|cents|bucks|dollars?|free|\bon us\b|complimentary|discount|half|percent|no (?:cost|charge|cover|admission|tuition|deposits?|dues|fares?|shipping)\b|fees?\b|pays? no\b|without paying|on the house|credit|waive|reduced|special|lower|savings|nothing|(?:third|quarter|fifth|tenth) (?:off|less|cheaper|of (?:the|our|what))|cheaper|waiv|forgiven|refunded|price of one|for one|get one|exempt|in-(?:state|district|county)|resident|(?:not|never|n['’]t) (?:have to )?(?:pay|charge)|reductions?\b/i, new RegExp(`\\.edu\\b|\\bschool (?:e-?mail|address|account)\\b|\\b(?:poverty|median income|(?:state|area) median|income is)\\b|\\byour (?:household|family)\\b|\\b(?:college|university) (?:photo |student )?ids?\\b|\\b(?:${PEOPLE.map(({ words, short }) => (short ? `${words}|${short}` : words)).join('|')})`)];
/** The menu and the foot of a site stand on all its pages, and several rules ask the same of a sentence: the last answers are kept. */
const ASKED = new Map();
const MOST_ASKED = 6_000;
/** True when a text can name a group. It is looked at in small letters, which is faster than a pattern for both. */
export function mayName(text) {
  const known = ASKED.get(text);
  if (known !== undefined) return known;
  const may = MAY_TELL[1].test(text.toLowerCase());
  if (ASKED.size === MOST_ASKED) ASKED.clear();
  if (text.length <= MOST.said) ASKED.set(text, may);
  return may;
}

/** The sentences that name a group and a price at all. Only these are worth a closer look. */
export function tellingOf(sentences) {
  const telling = [];
  let looked = 0;
  for (const sentence of sentences.slice(0, MOST_SENTENCES)) {
    if (telling.length === MOST_TELLING || looked === MOST_LOOKED) break;
    if (sentence.length > MOST.said || !MAY_TELL[0].test(sentence) || !mayName(sentence)) continue;
    looked++;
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

/** Two words are no sentence, but they can be a row of a list: 'Seniors: $9'. */
const IS_A_ROW = /^\p{L}[^:$€£]{2,40}(?::? [$€£]\s?\d|: free$)/iu;

/** The quick look: a group and something lower, and no word of another matter. */
/** 'Students pay a $5 application fee instead of $30.' */
const IS_LOWER_FEE = /T[^.;:]{0,40}\b(?:instead of|rather than|down from|not)\b[^.;:]{0,30}T/;
const isPromising = (shape) => shape.includes('G') && (/[CPFNW]/.test(shape) || IS_LOWER_FEE.test(shape)) && !ABOUT_OTHERS.test(shape) && !shape.endsWith('?');
/** A word for saving right at a group: 'our student discount', 'with student savings', 'a special student rate'. */
const AT_GROUP = new RegExp(`(?<group>G)(?:'s?)? (?:${WORD} )?(?:W|savings|saver)\\b|\\b(?:special|exclusive|reduced|lower|discounted|preferred|W) (?:for )?(?:${WORD} )?(?<group2>G)`, 'g');
/** Who has to prove something for a price does not pay what everybody pays. */
export const HAS_TO_PROVE = /\b(?:qualif(?:ying|ied)|eligible|verif(?:y|ied|ying|ication)|proof of|(?:valid|current) (?:[a-z-]+ ){0,3}(?:id|ids|identification|card|e-?mail)|with (?:(?:an?|your|their) )?(?:[a-z-]+ ){0,2}(?:ids?|identification)|card ?holders?|with (?:an?|your|their) (?:[a-z-]+ ){0,2}(?:badge|lanyard|license)|with (?:an?|your|their) (?:reduced|discount|half)[- ](?:fare|rate|ride|price)? ?(?:card|pass|permit))\b|\.edu\b|\b(?:with|show|present|use|using|bring|flash|carry|swipe|scan|got|have|hold|hold up|wear|tap|leave) (?:(?:an?|your|their|valid|current|any) )*(?:[a-z]+ ){0,2}G (?:photo )?(?:ids?|identification|cards?|status|e-?mail|verification|badges?|lanyards?)\b/;

/** Who pays less because they get help with money had to prove that to somebody already. */
const GETS_AID = new RegExp(`\\b(?:receiv(?:e|es|ing)|gets?|getting|uses?|has|have|enrolled in|participat(?:e|es|ing) in|qualif(?:y|ies) for|on|with|show|showing|present|using|use|hold|holds) (?:(?:an?|your|their|valid|active|current) )*${AID}\\b|\\b${AID} (?:ebt )?(?:card|recipient|participant|household|customer|member)`);

/** Who shows how little they earn for a price does not pay what all pay. */
const IN_NUMBERS = /\bincomes?\b.*\b(?:poverty|median)\b|\byour (?:household|family)\b.*(?:or less|below|under)\b/;
const HAS_LITTLE = /\b(?:low|lower|limited|fixed)[- ]incomes?\b|\bincome[- ](?:qualified|qualifying|eligible)\b/;

/** The groups for which a sentence has only a price, with that price, and whether the sentence shows that others pay more. */
function plainIn(said, { shape, groups }, found) {
  const named = [...shape.matchAll(AT_GROUP)].map(({ index, 0: words }) => groups[count(shape.slice(0, index + words.indexOf('G')), 'G')]);
  const isMore = new Set([...named, ...found.filter(({ price }) => price === 'W').flatMap((one) => one.groups)]);
  const low = said.toLowerCase();
  // 'The same 10%' is the one of the sentence before.
  const isShown = HAS_TO_PROVE.test(low) || HAS_TO_PROVE.test(shape) || /\bsame N\b/.test(shape);
  const others = othersIn(said);
  const isLower = new Set(found.filter(({ price }) => /[CF]/.test(price)).flatMap((one) => one.groups));
  return [...new Set(found.flatMap((one) => one.groups))].filter((group) => !isLower.has(group)).flatMap((group) => {
    const all = found.filter((one) => /[PN]/.test(one.price) && one.groups.includes(group)).flatMap(({ words }) => pricesIn(words));
    // '$5 student tickets, $10 adult tickets': two ways of reading it can lead to both prices.
    const mine = all.filter((one) => !others.some((other) => other.money === one.money && other.percent === one.percent));
    const own = mine.length ? mine : all;
    return own.length ? [{ group, own, isProven: isMore.has(group) || isShown || (group === 'assistance' && (GETS_AID.test(low) || IN_NUMBERS.test(low) || (HAS_LITTLE.test(low) && /\b(?:our|we|us|qualify for|eligible for)\b/.test(low)))) || besideOthers(own, others) === 'less' }] : [];
  });
}

const MOST_MARKS = 14;
/** Accessories and the like are for sale beside what somebody pays for again and again. */
const BESIDE = /\b(?:select|accessor(?:y|ies)|devices?|hardware|merch(?:andise)?|apparel|parking|shipping|workshops?|gift shop|food|drinks?)\b/i;

/** 'Lumora Student: half the price' is the plan for students, like 'Student: half the price'. */
function withoutOwnName(shape, names) {
  const [, first] = /^(\S+) (?:premium |plus |pro )?G ?:/.exec(shape) ?? [];
  return first && names?.includes(first.replace(/[^\p{L}\p{N}]/gu, '')) ? shape.slice(first.length + 1) : shape;
}

/** 'Teachers, don't pay full price: 20% off is yours.' Nobody is told to pay more here. */
const NOT_IN_FULL = /(?<before>^|[,.!?;:] |\b(?:and|so) )(?:don['’]t|do not|never|why|no need to|stop) pay(?:ing)? (?:the )?(?:full|regular|retail)(?: (?:price|fare|rate|cost))?(?: again)?[.!?:;,–—-]+ ?/i;
/** True when a sentence itself makes it doubtful that the group pays less now. `plainly` is without the reason for it. */
const isAgainstIt = ({ said, plainly, shape }, today, names) => isDoubtful(shape, plainly, names) || isPaidTo(said) || isNoLess(plainly, shape) || isOnlyBeside(shape) || timeOf(said, dayIn(today)) !== 'now';

/** '10% off, all year, for students': words between the saving and the group that only say when. */
const WHENEVER = /, (?:all year(?: long| round)?|year[- ]round|every day|any day|no limit|always|any ?time|every time),(?= (?:for|to)\b)/i;
/**
 * What a sentence offers and to whom, or null when it does not truly give a group a lower price. Of a group in `plain`
 * it is not known yet whether its price is lower.
 * @param {string} sentence
 * @param {string} [today]  Like '2027-01-01'. Without it, no sentence with a date in it is an offer.
 * @param {string[]} [names]  How this company is called, in letters.
 * @returns {Offer | null}
 */
export function offerIn(sentence, today, names) {
  const said = sentence.replace(/^[\s•·*–—-]+(?=[\p{L}\p{N}$€£])/u, '').trim();
  if (said.length > MOST.said || ((said.length < 12 || said.split(' ').length < 3) && !IS_A_ROW.test(said)) || UNFINISHED.test(said)) return null;
  const plainly = inDigits(withoutReason(said)).replace(NOT_IN_FULL, '$<before>').replace(WHENEVER, '');
  const shaped = readShape(plainly);
  const shape = withoutOwnName(shaped.shape, names);
  // So much in one sentence is a table or a menu that ran together, and no sentence.
  if (count(shape, ANY_LETTER) > MOST_MARKS || !isPromising(shape) || isAgainstIt({ said, plainly, shape: shaped.shape }, today, names)) return null;
  // What is said in a strange way is believed only when the sentence itself shows the saving.
  const isStrange = isStrangeBefore(shaped.shape, plainly, names);
  const usual = isStrange ? [] : waysFor(shape).flatMap((way) => groupsBy(way, { ...shaped, shape }, plainly));
  const isSettled = new Set(usual.filter(({ price }) => /[CF]/.test(price)).flatMap((one) => one.groups));
  const isOdd = isStrange && /\b(?!(?:fixed|limited|retired|used|need|appreciated|honou?red|valued)\b)[a-z]+ed\b/.test(shape.slice(0, shape.search(ANY_LETTER)));
  const open = isOdd || NOT_SO.test(shape.replace(NO_HARM, ' ')) ? [] : openlyIn(plainly, { ...shaped, shape }, { areOne, isNameOfAThing }).filter((one) => !isSettled.has(one.groups[0]) && (!isStrange || one.price === 'C'));
  const found = [...usual, ...open];
  if (!found.length) return null;
  const dear = payNoLess(shaped.marks);
  const groups = [...new Set(found.flatMap((one) => one.groups))].filter((group) => !dear.has(group));
  if (!groups.length) return null;
  const worth = Math.max(...found.map(({ price }) => WORTH[price]));
  const hasNumber = /[\d]\s?(?:%|percent)|[$€£]\s?\d/.test(said) ? 4 : 0;
  // Some pages say everything twice, once for the eye and once for those who listen to it.
  const isDoubled = saysTwice(said) ? 12 : 0;
  const goesOn = /[:,]$/.test(said) ? 6 : 0;
  const plain = plainIn(said, shaped, found).filter(({ group }) => groups.includes(group));
  return { groups, said, plain, score: worth + hasNumber + (isWhole(said) ? 3 : 0) + Math.min(groups.length, 3) - said.length / 60 - isDoubled - goesOn - (BESIDE.test(said) ? 6 : 0) };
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
const IS_LABEL = /^(?:[a-z]+ )?G(?: ?\([^)]*\))? ?:?$/;
const IS_PRICE = /^[PF]$/;
/** A label that says who somebody is. */
const IS_SOMEBODY = /\b(?:child(?:ren)?|kids?|youths?|infants?|toddlers?|teens?|juniors?|members?|famil(?:y|ies)|guests?|visitors?|residents?|(?:general|regular|standard|full)(?: (?:admission|price|fare|rate))?|adults?|everyone|everybody)\b/i;
const isLabel = (text = '') => text.length > 1 && text.length < 60 && /^\p{L}[^$€£%:]*$/u.test(text) && (IS_SOMEBODY.test(text) || mayName(text));
const isMoney = (text = '') => text.length < 40 && /^[$€£]\s?\d/.test(text) && shapeOf(text).shape === 'P';
/** So many rows of a table are looked at above and below one. */
const MOST_ROWS = 12;

/**
 * True for a label in a table with two columns, who somebody is and what they pay, where one of the rows is for adults
 * or for everybody. In a table with more columns, or with the price in front, the price behind a label is that of something else.
 */
function isInTwoColumns(blocks, at) {
  const isRowAt = (from) => isLabel(blocks[from]) && isMoney(blocks[from + 1]);
  let from = at;
  let to = at;
  while (at - from < 2 * MOST_ROWS && isRowAt(from - 2)) from -= 2;
  while (to - at < 2 * MOST_ROWS && isRowAt(to + 2)) to += 2;
  return !isMoney(blocks[from - 1]) && !isMoney(blocks[to + 2]) && rowsOfOthers(blocks.slice(from, to + 2)).length > 0;
}

/**
 * Rows of a list of prices, where the group is one piece of text and its price the next: 'Seniors (65+):' and '$24'.
 * A colon shows that the two belong together. Without one they only do in a table of two columns.
 * @param {string[]} blocks
 */
export const rowsIn = (blocks) => rowsAt(blocks).map(({ said }) => said);

/** The same with the place where each of them stands. */
export function rowsAt(blocks) {
  // Only so many rows are looked at, for the same reason.
  const rows = blocks.flatMap((block, at) => ((block.endsWith(':') ? block.length < 80 && (blocks[at + 1] ?? '').length < 40 : isLabel(block) && MAY_TELL[1].test(block) && isMoney(blocks[at + 1]) && isInTwoColumns(blocks, at)) ? [at] : [])).slice(0, MOST_TELLING);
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
