/**
 * The words for each group of people, as sites write them. Everything here is a piece of a regular expression in small
 * letters: `words` name people, and `short` also describe things, like 'military time' or 'senior manager'.
 */

export const DEGREE = '(?:k-12 (?:and|&|or) |(?:full|part)[- ]time |college |university |high[- ]school |graduate |grad |undergraduate |medical |nursing |law |k-12 |verified |eligible |qualified |qualifying |current |active |enrolled |registered |international |post-secondary )*';
const STAFF = '(?:professionals?|providers?|workers?|staff|personnel|employees?|heroes)';
const AGE = '(?:5[05]|[678][0-9])';
export const AID = '(?:snap|ebt|medicaid(?! (?:plans?|coverage|insurance|managed|providers?|services))|wic|tanf|ssdi|ssi|liheap|calfresh|medi-cal|section 8|housing vouchers?|food stamps?|government[- ]assistance|public[- ]assistance|lifeline(?= (?:customers?|participants?|recipients?|members?|households?|subscribers?)))';
/** School meals that cost less are for families with little money, and no price of this company. */
export const SCHOOL_MEALS = '(?:free (?:and|or|&|\\/) )?reduced(?:[- ]price)? (?:school )?(?:lunch(?:es)?|meals?)(?: programs?)?|(?:free|subsidi[sz]ed) school (?:lunch(?:es)?|meals?)';

/** 'Active & retired military', 'active and former members of the military'. */
const BOTH = '(?:active(?:[- ]duty)?|retired|former|reserves?|(?:national )?guard)(?:,? (?:and|&|or) |, ?|\\/)(?=(?:and |& |or )?(?:active|retired|former|reserve|veteran|(?:national )?guard)\\b)';
/** Where somebody serves, or did. */
export const SERVES = '(?:active(?:[- ]duty)? |retired |former |reserves? |u\\.?s\\.? |eligible |verified |qualified |current |deployed )';
/** Who can be of an age: 'guests 60 and up'. */
const SOMEBODY = '(?:adults|guests|climbers|campers|hikers|anglers|readers|travelers|cardholders|shareholders|owners|students|walkers|runners|bikers|cyclists|boaters|people|persons|individuals|members|customers|riders|visitors|passengers|residents|patrons|travell?ers|drivers|diners|shoppers|players|golfers|skiers|swimmers|subscribers|clients|patients|renters|homeowners|applicants|(?:driver|passenger|person|guest|rider|visitor|customer|resident|adult)(?= )|(?:account|policy|card|pass) ?holders?|those|anyone)';
const OR_MORE = '(?:\\+|[- ]?plus\\b|(?:years? (?:old |of age )?)?(?:and|or|&) (?:over|older|up|above|better))';

/** 'Anyone who works in a hospital', 'people who have served in the armed forces'. */
const THOSE_WHO = '(?:anyone|anybody|everyone|everybody|people|those|guests|customers|members|residents|patrons|staff|adults) (?:who|that) (?:currently |also )?';
const WHO_WORK = `(?:${THOSE_WHO}|(?<=\\b(?:if|do|when) )you (?:currently )?)(?:works?|is employed|are employed) (?:in|at|for) (?:an? |the |any |our )?(?:local |area |nearby |public |private )?`;
/** What little money can be said of. */
const OF_LITTLE = '(?:(?:account ?|policy ?)?holders|families|households|homes|individuals|customers|people|members|riders|residents|adults|patrons|shoppers|guests|visitors|neighbou?rs|parents|patients|clients|renters|tenants|homeowners|subscribers|passengers|earners)';

/** How little money somebody has, in numbers: 'households with an income below 200% of the federal poverty level'. */
const BELOW = '(?:at or )?(?:below|under|up to|less than|no more than|within)';
const POVERTY = '(?:poverty (?:level|line|limit|guidelines?)|(?:(?:area |state )?median (?:household |family )?income|(?:area|state) median))';
export const SMALL_INCOME = `(?:${OF_LITTLE}|anyone|those|parents) (?:who |that )?(?:earn|earns|earning|make|makes|making) ${BELOW} [$]\\d[\\d,]*(?: (?:a|per) year| annually)?|(?:(?:eligible|uninsured|local) )?${OF_LITTLE} (?:(?:with|whose|who have|that have|having) (?:an? )?(?:(?:total|annual|yearly|gross|combined|household|family) )*incomes? (?:(?:is|are|falls?) )?${BELOW}|(?:(?:who |that )?(?:live|living|earn|earning|make|making) )?${BELOW}) [^,.;:!?]{0,50}?${POVERTY}|(?<=\\b(?:if|when) )your (?:household|family)(?:'s)?(?: income)? (?:made|makes?|earns?|earned|is|was|has) (?:an income of )?(?:${BELOW} [$]\\d[\\d,]*|[$]\\d[\\d,]* or (?:less|below|under))(?: (?:a|per) year| in \\d{4})?`;

/** More names for the same people, as they are called in the street and not on a form. */
const YEARS = '(?:fifty(?:-five)?|sixty(?:-(?:two|five))?|seventy(?:-five)?|eighty)';
/** Who somebody is to a company: 'student riders', 'senior members'. */
const CUSTOMERS = '(?:riders|members|customers|guests|visitors|passengers|drivers|musicians|subscribers|patrons|shoppers|readers|travell?ers|artists|borrowers|renters|clients|patients|households|homeowners|skiers|golfers|swimmers|climbers|diners|players|performers|commuters|fans)';
const MORE_PEOPLE = {
  assistance: [
    `(?<=\\b(?:if|when) )your (?:household |family )?income is (?:low|limited|modest)`,
    `(?:${OF_LITTLE}|anyone|anybody|those) (?:(?:who (?:are )?)?(?:in need(?! of)|facing (?:a |an )?(?:financial )?hardships?|experiencing (?:a |an )?(?:financial )?hardships?)|(?:who|that) (?:can't|cannot|can not) afford (?:the |our )?(?:full |regular )?[a-z]+(?: (?:price|rate|cost|fee|care))?|(?:who|that) (?:meet|qualify under|fall within|fall under) (?:the |our |certain |federal |state |these )*income (?:guidelines|limits|requirements))`,
    `(?:households?|famil(?:y|ies)|individuals|customers|people|residents|patients|parents|anyone|those) (?:who |that )?(?:earn|earns|earning|make|makes|making) ${BELOW} [$]\\d[\\d,]*(?: (?:a|per) year| annually)?`,
    `(?:economically|financially) disadvantaged ${OF_LITTLE}|(?:unemployed|laid-off) (?:${OF_LITTLE}|workers)`,
    `(?:free|reduced)(?:[- ]price)?(?: and reduced(?:[- ]price)?)? (?:school )?(?:lunch|meals?) (?:famil(?:y|ies)|students|households)`,
    `refugees(?: and asylum seekers)?(?= (?:get|pay|save|receive|ride|enter|can|may))`,
    `(?:${OF_LITTLE}|anyone|anybody|those|someone|somebody) (?:who (?:are |is )?)?(?:(?:living |live |lives )?(?:on|with|of) (?:an? )?(?:(?:very )?(?:low|lower|limited|fixed|small|modest|tight)(?: or (?:fixed|low|limited))?(?: household)? (?:incomes?|budgets?)|limited means)|(?:with |facing |in |has |have |having )(?:an? )?financial (?:hardships?|need|difficult(?:y|ies)))`,
    `(?:public|subsidized|affordable) housing (?:residents|tenants)|(?:residents|tenants) of (?:public|subsidized|affordable) housing`,
    `(?:snap|ebt|wic|medicaid) (?:shoppers|famil(?:y|ies)|card)|pell grant (?:recipients|students)`,
    `(?:households?|famil(?:y|ies)|residents|tenants|people|customers|members|riders|participants|those|anyone) (?:who (?:get|receive|rely on|are on) |on |receiving |with |in )(?:any (?:form of )?|the )?(?:public|government|state|food|energy|housing) (?:benefits|assistance|aid|help)`,
    `(?<=\\b(?:with|show|your|an?|present|bring|if you (?:get|receive|have)|any form of) )(?:(?:any|your|an?|valid|active) )*(?:public benefits|public assistance|state benefits?|benefits(?= cards?\\b)|housing choice vouchers?(?: program)?|(?:wic|snap|ebt|quest|lifeline|medicaid|medi-cal|chip)(?= (?:or [a-z]+ )?(?:cards?|benefits?|folder|booklet|(?:award )?letter)\\b))`,
    `(?:food|energy|gas|housing|heating|utility|rental)[- ]assistance (?:recipients|customers|members|participants|households)`,
    `(?:participants|members|households|families|tenants) in (?:the )?(?:housing choice voucher|section 8|snap|wic|lifeline|medicaid|liheap)(?: program)?`,
    `(?:limited|low|fixed) income(?=\\?)|(?:low|lower|limited|fixed)[- ]income (?:neighbou?rs|ratepayers)`
  ].join('|'),
  medical: [
    `(?:(?<=\\b(?:with|show|showing|your|an?|bring|flash|wear|wearing|or) )(?:(?:an?|your|valid|current) )*(?:hospital|nursing|clinic|medical)(?:[- ]issued)?(?: or (?:nursing|clinic|medical))?(?= (?:badges?|ids?|lanyards?)\\b)|^hospital(?= (?:badge|id)\\b))`,
    `(?<=\\b(?:if|when|do) )you work (?:shifts |nights |days )?(?:at|in|for) (?:[a-z'-]+ ){1,5}?(?:hospitals?|clinics?|nursing homes?|doctor's office)`,
    `(?:employees|staff|workers|anyone|anybody|those|people|everyone|folks) (?:who (?:are|is) )?(?:employed |working )?(?:at|of|by|in|from) (?:an? |any |the |our |your )?(?:[a-z]+ ){0,2}?(?:hospitals?|clinics?|nursing homes?|hospices?)`,
    `caregivers (?=(?:employed|working|at|who work)\\b)|(?:health|nursing|hospice|ambulatory) (?:workers?|staff|professionals?|aides?|assistants?)`,
    `(?:home health|nurses?'?) aides?|(?:medical|hospital|dental|surgical) (?:residents|assistants|hygienists|techs|technicians|teams?|crews?|volunteers)`,
    `(?:physician|dental|medical|nursing|certified nursing) assistants|(?:respiratory|physical|occupational|speech|radiation) therapists`,
    `(?:scrub|surgical|x-ray|radiology|pharmacy|lab|laboratory|er) tech(?:nician)?s|clinicians|surgeons|midwives|phlebotomists|dentists|veterinarians(?= and nurses)`,
    `(?:anyone|anybody|those|everyone|everybody|people|all)(?: else)? (?:with|who (?:has|have|wears?|carries|carry|shows?)) an? (?:medical|health ?care|hospital|clinic) (?:id|badge|license)`,
    `(?:medical|health ?care) (?:community|field|heroes|professions?|industry)`
  ].join('|'),
  students: [
    `(?:college |high school |university |graduate )?student (?:${CUSTOMERS})`,
    `(?:kids|teens|teenagers|anyone|anybody|those|people|children) in (?:high school|college|middle school|grad school)`,
    `(?:anyone|anybody|those|people|adults) (?:who (?:are |is )?)?(?:taking|attending) (?:a |any )?(?:[a-z]+ ){0,3}?(?:classes|courses|college|university|school)(?: (?:at|in) (?:an? |any |the )?(?:[a-z]+ ){0,3}?(?:college|university|school))?`,
    `learners (?:enrolled|in)(?: (?:at|in))? (?:an? )?(?:[a-z-]+ ){0,2}?(?:schools?|colleges?|universit(?:y|ies)|programs?)`,
    `(?:(?:anyone|anybody|those|people) )?enrolled in (?:\\d+|six|nine|twelve)(?: or more)? (?:or more )?(?:credits?|credit hours)`,
    `(?:(?:school-age )?(?:kids|children|youth|pupils|learners) in (?:grades? )?k(?:-| to | through )(?:\\d\\d?)|(?:[a-z]+ ){0,1}(?:still|currently) in (?:school|college)(?=[ ,.!?]|$)|apprentice (?:[a-z]+s)\\b|(?<=\\b(?:with|show|your|an?|use|using|valid) )(?:(?:an?|your|valid|current) )*(?:college|university|campus)(?:[- ]issued)?(?= (?:e-?mail(?: address)?|photo id)\\b)|you(?:'re| are) (?:still )?a (?:junior|sophomore|freshman)(?: or senior)?)`,
    `(?:high|middle|trade|grad|law|med|medical|nursing|art)[- ]schoolers`,
    `(?:high school|college|university|trade school)(?: (?:and|or|&) (?:high school|college|university|trade school))? kids|collegians|pupils|apprentices`,
    `(?:phd|doctoral|degree) candidates`,
    `(?:anyone|anybody|those|everyone|people|adults|members|customers|guests) (?:who (?:is|are) )?(?:currently )?(?:enrolled (?:at|in) (?:an? )?(?:[a-z-]+ ){0,3}?(?:schools?|colleges?|universit(?:y|ies)|programs?)|(?:studying|going to (?:school|college)))`,
    `(?<=\\b(?:if|when|while|as long as) )you(?:'re| are) (?:still |currently )?(?:enrolled|studying|in) (?:full[- ]time |part[- ]time )?(?:(?:at|in) )?(?:an? )?(?:[a-z.-]+ ){0,2}?(?:high school|school|college|university)(?: or (?:college|university|trade school))?`
  ].join('|'),
  teachers: [
    `(?:teacher|educator) (?:${CUSTOMERS})|(?:day ?care|child ?care|preschool|pre-k|early childhood) (?:workers|providers|professionals|staff|employees|educators)`,
    `(?:school )?librarians|(?:school )?principals(?= (?:get|save|pay|receive|and|or|ride|enter|enjoy))|(?:education|teaching) professionals|academic staff`,
    `(?:university|college) faculty|(?:nea|aft|teachers'? union) members|teacher's aides|(?<=\\b(?:with|show|showing|your|an?|bring|flash) )(?:an? |your )?school id badge`,
    `(?<=\\b(?:with|show|showing|your|an?|bring|flash|wear|wearing|that) )(?:(?:an?|your|valid|current) )*(?:school|faculty|teacher|district)(?:[- ]issued)?(?= (?:badges?|lanyards?|employee ids?|staff ids?)\\b)`,
    `(?:school )?district (?:employees|staff|workers)|(?:staff|employees) (?:of|at|from) (?:any|an?|all|our|the|local|area) (?:[a-z]+ ){0,2}?schools?`,
    `(?:anyone|anybody|those|everyone|people|folks) (?:(?:who (?:is|are|works?) )?(?:employed|working) )?(?:on|by|at|in|for) an? (?:public |private |local )*school(?: district| payroll)?`,
    `(?<=\\b(?:if|when) )you(?:'re| are) employed (?:full[- ]time |part[- ]time )?(?:by|at|in) an? (?:[a-z]+ ){0,3}?school(?: district)?`,
    `(?<=(?:^|[.!?] ))teach (?:in|at) [a-z ]{3,30}(?=\\?)|(?:pre-?k|k)(?:-| to | through )\\d\\d? (?:teachers|educators|faculty|staff)`,
    `(?<=\\b(?:if|that) )you work (?:in|at|for) (?:an? |any |the )?(?:[a-z]+ ){0,2}?school(?: district)?`,
    `school (?:staff|workers|librarians|counselors|aides|administrators|principals|secretaries|support staff|bus drivers|nurses)`,
    `(?:classroom|teachers?'?|teaching|instructional) (?:aides?|assistants?|staff)|paraprofessionals|paraeducators|lecturers|adjuncts`,
    `home-?school(?:ing)? (?:parents|famil(?:y|ies)|educators|moms|dads)|preschool staff`,
    `(?<!\\bif )(?:anyone|anybody|those|everyone|people|folks) who teach(?:es)?(?: (?:at|in) (?:an? |any )?(?:[a-z-]+ ){0,2}schools?)?`,
    `(?<=\\b(?:if|do|when) )you teach(?! (?:for us|with us|here))(?: [a-z0-9-]+){0,4}? (?:at|in) (?:an? |any |the )?(?:[a-z0-9-]+ ){0,3}?(?:schools?|classrooms?|grades?)`,
    `(?<=\\b(?:if|do|when) )you teach(?! (?:for us|with us|here))(?: (?:school|preschool|kindergarten|k-12))?`
  ].join('|'),
  military: [
    `(?:military|veteran) (?:${CUSTOMERS})|our troops|va (?:id )?card ?holders|(?:va|veterans?)(?= (?:id )?cards?\\b)|uniformed (?:service )?(?:members|personnel)`,
    `(?:anyone|anybody|those|people|families) (?:who (?:are |is )?)?stationed (?:at|on|in) [a-z]+(?: [a-z]+)?|(?:rotc )?(?:cadets|midshipmen)|rotc (?:members|students)`,
    `(?:vfw|american legion|amvets|dav) members|(?<=\\byou(?:'re| are) an? )vet(?![a-z])`,
    `(?<=\\b(?:if|when) )you (?:serve(?:d)?|are serving) or (?:have )?(?:serve|served)(?! (?:food|meals|drinks|alcohol|on|as))`,
    `(?<=\\b(?:if|when) )you(?:'ve| have)? served(?=,|[.?!]| (?:our|this|your|the) (?:country|nation))|uniformed services (?:members|personnel)`,
    `purple heart (?:recipients|plates|holders)|dd-?214s?|va-eligible [a-z]+|(?:military|deployment|pcs) orders(?! of)`,
    `(?:men and women|those|anyone|people) in (?:military )?uniform`,
    `(?:anyone|anybody|those|everyone|people|members|folks)(?: who (?:is|are))?(?: currently| still)? on active duty`,
    `(?<=\\b(?:verify|confirm|show proof of|for) )(?:your|their) (?:military )?service(?= (?:through|with|by|online|to|at))`,
    `(?:members of the )?(?:national )?guard (?:and|or|&) reserves?(?: (?:members|personnel|component|famil(?:y|ies)))?(?= (?:get|save|receive|enjoy|pay|can|may|are|ride|take|members?)\\b|[,.:;)]|$)`,
    `(?:${BOTH}|${SERVES}|deployed |enlisted |disabled |combat |wounded )*(?:soldiers|sailors|airmen|marines|guardsmen|coasties|wounded warriors|vets|servicepeople|(?:army|navy|air force|marine corps|coast guard|space force|national guard)(?:(?:(?:, (?:and |or )?| and | or |, & | & )(?:army|navy|air force|marine corps|coast guard|space force|national guard))+(?: (?:members|personnel|veterans|famil(?:y|ies)))?| (?:members|personnel|veterans|famil(?:y|ies))))`,
    `(?:anyone|anybody|those|everyone|people|folks|all|men and women) (?:who|that) (?:currently |once |ever |proudly )*(?:serve|serves|served|have served|has served|are serving|is serving|(?:has |have )?(?:worn|wore|wears?) (?:the|a|our) (?:nation's |country's )?uniform)(?! (?:on|as|at|with|food|meals|drinks|lunch|dinner|your|this|these|their|more|customers|others|alcohol|[a-z]+ (?:food|meals)))(?: (?:our|this|their|the) (?:country|nation|community|flag))?`,
    `(?:those|anyone|everyone) (?:now |currently |actively )?serving(?! (?:on|as|at|food|meals|alcohol|drinks))|(?:ex|former)[- ]military`,
    `dod (?:civilians|employees|personnel|cardholders)|gold star (?:parents|spouses|members)`
  ].join('|'),
  seniors: [
    `senior (?:${CUSTOMERS})`,
    `(?<!\\b(?:military|reserves?|guard|duty|veterans|active),? (?:and |or |& )?)retirees(?!,? (?:and |or )?(?:veterans|reserv|active|military|gold star))`,
    `(?<=\\b(?:if|when|once|because) )you(?:'re| are) (?:at least |over |past |above )(?:the age of |age )?${AGE}(?! ?%)`,
    `(?:anyone|those|people|guests|customers|members|visitors|riders|residents)? ?born (?:in |on |before |in or before |on or before )+(?:[a-z]+ \\d+, )?19[3-6]\\d(?: or (?:earlier|before))?`,
    `(?:older|mature|elderly) (?:americans|riders|guests|visitors|customers|members|drivers|patrons|shoppers|persons|people|residents|passengers|travell?ers|neighbou?rs)`,
    `(?:turn(?:ed|ing)?|reach(?:ed)?|celebrat(?:ed|ing) your) (?:5[05]|6\\d)(?:th birthday)?(?= |\\?|,)|elders|pensioners`,
    `(?:women|men|ladies|gentlemen|couples|grandparents|snowbirds|tenants|moviegoers|fans|clients|pet owners) (?:who are )?(?:over|past|above|aged?|age) (?:the age of )?(?:${AGE}|${YEARS})(?: ?${OR_MORE})?`,
    `(?<=(?:^|[.!?] ))(?:older than|over) ${AGE}(?=\\?)|${SOMEBODY} (?:who are )?(?:over|above|past) (?:the age of |age )?${YEARS}`,
    `${SOMEBODY} who(?:'ve| have) (?:turned|reached|passed|celebrated) (?:the age of |their )?${AGE}(?:th birthday)?`,
    `${AGE} ?\\+ (?:tenants|drivers|players|shoppers|diners|readers|skiers|golfers|swimmers|renters|owners|couples|households)`,
    `(?:${SOMEBODY}|folks|locals|neighbou?rs|anybody|everyone|grown-ups) ${AGE}(?: ?${OR_MORE}| (?:years )?(?:or|and) (?:older|over|up|better|beyond))`,
    `(?:${SOMEBODY}|folks|anybody|everyone|you) (?:(?:who )?(?:is|are|'re) )?(?:at least|over|past) (?:the age of |age )?${AGE}(?! ?%)(?: years (?:old|of age|young))?`,
    `(?:${SOMEBODY}|folks|anybody|everyone|you) who (?:have |has |had )?(?:turned|reached|passed|hit) (?:the age of |age )?${AGE}`,
    `(?<=\\b(?:if|when|once|after) )you(?:'ve| have)? (?:already )?(?:turned|reached|passed|hit|turn|reach) (?:the age of |age |the big )?${AGE}`,
    `${AGE} (?:years )?(?:or|and) (?:beyond|wiser|upwards?)|${AGE} years (?:young|old|of age) (?:or|and) (?:older|over|up|better|above)`,
    `${AGE}-(?:and-(?:over|up|older)|or-(?:over|older|better))|(?:${SOMEBODY} |folks |age[sd]? )?${YEARS}(?: ?-?plus| (?:or|and) (?:older|over|up|above|better|beyond))`
  ].join('|'),
  responders: [
    `emergency responders|(?:federal|police|fbi|atf|dea|ice|cbp) agents|(?:park|forest) rangers|(?<=\\b(?:if|when) )you (?:wear|carry) (?:a|the) badge`,
    `(?:police|fire|ems|law enforcement|sheriff|dispatch|rescue)(?:(?: ?[-–,/&|•·+] ?(?:and |& )?| and )(?:police|fire|ems|emt|law enforcement|sheriff|dispatch|rescue)){1,4}(?! (?:station|departments?|dept|academy|officers?|fighters?|personnel|crews?|staff|members?|workers?|sale|pit|damage|alarms?|extinguishers?))`,
    `(?:retired|active|off-duty)(?: (?:and|or|&) (?:retired|active|off-duty))? officers`,
    `(?<=\\b(?:with|show|showing|your|an?|bring|flash) )(?:(?:an?|your|valid|current) )*(?:(?:police|fire|ems|sheriff's|department)(?: or (?:police|fire|ems))?(?: department)?)(?:[- ]issued)?(?= (?:badges?|ids?|shirts?)\\b)`,
    `(?:volunteer )?(?:fire|police) (?:company|department|force|academy) (?:members?|recruits|volunteers)|(?:sworn|patrol|police and fire|fire and police) officers`,
    `(?:men and women|those|anyone) in (?:police|fire) uniform|(?:smokejumpers|hotshots|leos)|(?:ladder|engine|truck) (?:crews|companies)|badge holders|highway patrol`,
    `(?:${BOTH}|active |retired |volunteer |local )*(?:cops|medics|policemen|policewomen|firemen|peace officers|(?:state |highway )?troopers|sheriffs|deputies|detectives|(?:public safety|rescue|emergency) (?:officers?|workers?|personnel|employees|staff|crews?|teams?|volunteers|professionals?)|(?:emergency medical|ambulance) (?:crews?|staff|workers?|personnel|technicians?|drivers?|services)|ambulance and (?:fire|rescue) crews|(?:911|emergency) (?:operators?|telecommunicators?|call[- ]takers?)|search[- ]and[- ]rescue(?: (?:volunteers|teams?|members|crews?|workers))?|correction(?:s|al) (?:officers?|staff|workers?|employees)|(?:fire|police|ems|sheriff's)(?: (?:department|service|force|rescue))? (?:crews?|members?|personnel|staff|workers?|volunteers|squads?)|border patrol agents|(?:parole|probation) officers)`,
    `(?:anyone|anybody|those|everyone|people|folks|all) who (?:wears?|carry|carries) a badge`
  ].join('|')
};

/** The words for each group. Those in `short` are also used to describe things, like 'military time' or 'senior manager'. */
const USUAL = [
  { group: 'assistance', words: `(?:${AID}(?: ?(?:,|or|and|\\/|&) ?)?)+(?: (?:ebt|(?:[a-z]+ )?card ?holders?|recipients?|participants?|beneficiaries|members|households|benefits|programs?))*|(?:low|lower|limited|fixed)[- ]income ${OF_LITTLE}|income[- ](?:qualified|qualifying|eligible) ${OF_LITTLE}` },
  { group: 'medical', words: `(?:${DEGREE}|registered )nurses|(?:(?:medical|health ?care|hospital|clinic(?:al)?|front-?line|nursing home|dental|pharmacy)(?:, (?:and |or )?| (?:and|&|or) |\\/))*(?:medical|health ?care|hospital|clinic(?:al)?|front-?line|nursing home) ${STAFF}|${WHO_WORK}(?:hospitals?|clinics?|nursing homes?|health ?care|medical [a-z]+)(?: or (?:[a-z]+ )?[a-z]+)?|nurse practitioners|doctors|physicians|pharmacists|rns|lpns|lvns|cnas`, short: 'nurse' },
  { group: 'students', words: `${DEGREE}(?:students|undergraduates|undergrads)`, short: `${DEGREE}student` },
  { group: 'teachers', words: `(?:k-12 |certified |school |eligible |verified |qualified |full-time )*(?:teachers|schoolteachers|educators|(?:school|college|university|classroom) instructors|school (?:employees|personnel)|instructors(?= (?:at|from|in) (?:an? |any |every |all )?(?:accredited |public |private |local |community |four-year |two-year |area )*(?:schools?|colleges?|universit))|faculty(?: members?)?(?: (?:and|&) staff)?|professors|homeschoolers|${WHO_WORK}(?:schools?|school districts?))(?:,? (?:and|&|or) (?:school|district|support|administrative) (?:staff|employees|personnel|administrators))?`, short: '(?:k-12 |certified |school |verified )*(?:teacher|educator|professor)' },
  { group: 'military', words: `(?:${BOTH}|${SERVES})*(?:members of the (?:u\\.?s\\.? )?(?:military|armed forces)|veterans|service ?members|servicemen|servicewomen|gold star famil(?:y|ies)|(?:army|navy|marine|air force|coast guard) (?:members|personnel)|enlisted (?:members|personnel)|${THOSE_WHO}(?:serve|serves|(?:is |are )serving|(?:has |have )?served)(?: in uniform)? in (?:the |our )?(?:u\\.?s\\.? )?(?:military|armed forces|army|navy|guard)|reservists|reserve (?:members?|personnel)|national guard(?: members?)?|armed forces(?: members?)?|military (?:members?|personnel|heroes|families|spouses|dependents|retirees|veterans|service ?members?|community|staff|customers|households)|(?:active[- ]duty )?troops|active[- ]duty(?: (?:members|personnel|households?|famil(?:y|ies)|parents|spouses|soldiers|sailors))?(?!(?:,? (?:and|or|&|reserves?|guard|national|retired|former|veterans?|u\\.?s\\.?))*,? (?:military|service)))`, short: `(?:${BOTH}|${SERVES})*(?:military|veteran|service ?member)` },
  { group: 'seniors', words: `(?:aarp members|seniors|senior citizens?|older adults|golden agers?)(?:,? (?:age[sd]? )?${AGE} ?${OR_MORE})?|(?:${SOMEBODY}|age[sd]?)(?: (?:who|that) are)?(?: age[sd]?)? ${AGE} ?${OR_MORE}|(?<=\\bmust be )(?:at least|over) ${AGE}(?! ?%)(?: years (?:old|of age))?|${SOMEBODY} (?:who are )?(?:over|above) (?:the age of |age )?${AGE}(?! ?%)|(?:${SOMEBODY} )?(?:past|after) (?:their|your) ${AGE}th birthday|(?:age[sd]? )?${AGE} ?${OR_MORE}`, short: 'senior' },
  { group: 'responders', words: `(?:${BOTH}|active |retired )*(?:first[- ]responders?|fire ?fighters?|police officers?|(?:sheriff(?:'?s)? )?deputies|(?:911 |emergency )?dispatchers|(?:fire|police) (?:stations|departments|precincts)|firehouses|(?:police|fire|ems)(?:(?:, | and |, and | & )(?:police|fire|ems|medical|rescue))+(?: (?:crews?|personnel|workers|departments?(?: (?:members|personnel|employees|staff))?))?|law enforcement(?: officers?| personnel)?|emts?|ems(?: (?:workers|personnel|professionals|crews?|providers?))?|paramedics?|corrections? officers?)`, short: 'police' }
];
export const PEOPLE = USUAL.map((one) => ({ ...one, words: `${one.words}|${MORE_PEOPLE[one.group]}` }));
