/**
 * The words that shops use around an offer, without names and without the groups themselves. They tell two things:
 * - what stands before an offer must be made of them, or the sentence says something nobody has thought of here;
 * - in a heading, where every word has a capital letter, a word that is none of them is a name.
 */
export const COMMON = new Set(`
  a ability able aboard about above absolutely academic access accessibility accessible accessories account accounts accurate across act action activate active active-duty actively
  activewear activities activity actual actually ad-free ad-supported add added adding addition additional address administrators admission admissions ads adult adults advance advanced
  advantage adventure adventures affect affordable after afternoon afternoons again against age agent ages agree agreement ahead aides airport alerts all allow
  allows along already also alumni always am amazing amount amusement an analysis and animal animals anniversary annual annually answer answers any anyone
  anything anytime anywhere app apparel appetizer appliances applicable application applications applied applies apply appreciate appreciation approach approved
  apps april aquarium aquariums archive are area areas around arrive art articles artist artists arts as aside ask asked assets assistance assistants associated
  at attend attending attention attraction attractions audio audiobook audiobooks august author auto automatically availability available average award-winning
  away back backed backpack baggage bakery balance balcony ballet banking bargain bargains base based bases basics be beautiful because become bedding been before
  begin beginning behind being believe below benefit benefits best better between beyond big biggest bike bikes bill billed billing bills birthday boarding body
  book books boots botanical both bouldering bouquets bowling box boxes boxing brand brave bravery break breakfast bright bring brings broadband browser brunch
  buck bucks budget budgets buffet build building built built-in burger burgers bus buses business businesses but button buy buying by cable call called calling
  calls camp camps campus campuses can cancel capabilities car card cards care career-long caregiver caregivers cars case cases cash cashier's cat cats celebrate
  center cents certain certified challenges challenging change changed changes charge charged charges chat cheap cheaper cheapest check checked checking checkout
  checks child childcare children choose choosing cinema cinemas citizen citizens civilian clarity class classes classic classroom cleaning click clicking
  climbing close clothing cloud coach coached coaching code coffee collaborate collection college college-bound combine combined come comedy comes comfortable
  coming commercial commissioned commitment committed common communication communications communities community commuter commuters companies company compared
  complete complex compliance comprehensive concert concerts conditions confidence confident confirm connect connected connection connections consistent contact
  contacts content continue continues contracts control controls convenient cook cooking cooling core corporate cost costs countries country course courses cover
  coverage covered cozy create created creating creative credentials credit credits crew crossfit crossword cruise cruises culture curbside curious current
  currently custom customer customers cycle cycling daily dance data date day daycare days deal deals dear debit decade december decide decisions dedicated
  dedication deep deeper delicious deliver delivered delivers delivery demand dental dentists dependent dependents depends deployed deployment deserve deserved
  design designed desktop dessert detailed details determine development device devices devoted did difference different digital dine dinner dinners direct
  directly disabled discharged discount discounted discounts discover discovering dispatchers display distinct distribution do document documentation documents
  does dog dogs doing dollar dollars done donut donuts dorm double down download downloads dozen drink drive driving due during duty dynamic e-books each early
  ease easier easily easy eat ebooks edit editing edition education educational educators effect effective efficiency effort electric electricity eligibility
  eligible email emails employed employee employees ems enable end ends energy engage engaging enhance enjoy enlisted enough enroll enrolled enrolling enrollment
  ensure ensures enter enterprise entertainment entire entree entrees entry environment equipment especially espresso essential essentials even evening evenings
  event events ever every everyday everyone everything exam example exams excited exclusive exercise exhibit exhibition exhibitions exhibits existing expect
  experience experiences expert experts explore explorers exploring extend extended external extra extras eye eyewear facility factors faculty families family
  fans far fare fare-free fares farm farms fast faster favorite favorites feature featured features featuring february federal fee feedback feel feeling fees
  fellow ferry few fiber field file film films final financial find finish firefighting first first-time fit fitness fits five flashcards flat flexibility
  flexible flight flights flooring flowers focus focused follow following food for forget form former forms forward found foundation founding four frames free
  freedom fresh freshman freshmen friday fridays friends from frontline fuel full fully fun furniture further future gain galleries gallery game games garage
  garden gardens gas gb generation get gets getting gift give given gives giving glad glasses global go goal goals goes going gold golf good goods got government
  grab grade graduate graduates grateful gratitude great groceries grocery grooming group groups grow growing growth guarantee guard guests guidance guide guided
  guides gym gyms had haircut haircuts half handle happens happy hardware has hats have having health healthy heart heating hello help helped helpful helping
  helps here hero heroes heroic hey hi high higher highest highlight highly historic history hit hold holiday home homework honor honored honoring honors hotel
  hotels hotspot hours household households how huge humans hundred hundreds hungry ice id idea ideas identity if image immediate immediately impact important
  improve improved in include included includes including income income-qualified increase increases incredible individual individuals industry infants info
  information innovative inside insights inspire inspired install instantly institution institutions instructions insurance integrated interactive interested
  internet into introducing investment is issued issues it it's item items its jackets january jeans jewelry join joining journalism journalists journey july june
  juniors just keep keeping keeps key kids kind kitchen kitchens know knowing lab language languages laptop laptops large larger largest last later latest laugh
  law laws lead leader leaders leading learn learners learning least leave left legal leisure length lenses less lesson lessons let let's lets level levels
  librarians library license licensed licenses life lift lift-ticket light light-rail like limit limitations limited limits line lines link list listed listen
  listener listeners listening little live local locals location locations locker lockers log login long long-term longer look looking looks lot lots love loved
  low low-income lower lowest loyal luggage lumber lunch lunches machine made magazine magazines magic mail main maintain maintenance major make makers makes
  making manage management manager many map maps march market martial massage match materials matinee matinees matter matters mattress mattresses maximum may meal
  meals meaningful means media medical medicare meditate meditation meet meeting member members membership memberships menu message method metro military million
  millions mind mindful mindfulness minimum minors minutes mission mobile mobility mode model models modern modify moment moments monday mondays money monitoring
  month monthly months more morning mornings most mountain mountains move movement movie movies moving much mulch multiple museum museums music musical musicals
  must my name nation natural nature navigate navigation near need needed needs neighbors network new news newsletter newsletters newspaper next night nights no
  nonprofit note notebooks notes notice notify november now number numbers october of off off-duty offer offered offering offers office officers official offline
  often oil on on-duty once one ones ongoing online only open opera operate operating operations opportunities opportunity option optional options or orchestra
  order orders organization organizations organized orientation original other otherwise our ours out outdoor outdoors outerwear outlet outside over overdraft
  overseas own owner pace package page paid paint pair pairs papers paratransit parent parents park parkgoers parking parks part participants participate partner
  partners party pass passenger passengers passes password patrons pay paying payment peace people per percent percentage perfect perform performance performances
  performing period person personal personalized pet pets pharmacists pharmacy phone phones photo photography photos physical physicians pick pickup pilates
  pillows pizza place places plan planetarium planner planners planning plans plants platform platforms play players playing please pleased plus podcast podcasts
  point points police policies policy pool pools popular possible post potential power powered powerful practice practices premium premiums prep prescription
  prescriptions present pressure price priced prices pricing principals prior privacy private pro process produce product products professional professionals
  profile program programs progress project projects promotion promotional promotions prompts proof protect protection proud proudest proudly prove provide
  provided provides providing public publisher puppy purchase purchased purchases purpose purposes put puzzle puzzles qualified qualified-income qualify
  qualifying quality quarter questions quick quickly racing rail range rate rates reach read reader readers reading ready real real-time really reason receipt
  receive received recipe recipes recipient recognize recognized recommendations records redeem reduce reduced reduces reducing reflect region register registered
  registering registration regular regularly relax release reliable remain remains remember remote renew rental rentals renters report reporting request require
  required requirements requires research reserve reserved reserves resident residents resources rest restaurant restaurants restrictions results retail retired
  return review reviews rich ride rider riders rides riding right rights rings roadside room rooms route routes routine run running runs sacrifice sacrifices safe
  safety sail sales salon salute saluting same sandwich sandwiches sat saturday saturdays sauna save saved saving savings say scale schedule scheduled scholars
  school school-age schools science scientists screen screening screenings scrubs seamless search season season-pass seat seats second section secure security see
  select selected selection self-guided selfless sell semester semesters send seniors sense sent separate separately september series serve served service
  service-related services serving session sessions set settings setup several share shared sharing sheets shift shoes shop shopping short show shows showtime
  showtimes shuttle side sign signed significant signing simple simply since single site six size skating ski skiing skills sleep sleeping sliding small smart
  smarter smartphone smartphones smoothie smoothies sneakers snow snowboard so social software solar solution solutions solve some someone something song songs
  soon sophomores sound source spa space spaces special specific specifically speed speeds spend spent spin sport sports spouse spouses staff standard standards
  star start started starting starts state stateside station stations status stay stays steal steals step steps still storage store stores straight stream
  streaming strength stress strong student students studies studio studios study style subject submit submitting subscribe subscription subscriptions substitute
  subway success such suite sunday sundays supplements supplies support supported supporting supports sure surviving sustainable swim swimming switch symphony
  system systems tablet taco tacos tailored take takes taking talk tap targeted taste tax tb tea teach teacher teachers teaching team teams tech technicians
  technology teens tennis term terms text textbook textbooks than thank thank-you thanks that that's the theater theaters theatre theatres their them theme
  themselves then therapists therapy there there's these they they'll they're thing things this those thousands three thrifty thrive through throughout thursday
  thursdays ticket tickets tiered time timed-entry times tips tire tires to today today's toddlers together tonight too tool tools top total touch tour touring
  tours toward towels track tracking trade traffic trail trails train trainer trainers training trains transfer transfers transform transit transition travel
  traveler travelers traveling treat treats trial tribute trip triple truck truly trust trusted try tuesday tuesdays turn tutoring tutors two type types typically
  ultimate unbeatable under understand uniformed uniforms unique unit units universe universities university unlimited unlock up update updated updates upgrade
  upload upon us usage use used user users uses using usually utilities utility vacation vacations valid value varies variety various vary verification verified
  verify verifying version very vet veteran via video videos view viewers virtual vision visit visiting visitor visitors vitamins voice volunteer wait walk
  walk-up walking wallet want warranty watch watches water waterpark waterslides way ways we we'd we'll we're we've web website wednesday wednesdays week weekday
  weekdays weekend weekends weekly weeknight weeks welcome well wellness were what what's when where wherever which while who whole why wide widows wifi wildlife
  will wind window wine winter wire wireless wish with within wonderful work workers working workout workouts works world world's worldwide worth wounded write
  writers writing www y'all year yearlong yearly years yes yoga you you'd you'll you're you've young your yours yourself youth youths zoo zoos
  tuition dues directions faq faqs overview concessions concession specials packages veterans healthcare nurses responders calendar dining drinks desserts catering bundles perks rewards scholarships aid housing channels stage upgrades vaccines trucks gear footwear seasonal summer spring autumn fall holidays general
  aids aisle album arena bag bags bath bathroom battery beard bed beds beer blanket board boards boat boats boot bowl brake brakes bread brush cabin
  cabins cake camera cameras camping cashier chair channel checkup clay clinic closing coat coats color computer computers cookie counter court courts craft
  crafts cream curtain curtains cut desk doctor door doors drain dress dresses egg eggs empty engine entrance eyes fabric facial feet filing filling fish
  floor floors flower foot fruit furnace gallon gate gates gifts glove gloves guest hair hat hearing heat homes hour house inspection jacket kiln kit kits
  knee lamp lamps lanes lifts lights loan loans meat medicine medicines mile miles milk minute modem mover movers moves nail nails nightly opening ounce
  pages pants paper pen pencils pie piece pieces pillow pipe plant plate player plumbing portrait pottery pound pounds refill rent repair repairs returns ring
  roof router row rows rug salad scooter seasons seed seeds sets sewing shave sheet shelf shelves shipping shirt shirts shoe shops shot shots sizes skin skis
  slope slopes socks sofa soil soup stadium suites table teeth tent tooth tow toy toys tree trees trips tv uniform vaccine van vans vegetables visits wash
  washes wedding weight windows workshop yarn
`.split(/\s+/).filter(Boolean));
