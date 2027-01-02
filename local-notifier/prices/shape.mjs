import { inDigits } from './digits.mjs';
import { DEGREE, PEOPLE, SCHOOL_MEALS, SERVES, SMALL_INCOME } from './people.mjs';

/**
 * Turns a sentence into its shape: what matters in it becomes one capital letter, and the rest stays in small letters.
 * 'Students and teachers save 71%.' has the shape 'G and G C.'. What each letter means stands in `sentences.mjs`.
 */

/** Short benefit names that are also plain words. Only in capital letters they are meant. */
const IN_CAPITALS = /\b(?:SNAP|WIC|SSI|EBT|TANF|EMTs?|EMS|RNs|LPNs|LVNs|CNAs)\b/;
const PLAIN_TWINS = /\b(?:snap|wic|ssi|ebt|tanf|emts?|ems|rns|lpns|lvns|cnas)\b/i;

/** Words that turn a lower price for a group into a thing with a name: 'student discount', 'senior tickets'. */
export const KIND = '(?:plans?|memberships?|subscriptions?|offers?|deals?|tiers?|tickets?|tix|pass(?:es)?|admission|fares?|editions?|licen[sc]es?|specials?|promo(?:tion)?s?|pricing|prices?|rates?|savings|packages?|packs?)';
/** What shows that somebody belongs to a group. */
export const PROOF = '(?:(?:photo |staff |employee |award )?(?:ids?|badges?|lanyards?|letters?|folders?|booklets?)|ids?|identification|cards?|e-?mails?(?: address)?|address|status|verification)';
/** 'Student monthly pass' is a student pass. */
export const HOW_LONG = '(?:(?:monthly|annual|yearly|weekly|season|semester|summer|digital|rush) )?';
/** 'Senior Saver plan'. */
const NAMED_PLAN = '(?:saver|value|advantage|select|choice|basic|essentials?|unlimited) (?:plans?|rates?|pass(?:es)?|fares?|memberships?|packages?)';
/** After one of the short words, only this can follow. 'Senior manager' and 'military jacket' are no people with a price. */
const AFTER_SHORT = new RegExp(`^(?:['’]s)?(?:\\s*$|\\s*[,.;:)!?/&+|–—]|\\s+\\(|\\s+-\\s|\\s+(?:and|or|for|with|who|at|in|you|may|can|could|will|must|get|gets|save|saves|receive|receives|pay|pays|ride|rides|travel|enjoy|qualify|(?:(?:travell?ing|flying|moving|deployed|stationed|home) )?on (?:orders|duty|leave)|free|rush(?= |$)|discount(?:s|ed)?|${HOW_LONG}${KIND}|${NAMED_PLAN}|(?:discount )?programs?(?= (?:and|to|for|gives?|offers?)\\b)|${PROOF}|[$€£\\d(])(?![a-z])|\\s+(?:is|costs|starts at) (?:just |only )?[$€£])`);

/** People who are meant when such a word stands before them: customers of a school, or a crowd to be proud of. */
/** 'Families with two or more students enrolled': how many of them there are, and not who they are. */
const SO_MANY = /\b(?:one|two|three|four|five|six|ten|twelve|\d+) or more $/;
const NOT_THEM = /(?:\b(?:new|first[- ]time|beginner|prospective|incoming|future|their|his|her|these|million|millions|thousands?|hundreds?|(?<![$€£\d.,]|\bk-|\bk–)\d+(?:[.,]\d+)*[km]?\+?)(?: of)?(?: (?:other|fellow|happy|active))?|-)\s*$/;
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
/** 'Our customers who have turned 60' are all customers of that age. */
const COME_HERE = /^(?:(?:older|mature|elderly|senior|student|military|veteran|teacher) )?(?:customers|drivers|shoppers|diners|borrowers|renters|clients|patients|readers|commuters|guests|members|patrons|riders|visitors|residents|passengers|subscribers|travell?ers|neighbou?rs)(?: |$)/;
/** 'Your hospital badge' belongs to the reader, and tells who they are. */
const IS_A_PAPER = /\b(?:badges?|ids?|cards?|lanyards?|letters?|orders|dd-?214s?|benefits?|folder|booklet|e-?mails?(?: address)?|shirts?|plates|service|assistance|vouchers?)$/;
const THEIR_OWN = new RegExp(`^ (?:${PROOF}|${NAMED_PLAN}|(?:discount )?programs? and|discount(?:s|ed)?|${KIND})\\b`);
/** And these things are called after people, but are for everybody. */
const NOT_FOR_THEM = new RegExp(`^(?:'s?\\s+(?!discount|${KIND}\\b)[a-z]|\\s*(?:day|days|memorial|affairs|administration|hospitals?|homes?|association|union|living|center|housing|loans?|debt|athletes?|drivers?|of the)\\b)`);

const EVERYBODY = '(?:everyone|everybody|anyone|anybody|(?:all|new|existing|returning|other|regular|prime|premium|plus) (?:users|customers|members|people|guests|visitors|subscribers|shoppers|buyers|patrons|riders|passengers|drivers|readers|clients|patients|travell?ers|ages|comers|orders)|customers|members|subscribers|users|individuals?|famil(?:y|ies)(?: members)?|business(?:es)?|professionals|adults?|freelancers|parents|creators|beginners|companies|start-?ups|teams|friends|couples|hobbyists|first-time buyers)';

const AMOUNT = '[$€£]\\s?\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?';
const UP_TO = '(?:(?:up to|over|more than|at least|as much as|an?|extra|additional|flat|another|of) )*';
const PER = '(?: ?(?:usd|us))?(?: ?\\/ ?[a-z]{1,8}\\b|(?: every \\d{1,2} (?:weeks|months|days))|(?: (?:per|a|each|an|every) (?:month|mo|year|yr|week|wk|day|visit|class|night|person|ticket|user|seat|session))|(?: (?:monthly|annually|yearly|weekly|each)))*';
const PERCENT = '\\d{1,3}(?:\\.\\d+)?\\s?(?:%|percent)';

/** What the fee is for that somebody does not have to pay. 'No hidden fees' is for everybody. */
const A_FEE_FOR = '(?:monthly|annual|maintenance|service|enrol?lment|sign-?up|activation|membership|joining|initiation|startup|set-?up|application|late|booking|reservation|registration|processing|transfer|delivery|baggage|bag|admission|entrance|entry|overdraft|cancellation|installation|origination|admin(?:istrati(?:on|ve))?|cover|parking|equipment|account|ticketing|convenience|exam|testing|transaction|atm|payment|installment|vehicle|entry)';

const CUT = [
  `${UP_TO}(?:${PERCENT}|${AMOUNT})${PER} (?:(?:tuition|price|rate|fare|fee|membership|admission|ticket|bill|premium|rent|course|program|service|subscription|monthly|annual) ){0,2}(?:off|discounts?|savings?|less|cheaper|lower|reductions?|breaks?|cut|under (?:the |our )?(?:[a-z]+ ){0,2}?(?:price|rate|plan|fare))\\b`,
  // 'A $12 monthly credit on water service', while a 'store credit' is no lower price.
  `${UP_TO}${AMOUNT}${PER} (?:(?:monthly|annual|yearly|quarterly|bill|service) )+credits?\\b`,
  `[$€£]0(?:\\.00)? (?:${A_FEE_FOR} )+fees?\\b`,
  `\\b(?:sav(?:e|es|ing|ings)|discounts?|reduction) ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER}(?: (?:off|or more))?`,
  '\\bhalf[- ](?:price[ds]?|off|fares?|rates?)\\b',
  // 'Cut by half', 'half of what others pay', 'half as much', 'two thirds of the published price'.
  '\\b(?:cut|reduced|lowered|slashed|drops?|falls?|goes down) (?:by half|in half|(?:by )?(?:a|one)[- ](?:third|quarter|fifth|tenth))\\b|\\bhalf (?:of )?what\\b|\\bhalf as much\\b|\\b(?:one[- ]half|half|two[- ]thirds|three[- ]quarters|one[- ]third|\\d\\/\\d) (?:of )?(?:the|our) (?:[a-z-]+ ){0,3}?(?:price|rate|fare|cost|admission|tuition|fee|dues)s?\\b',
  // 'A tenth off the rent', 'two for the price of one'.
  '\\b(?:(?:an?|one)[- ])?(?:third|quarter|fifth|tenth)[- ](?:off|less|cheaper)\\b',
  '\\b(?:two|three|four|five|2|3|4|5) (?:[a-z]+ ){0,2}for the price of (?:one|two|three|four|1|2|3|4)\\b|\\bb\\.?o\\.?g\\.?o\\b|\\bbuy one (?:[a-z]+ ){0,4}?,? ?(?:and )?get (?:one|(?:the|a) (?:second|next|other)(?: one)?) (?:free|half off)\\b',
  '\\bfor the price of (?:one|1)\\b|\\b(?:two|2)[- ]for[- ](?:one|1)\\b|\\bbuy one,? get one(?: free)?\\b',
  // '12% comes off your total', 'we knock $5 off', 'we trim 10% from your premium'.
  `${UP_TO}(?:${PERCENT}|${AMOUNT})${PER} (?:(?:is|are|will be|gets?) )?(?:comes?|taken|knocked|deducted|subtracted) (?:off|from)\\b`,
  `\\b(?:take|trim|cut|knock|shave|subtract|deduct|drop|slice)s? ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER} (?:off|from)\\b`,
  // 'It lowers the price of any plan by $8 a month.'
  `\\b(?:lower|reduce|cut|drop|trim|slash)(?:s|ed)? (?:[a-z'-]+ ){0,4}?(?:price|cost|rate|premium|bill|fare|fee|tuition|rent|dues|total)s?(?: [a-z'-]+){0,4}? by ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER}`,
  // 'Veterans do not pay it', 'seniors are exempt from the entry fee'.
  `\\b(?:do(?:es)?(?: not|n't)|never|will not|won't) (?:pay|charge) (?:(?:an?|any|the|our) )?(?:${AMOUNT}${PER} )?(?:${A_FEE_FOR} |young |driver |renter |bag |late-night )+fees?\\b`,
  "\\bdo(?:es)?(?: not|n't) (?:have to )?pay(?: (?:it|this|for (?:admission|entry|parking|shipping|delivery)))?(?=$|[.,;!])",
  `\\bexempt from (?:(?:the|our|all|any|paying) )*(?:${AMOUNT}${PER} )?(?:[a-z-]+ ){0,5}?(?:fees?|charges?|deposits?|dues|admission|tuition)\\b`,
  '(?<=\\bpays? )half\\b',
  '\\b(?:never|do(?:es)?(?: not|n\'t)) (?:have to )?pay (?:for )?(?:(?:an?|any|the|our) )?(?:cover|admission|tuition|fares?|deposits?|shipping|dues|installation|activation|set-?up|delivery)\\b(?! (?:more|extra|again))',
  // 'The surcharge does not apply to service members'.
  '\\b(?:fees?|surcharges?|charges?) do(?:es)?(?: not|n\'t) apply(?= to\\b)',
  // 'A quarter of the usual price', 'green fees drop to $30'.
  '\\b(?:(?:an?|one) (?:third|quarter|fifth|tenth)|two thirds) of (?:the|our|what) (?:(?:regular|usual|normal|full|standard|adult|others|everyone else) )+(?:price|rate|fare|cost|admission|tuition|pays?)\\b',
  `\\b(?:drops?|falls?|goes down|go down|comes down|come down|(?:is|are) (?:reduced|lowered|cut)) to (?:just |only )?${AMOUNT}${PER}`,
  '\\bhalf (?:of )?the (?:(?:regular|usual|normal|full|standard|adult|cash) )*(?:price|rate|fare|cost|admission|tuition)\\b',
  // 'Volunteer firefighters have half of their tuition waived'.
  `(?:\\bhalf|(?<![\\d.])[1-9]\\d ?(?:%|percent)) of (?:the|their|your|all) (?:[a-z]+ ){0,2}?(?:tuition|fees?|dues|premiums?|bills?|charges?) (?:(?:is|are) )?(?:waived|covered|taken off)\\b`,
  // '80% of the regular water rates'.
  `(?<![\\d.])[1-9]\\d(?:\\.\\d+)? ?(?:%|percent) of (?:the|our) (?:regular|standard|normal|full|usual|adult|posted) (?:[a-z]+ ){0,4}?(?:rates?|prices?|fares?|cost|tuition|premium)\\b`,
  `\\bno (?:${A_FEE_FOR} )*(?:fees?|charge|cost)\\b`,
  // 'They pay no lab fee', 'the fee is zero', 'they get their fee back'.
  '(?<=\\b(?:pays?|charged|owes?|with|have|has) )no (?:[a-z-]+ ){0,3}?(?:fees?|deposits?|shipping|charges?|surcharges?|tuition)\\b',
  '\\b(?:fees?|deposits?|dues) (?:is|are) (?:zero|nothing|\\$0)(?![.\\d])|\\b(?:gets?|have|has) (?:their|your|the) (?:[a-z-]+ ){0,3}?(?:fees?|deposits?) (?:back|refunded|forgiven|waived|removed|comped|covered)\\b|\\b(?:admission|entry|fees?) comped\\b',
  // 'Monthly fee: none for students'.
  '\\bfees?: (?:none|waived)\\b',
  // 'A $9 credit on their bill' is taken off it, while a store credit is not.
  `${UP_TO}${AMOUNT} (?:bill |statement |service )?credits? (?:on|off|toward) (?:the|your|their|each|every|an?) (?:[a-z]+ ){0,2}(?:bills?|charges?|rates?|premiums?|fares?)\\b`,
  // '30% below retail'.
  `\\bsavings (?:are|is|come to|of) ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER}`,
  `${PERCENT} (?:back|credit|rebate)\\b(?! (?:in|as) (?:store|points|rewards))|\\bdiscounted (?:by )?${UP_TO}${PERCENT}|${UP_TO}${PERCENT} (?:classroom|lifetime|everyday|in-store|online|automatic|permanent|year-round) (?:discount|savings?)\\b`,
  `\\b(?:lowered|reduced|cut|dropped|discounted) by ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER}|\\brefunds? ${UP_TO}(?:${PERCENT}|${AMOUNT})${PER} of\\b|${UP_TO}(?:${PERCENT}|${AMOUNT}) (?:disappears|vanishes|drops off|falls off)\\b`,
  `${PERCENT} (?:below|under) (?:the )?(?:retail|list|regular|msrp|standard|normal|market|our)(?: (?:price|rate|value)s?)?\\b`,
  // '10% below the lowest coach fare'.
  `${PERCENT} (?:below|under|less than|lower than|cheaper than) (?:(?:the|our|what) )?(?:[a-z-]+ ){0,3}(?:price|rate|fare|cost|tuition|premium)s?\\b`,
  '(?<=\\b(?:pays?|with|owes?) )no (?:tuition|admission|cover|fare|dues)\\b',
  // '$0 registration', 'we never charge them the $25 setup fee', 'without paying the $120 fee', 'skip the $25 fee'.
  `[$€£]0(?:\\.00)? (?=(?:${A_FEE_FOR} ?)+(?![a-z]))`,
  `\\b(?:never|not|no longer|without|[a-z]+n't) (?:(?:have|need) to )?(?:be |being |get )?(?:pay|paying|paid|charge|charging|charged|billed|owe) (?:(?:them|you|these|him|her) )?(?:(?:the|our|an?|any|that|this|usual|regular) )*(?:${AMOUNT}${PER} )?(?:[a-z-]+ ){0,4}?(?:fees?|charges?|deposits?|tuition|dues|admission|fares?|surcharges?)\\b`,
  `\\b(?:skips?|avoids?|forget) (?:the|our|that|all|any) (?:${AMOUNT}${PER} )?(?:[a-z-]+ ){0,3}?(?:fees?|charges?|deposits?|dues)\\b`,
  `\\b(?:the|our|your|that|this) (?:${AMOUNT}${PER} )?(?:[a-z-]+ ){0,4}?(?:fees?|charges?|deposits?|dues)(?: \\([^)]{1,30}\\))? (?:(?:is|are) (?:on us|zero|dropped|forgiven|removed|gone|not charged)|(?:does|do)(?: not|n't) apply|goes away|disappears?)\\b`,
  `\\bwaived (?:[a-z-]+ ){0,3}?(?:deposits?|admission|entry|enrollment)\\b|\\bwaivers? of (?:the|our|any) (?:${AMOUNT}${PER} )?(?:[a-z-]+ ){0,4}?(?:fees?|charges?|deposits?|dues)\\b`,
  // 'At no extra cost' only says that a thing is included.
  '\\b(?:at )?no cost\\b',
  // 'Customers 65 and older can have the $11.50 basic monthly charge removed'.
  `(?<![a-z])${AMOUNT} (?:(?!late|overdue|returned|penalty)[a-z]+ ){0,3}(?:fee|charge|deposit) (?:removed|dropped|credited|forgiven|waived|refunded|covered|taken off|cut)\\b`,
  `(?<![a-z])(?:${AMOUNT} )?(?:${A_FEE_FOR} )*(?:fees?|costs?|charges?|tuition|admission|dues) (?:(?:is|are|will be|can be) )?waived\\b`,
  `\\bwaiv(?:ed?|es|ing) (?:the |your |our |all |their |that |this )?(?:${AMOUNT}${PER} )?(?:[a-z-]+ ){0,4}(?:fees?|charges?|tuition|deductibles?|dues|deposits?)\\b`
].join('|');
/** 'Free' as in 'ad-free' or 'feel free' has nothing to do with money, and a free guide is no lower price. */
const FREE = "\\b(?:for free|free of charge|complimentary|(?:tuition|fare|fee|cost)-free|without (?:paying|charge)|pays? nothing|costs? nothing|on the house|(?<!\\bfeel )(?<![-'’])free)(?! (?:[a-z-]+ )?(?:guides?|resources?|toolkits?|curriculum|webinars?|newsletters?|lesson plans?|worksheets?|templates?|downloads?|samples?)\\b)(?! (?:from|up|time|range|speech|spirit|guides?|resources?|content|toolkits?|curriculum|webinars?|workshops?|e-?books?|newsletters?|lesson plans?|lessons?|consultations?|quotes?|advice|worksheets?|templates?|downloads?|tools?|samples?|materials?|events?|and open|to (?:choose|cancel|ask|explore|contact|bring|call|go|leave|come|move|take|do|make|work|share|speak|say|add|change|stop|talk|reach|decide|roam))\\b)(?![-'’])\\b|(?<=\\b(?:months?|weeks?|days?|years?)(?: of (?:[a-z+]+ ){1,2}| ))on us(?=$|[.,;!)]| when\\b| with\\b)|(?<=\\b(?:is|are|it's) (?:always |all )?)on us(?=$|[.,;!)]| (?:when|with|any|every|all|on|before|after|until|each|at)\\b)";
const LOWER_WORD = '\\b(?:reduced|lower|discounted) tuition\\b|\\bspecial (?:[a-z]+ ){0,2}?(?:fares?|tuition|admission)\\b|(?<=\\b(?:exclusive|special|preferred|discounted) (?:student|military|veteran|senior|teacher|educator|healthcare|first responder) )(?:pricing|prices?|rates?|savings)\\b|(?<!\\b(?:ask|asks|apply|look|sign up|eligible) for (?:the|our|a) (?:same )?)(?<=\\b(?:pays?|gets?|for|at|receives?|qualif(?:y|ies) for|charged?|enjoys?) (?:only )?(?:the|our|a) (?:same )?)(?:senior|student|child(?:ren)?(?:\'s)?|kids?\'?|youth|matinee|member|employee|group|military|reduced|lower|lowest|trainee|concession)(?:\'s)? (?:rates?|prices?|fares?|pricing|admission|discount)\\b|(?<=\\bpays? (?:the |an? |our )?)(?:in-(?:state|district|county)|resident|member|children[\'s]*|child|youth) (?:tuition(?: rates?)?|rates?|prices?|fares?|admission)\\b|\\b(?:reduced[- ](?:fee|fare|price|rate|cost) (?!(?:for|to|on|of|is|as|at|in|with|when|if|plus|this|always)\\b)(?:[a-z]+ )?[a-z]+s\\b|(?:matinee|child|children(?:\'s)?|kids\'?|member|senior|student|group|employee) (?:pricing|rates?|prices?)(?= (?:applies|apply|is|are|also|all day))|discounts?|discounted (?:(?!(?:student|military|veteran|senior|teacher|educator|nurse|healthcare|college)s? )[a-z]+ )?(?:rates?|prices?|calls?|service calls?|pricing|memberships?|plans?|tickets?|admission|subscriptions?|fees?)|reduced (?:(?!(?:student|military|veteran|senior|teacher|educator|nurse|healthcare|college)s? )[a-z]+ )?(?:rates?|prices?|admission|fees?|pricing|fares?)|special (?:rates?|pricing|prices?)|exclusive (?:rates?|pricing|prices?)|lower (?:rates?|prices?)|(?:lower|reduced|discounted) (?:[a-z]+ )?premiums?|per diem rates?|(?:exclusive|special|extra|big) savings)\\b';

/** Money after one of these is what to spend first, or what it used to cost. */
const NO_OFFER_BEFORE = /\b(?:over|above|under|exceed(?:s|ing)?|at least|minimum(?: of)?|spend(?:ing)?|orders? (?:of|over)|purchases? (?:of|over)|worth(?: of)?|valued? (?:at|of)|regular(?:ly)?|normal(?:ly)?|usual(?:ly)?|original(?:ly)?|retail|instead of|rather than|(?:down|reduced|marked down) from|compared (?:to|with)|was|were|more than)(?: price)?(?: of)?:?\s*$/;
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
  // These two hold words that mean something else alone: 'free', and 'students'.
  ['G', pattern(`\\b(?:${SCHOOL_MEALS})(?![a-z])`), 'assistance'],
  ['G', pattern(`\\b(?:${SERVES})*(?:(?:military|veteran)(?:[- ](?:affiliated|connected))? students|student veterans)(?![a-z])`), 'military'],
  ['G', pattern(`\\b(?:${SMALL_INCOME})(?![a-z])`), 'assistance'],
  ['C', pattern(CUT)],
  ['P', pattern(`${AMOUNT}${PER}`)],
  ['F', pattern(FREE)],
  ['W', pattern(LOWER_WORD)],
  ['N', pattern(`\\b${PERCENT}`)],
  ...PEOPLE.map(({ group, words }) => ['G', pattern(`\\b(?:${words})(?![a-z])`), group]),
  ...PEOPLE.filter(({ short }) => short).map(({ group, short }) => ['G', pattern(`\\b(?:${short})(?![a-z])`), group, true]),
  ['O', pattern(`\\b${EVERYBODY}\\b`)],
  // 'Show your college ID' asks for a student as well.
  ['G', pattern('\\b(?:college|university)(?= (?:photo |student )?ids?\\b)'), 'students'],
  // 'Got a .edu email?' asks for a student, when the sentence names nobody else. It is the last, so that it knows.
  ['G', pattern('(?:(?<![a-z0-9])\\.edu|(?<=\\b(?:with|using|use) (?:your|an?) )school)(?= (?:school |college |university )?(?:e-?mail|address|account))'), 'students', true]
];
/** Schools give such an address to these people as well. */
const AT_A_SCHOOL = /\b(?:staff|employees?|alumni|administrators?|faculty|researchers?)\b/;

/** '60 and up' without anybody before it is an age, unless something else is counted: 'orders of 60 and up', '55+ channels'. */
const IS_BARE_AGE = /^(?:age[sd]? )?\d/;
const IS_COUNTED = {
  before: /(?:[$€£#]|\b(?:orders?|purchases?|groups?|part(?:y|ies)|quantit(?:y|ies)|packs?|sizes?|scores?|scoring|scored|buy|grades?|sets?|weigh\w*|speeds?|models?|over|more than|under|up to|than|spend|temperatures?|highs?|lows?)(?: (?:of|over|is|are|in|the))*) ?$/,
  after: /^ ?(?:%|percent\b|(?!plans?\b|tenants\b|drivers\b|players\b|shoppers\b|diners\b|readers\b|skiers\b|golfers\b|swimmers\b|renters\b|owners\b|couples\b|households\b|visitors\b|patrons\b|members?\b|discounts?\b|rates?\b|tickets?\b|adults\b|guests\b|residents\b|customers\b|riders\b|communit|people\b|passes\b|memberships?\b|savings\b|fares?\b|pricing\b)[a-z]+s\b|(?:lbs?|miles|minutes|mph|inch|feet|degrees|units|pieces|items)\b)/
};
/** Who gets help with money, before the name of that help: 'Students who receive ', 'Households enrolled in '. They alone are meant, and not all students. */
const HAS_AID = new RegExp(`(?<![a-z])(?<!\\b(?:your|my) )(?:${DEGREE}(?!(?:your|my|if|when|and|or|for|to|a|an) )[a-z-]+ )?(?<!\\b(?:your|my) )(?:households?|famil(?:y|ies)|customers?|riders?|residents?|seniors?|students?|people|persons?|individuals?|anyone|those|members?|parents|adults?|visitors?|guests?|shoppers?|patrons?|passengers?|subscribers?|applicants?|veterans|kids|children) (?:(?:who|that|whose (?:household|family|child|children|home)) )?(?:(?:are|is|currently|already|also) )*(?:receiv(?:e|es|ing)|get(?:s|ting)?|have|has|holds?|holding|uses?|using|enrolled in|on|participat(?:e|es|ing) in|qualif(?:y|ies|ying|ied) for|approved for|with|with (?:a|one|any|at least one) (?:member|person|child|adult|parent) (?:on|who (?:gets|receives|has|uses)|receiving|enrolled in))(?: (?:an?|their|valid|active|current))* $`);

/** Everybody in other words than `EVERYBODY` has: 'for every shopper', 'for all of our guests', 'for one and all'. They count below the heading of a group, where a sentence names nobody else. */
const PERSON = '(?:shopper|customer|guest|visitor|member|rider|user|buyer|patron|client|subscriber|passenger|person)';
const TO_ALL = new RegExp(`\\b(?:for|to) (?:one and )?all(?=[.!,;]| today\\b|$)|\\b(?:every|any|each(?= (?:customer|shopper))) ${PERSON}\\b(?! (?:with|who|in|of|on|showing)\\b)|\\b(?:all|any|every one) of (?:our|the|your) ${PERSON}s\\b(?! (?:with|who|in|on)\\b)`, 'i');
/** True when a sentence below the heading of a group gives something to everybody, so that it is no offer for that group. */
export const isToAll = (said) => shapeOf(said).shape.includes('O') || TO_ALL.test(said);

export const ANY_LETTER = /[GXOPCFWNT]/;
export const count = (text, letter) => text.split(letter).length - 1;

/** True for a price that is none of what the company sells: what to spend first, a fee on the way, money that somebody is given. */
const isOtherMoney = (before, after) => NO_OFFER_BEFORE.test(before) || MILLIONS.test(after) || A_FEE.test(after) || TO_DO.test(after) || (IS_GIVEN.test(before) && IS_ALL.test(after));
/** True when the words for a group mean other people here: 'college seniors', 'former students', 'your students', 'student loans'. */
function areOthers(words, { text, before, after, group, isShort }) {
  const isSenior = group === 'seniors' && /\bseniors?$/.test(words);
  if (isSenior && ((AT_SCHOOL.test(text) && !IS_OLD.test(after.slice(0, 20))) || (words === words.split(' ')[0] && LAST_YEAR.test(before)))) return true;
  if (group === 'students' && (WERE_THEY.test(before) || LEFT_SCHOOL.test(after))) return true;
  return (isShort && !AFTER_SHORT.test(after)) || SO_MANY.test(before) || (SOMEBODYS.test(before) && !THEIR_OWN.test(after) && !IS_A_PAPER.test(words) && !(/\bour $/.test(before) && COME_HERE.test(words))) || NOT_THEM.test(before) || NOT_FOR_THEM.test(after);
}

/** 'Anyone with a military ID' is the one with that ID. */
const HAS_A_PAPER = /^ (?:with|in|showing|presenting|holding|wearing|who (?:shows?|has|have|holds?|carry|carries|presents?|wears?)) (?:[a-z]+ ){0,3}?(?:military|student|teacher|senior|nurse|ebt|snap|wic|medicaid|police|fire|hospital|college|university|school|faculty|veteran|va|dd-?214|\.edu)(?![a-z])/;
/** Members of a club are no group of ours, and not everybody. */
const OF_A_CLUB = /\b(?:aaa|caa|good sam|auto club|union|credit union) $/;
/** True for other people who are none: 'Medicaid members', 'their families', and 'a family pass', which is a thing. */
const isNoOther = (before, after) => HAS_A_PAPER.test(after) || OF_A_CLUB.test(before) || /\b(?:their (?:immediate )?(?:[a-z]+(?:,|,? (?:and|or)) ){0,3}|up to (?:[a-z]+|\d+) |(?:lifeline|medicaid|snap|ebt|wic|liheap|tanf|ssi|calfresh|lunch|meals?|section 8|military|student|senior|veteran) )$/.test(before) || /^ (?:of\b|(?:[a-z]+ )?(?:pass(?:es)?|memberships?|plans?|tickets?|packs?)\b)/.test(after)
  // 'For business or for vacation' is why somebody travels.
  || (/\bfor $/.test(before) && /^ (?:or|and) (?:for )?(?:vacations?|pleasure|leisure|fun|play|pleasure)\b/.test(after));

/** What a place in the sentence really is, once its neighbours are known. */
function letterFor(letter, text, { from, to, group, isShort }) {
  const before = text.slice(0, from);
  const after = text.slice(to);
  if (letter === 'P') return isOtherMoney(before, after) ? 'T' : 'P';
  // 'Members of the military' and 'their families' are a part of the group beside them.
  if (letter === 'O') return isNoOther(before, after) ? '' : 'O';
  // Students who live there pay that anyway, while for a veteran it is a favour.
  if (letter === 'W' && /^(?:in-|resident)/.test(text.slice(from, to)) && !/\b(?:veterans?|military|service ?members?|teachers?|seniors?)\b/.test(text)) return '';
  if (letter === 'F') return IS_TRIAL.before.test(before) || IS_TRIAL.after.test(after) ? 'T' : 'F';
  if (letter !== 'G') return letter;
  if (group === 'seniors' && IS_BARE_AGE.test(text.slice(from, to)) && (IS_COUNTED.before.test(before) || IS_COUNTED.after.test(after))) return '';
  return areOthers(text.slice(from, to), { text, before, after, group, isShort }) ? 'X' : 'G';
}

/** The same places, where people with the name of their help behind them are one: 'Students who receive SNAP' is one group, and not two. */
function withAid(marks, low) {
  const wider = marks.map((mark) => {
    const before = mark.group === 'assistance' && mark.letter === 'G' ? low.slice(Math.max(0, mark.from - 120), mark.from) : '';
    const [who] = HAS_AID.exec(before) ?? [];
    // 'Visitors with an EBT card pay $3': the card is a part of who they are.
    const [card = ''] = who ? /^ (?:cards?|benefits)(?![a-z])/.exec(low.slice(mark.to)) ?? [] : [];
    return who ? { ...mark, from: mark.from - who.length, to: mark.to + card.length } : mark;
  });
  return wider.filter((mark) => !wider.some((other) => other !== mark && other.from <= mark.from && other.to >= mark.to));
}

/** 'Parents of students', 'the families of our veterans': these get it, and not the group behind them. */
const KIN_OF = /\b(?:parents?|grandparents?|famil(?:y|ies)(?: members?)?|spouses?|wives|husbands?|widows?|widowers?|partners?|children|kids|sons|daughters|siblings|relatives|dependents?|guardians?|caregivers?|caretakers?|friends?|moms|dads|mothers|fathers|loved ones|survivors) of (?:(?:all|any|an?|the|our|your|current|active|eligible|verified|local|fallen|deceased|retired|disabled|full-time) )*$/;
/** Nothing but a comma or an 'and' stands between two groups. */
const IS_NEXT = /^ ?(?:[,/+&]|\band\b|\bor\b|as well as| )* ?$/;
/** The same places, where a group is none when only its kin is meant. Who gets help with money gets it for the whole home. */
function withoutKin(places, low) {
  let isKin = false;
  return places.map((mark, at) => {
    if (mark.letter !== 'G') return mark;
    const isBehindKin = isKin && IS_NEXT.test(low.slice(places[at - 1].to, mark.from));
    isKin = mark.group !== 'assistance' && (isBehindKin || KIN_OF.test(low.slice(0, mark.from)))
      // 'Veterans and spouses of veterans': here they get it themselves.
      && !places.slice(0, at).some((one) => one.letter === 'G' && one.group === mark.group && !KIN_OF.test(low.slice(0, one.from)));
    return isKin ? { ...mark, letter: 'X' } : mark;
  });
}

/**
 * The shape of a sentence, which group each of its G stands for, and all places that got a letter.
 * @returns {{ shape: string, groups: string[], marks: import('./compare.mjs').Mark[] }}
 */
export function readShape(sentence) {
  const text = inDigits(sentence).replace(/[’‘]/g, "'").replace(/[\u2010\u2011]/g, '-').replace(/\b(K)[–—](?=12\b)/gi, '$1-').replace(/\bw\/ ?(?=[\p{L}\d])/giu, 'with ').replace(/\s+/g, ' ');
  const low = text.toLowerCase();
  // Letters that change their length when they become small would move everything behind them.
  if (low.length !== text.length) return { shape: '', groups: [], marks: [] };
  const marks = [];
  for (const [letter, find, group, isShort] of MARKS) {
    // To look for all places costs much more than to see that there is none.
    if (low.search(find) < 0) continue;
    for (const { 0: words, index } of low.matchAll(find)) {
      // 'If you receive SNAP, you …': the comma ends the list and is no part of it.
      const to = index + words.replace(/(?:\s*(?:[,/&]|\b(?:and|or)))*\s*$/, '').length;
      if (!words.trim() || marks.some((mark) => index < mark.to && to > mark.from)) continue;
      if (/^(?:\.edu|school)$/.test(words) && (marks.some((mark) => mark.letter === 'G') || AT_A_SCHOOL.test(low))) continue;
      if (group && PLAIN_TWINS.test(words) && !IN_CAPITALS.test(text.slice(index, to))) continue;
      const is = letterFor(letter, low, { from: index, to, group, isShort });
      if (is) marks.push({ from: index, to, letter: is, group, words });
    }
  }
  const places = withoutKin(withAid(marks.sort((one, other) => one.from - other.from), low), low);
  let shape = '';
  let at = 0;
  for (const mark of places) {
    shape += `${low.slice(at, mark.from)}${mark.letter}`;
    at = mark.to;
  }
  shape += low.slice(at);
  return { shape: withoutMixed(shape), groups: places.filter(({ letter }) => letter === 'G').map(({ group }) => group), marks: places };
}

/** The same short text is looked at from many sides, so the last ones are kept: at most 6,000 of 320 letters, which is the most that the pages of one look have. */
const KNOWN = new Map();
const MOST_KNOWN = 6_000;
const LONGEST_KNOWN = 320;

/** The shape of a sentence, and which group each of its G stands for. */
export function shapeOf(sentence) {
  const known = KNOWN.get(sentence);
  if (known) return { shape: known.shape, groups: [...known.groups] };
  const { shape, groups } = readShape(sentence);
  if (KNOWN.size === MOST_KNOWN) KNOWN.clear();
  if (sentence.length <= LONGEST_KNOWN) KNOWN.set(sentence, { shape, groups });
  return { shape, groups: [...groups] };
}

// A word is always in small letters, so no gap ever runs over another group, another price or other people.
export const WORD = "[a-z0-9'.&+*®™%-]+";
export const AND = '(?:, ?(?:and |or |& ?|plus )?| and | or | and\\/or | & ?| ?\\/ ?| ?\\+ ?| as well as )';

/** A chain that has everybody in it as well, like 'individuals, students and families', is not for a group. */
function withoutMixed(shape) {
  return shape.replace(new RegExp(`[GO](?:${AND}(?:${WORD} ){0,3}?[GO])+`, 'g'), (chain) => (chain.includes('O') ? chain.replaceAll('G', 'X') : chain));
}
