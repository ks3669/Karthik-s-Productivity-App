/**
 * The words that banks, card readers and companies put around a name. Only lists: what is done with them is in
 * `lineName.ts`. A word that is missing here never breaks anything, the name then only stays a little longer.
 */

const list = (text: string): string[] => text.trim().split(/\s*\|\s*/);

export const STATES = new Set(list(
  'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|' +
  'OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR'
));

/** Bigger cities of the United States. Card networks print at most 13 letters of one, so more than that is not compared. */
const CITY_NAMES = list(
  'New York|Los Angeles|Chicago|Houston|Phoenix|Philadelphia|San Antonio|San Diego|Dallas|San Jose|Austin|Jacksonville|' +
  'Fort Worth|Ft Worth|Columbus|Charlotte|Indianapolis|San Francisco|Seattle|Denver|Washington|Nashville|Oklahoma City|' +
  'El Paso|Boston|Portland|Las Vegas|Detroit|Memphis|Louisville|Baltimore|Milwaukee|Albuquerque|Tucson|Fresno|' +
  'Sacramento|Kansas City|Mesa|Atlanta|Omaha|Colorado Springs|Colorado Spgs|Colorado Spg|Raleigh|Long Beach|' +
  'Virginia Beach|Virginia Bch|Miami|Miami Beach|Oakland|Minneapolis|Tulsa|Bakersfield|Wichita|Arlington|Aurora|Tampa|' +
  'New Orleans|Cleveland|Honolulu|Anaheim|Lexington|Stockton|Corpus Christi|Henderson|Riverside|Newark|Saint Paul|' +
  'St Paul|Santa Ana|Cincinnati|Irvine|Orlando|Pittsburgh|Saint Louis|St Louis|Greensboro|Jersey City|Anchorage|Lincoln|' +
  'Plano|Durham|Buffalo|Chandler|Chula Vista|Toledo|Madison|Gilbert|Reno|North Las Vegas|N Las Vegas|Fort Wayne|Ft Wayne|' +
  'Lubbock|Saint Petersburg|St Petersburg|Laredo|Irving|Chesapeake|Winston Salem|Glendale|Scottsdale|Garland|Boise|' +
  'Norfolk|Port St Lucie|Spokane|Richmond|Fremont|Huntsville|Frisco|Cape Coral|Santa Clarita|San Bernardino|Tacoma|' +
  'Hialeah|Baton Rouge|Modesto|Fontana|McKinney|Moreno Valley|Des Moines|W Des Moines|West Des Moines|Fayetteville|' +
  'Salt Lake City|Salt Lake Cty|Salt Lake Cit|Yonkers|Worcester|Rochester|Sioux Falls|Little Rock|Amarillo|Tallahassee|' +
  'Grand Prairie|Columbus|Augusta|Peoria|Oxnard|Knoxville|Overland Park|Birmingham|Grand Rapids|Vancouver|Montgomery|' +
  'Huntington Beach|Providence|Brownsville|Tempe|Akron|Glendale|Chattanooga|Fort Lauderdale|Ft Lauderdale|Newport News|' +
  'Ontario|Clarksville|Cary|Elk Grove|Shreveport|Eugene|Aurora|Salem|Santa Rosa|Rancho Cucamonga|Pembroke Pines|' +
  'Fort Collins|Ft Collins|Springfield|Oceanside|Garden Grove|Lancaster|Murfreesboro|Palmdale|Corona|Killeen|Salinas|' +
  'Roseville|Denton|Macon|Paterson|Lakewood|Hayward|Charleston|Alexandria|Hollywood|Bellevue|Joliet|Naperville|' +
  'Escondido|Bridgeport|Savannah|Olathe|Mesquite|Pasadena|McAllen|Rockford|Gainesville|Syracuse|Pomona|Visalia|Thornton|' +
  'Waco|Jackson|Columbia|Fullerton|Torrance|Victorville|Midland|Orange|Miramar|Hampton|Warren|Stamford|Cedar Rapids|' +
  'Elizabeth|Palm Bay|Dayton|New Haven|Coral Springs|Meridian|West Valley City|Pasadena|Lewisville|Kent|Sterling Heights|' +
  'Fargo|Carrollton|Santa Clara|Round Rock|Norman|Columbia|Abilene|Athens|Pearland|Clovis|Topeka|College Station|' +
  'Simi Valley|Allentown|West Palm Beach|Thousand Oaks|Vallejo|Wilmington|Rochester|Concord|Lakeland|North Charleston|' +
  'Lafayette|Arvada|Billings|Fairfield|Hartford|Ann Arbor|Broken Arrow|Berkeley|Cambridge|Richardson|' +
  'Antioch|High Point|Clearwater|League City|Odessa|Manchester|Evansville|Waterbury|West Jordan|Las Cruces|Westminster|' +
  'Lowell|Nampa|Richmond|Pueblo|Carlsbad|Fall River|Provo|Lansing|Elgin|Beaumont|Springdale|Murrieta|Temecula|' +
  'Allen|Tyler|Sugar Land|Costa Mesa|Boulder|Green Bay|Everett|Hillsboro|Greeley|Santa Fe|Duluth|Asheville|Bend|Flagstaff|' +
  'Bozeman|Cheyenne|Burlington|Rapid City|Morgantown|Brooklyn|Bronx|Queens|Astoria|Flushing|Staten Island|Long Island Ci|' +
  'Hoboken|Santa Monica|Santa Barbara|Santa Cruz|Evanston|Bethesda|Silver Spring|Katy|Cupertino|Mountain View|Palo Alto|' +
  'Menlo Park|Redwood City|San Mateo|Sunnyvale|Daly City|Walnut Creek|Pleasanton|Burbank|Culver City|Beverly Hills|' +
  'Newport Beach|Laguna Beach|Redmond|Kirkland|Renton|Bellingham|Olympia|Schaumburg|Skokie|Oak Park|Oak Lawn|Des Plaines|' +
  'Fairfax|Reston|Herndon|McLean|Rockville|Gaithersburg|Annapolis|Boca Raton|Delray Beach|Naples|Sarasota|Fort Myers|' +
  'Ft Myers|Pensacola|Daytona Beach|Kissimmee|Key West|Marietta|Alpharetta|Decatur|Roswell|Sandy Springs|Franklin|' +
  'Brentwood|Myrtle Beach|Hilton Head|Greenville|Chapel Hill|White Plains|New Rochelle|Albany|Ithaca|Princeton|Trenton|' +
  'Atlantic City|Cherry Hill|Bloomington|Champaign|Iowa City|Davenport|Dubuque|Saint Cloud|St Cloud|Bismarck|Missoula|' +
  'Helena|Idaho Falls|Coeur D Alene|Ogden|Park City|Sandy|Orem|Lehi|Pflugerville|Cedar Park|San Marcos|Georgetown|' +
  'New Braunfels|The Woodlands|Conroe|Galveston|Flower Mound|Wichita Falls|Kalamazoo|Dearborn|Troy|Royal Oak|Canton|' +
  'Youngstown|Quincy|Somerville|Brookline|Newton|Framingham|Nashua|Portsmouth|Bangor|Fayettevle|Los Gatos|San Bruno|Foster City|Emeryville|South San Fran|Bentonville|Bothell|Issaquah'
);
const lettersOf = (text: string): string => text.toUpperCase().replace(/[^A-Z]/g, '');
export const CITY_LETTERS = 13;
/** Without spaces, because a bank may leave them out. */
export const CITIES = new Set(CITY_NAMES.flatMap(name => [lettersOf(name), lettersOf(name.slice(0, CITY_LETTERS))]));
/** With spaces, longest first, for the lines that glue a city to the name before it. */
export const CITY_ENDS = [...new Set(CITY_NAMES.map(name => name.toUpperCase().slice(0, CITY_LETTERS)))]
  .filter(name => name.length >= 4)
  .sort((a, b) => b.length - a.length);

/** Marks that card readers and payment services put in front of the name of a shop: 'SQ *STARLITE LANES'. */
export const READERS =
  'SQ|SQU|GOSQ|TST|TOAST|PAYPAL|PP|SP|IN|VAGARO|MINDBODY|DD|DOORDASH|GRUBHUB|CKE|CKO|FSP|BT|WL|EB|PY|SPO|CLV|UEP|ACI|' +
  'SQSP|ABC|LS|BB|WPY|CCI|NOR|ZSK|EZI|TM|PAR|SMK|FS|GLF|PAYRANGE';

/** Companies that sell very different things under one name. There, the word behind the name counts: UBER EATS. */
export const UMBRELLAS = new Set(['UBER', 'GOOGLE', 'AMAZON', 'AMZN', 'APPLE', 'MICROSOFT', 'MSFT', 'PRIME', 'COSTCO', 'WALMART']);

/** Words of a purpose that say nothing about who was paid. They go from the end of every line. */
export const PAY_WORDS = new Set(list(
  'PAYMENT|PAYMENTS|PAYMNT|PAYMT|PYMNT|PMT|PMTS|PYMT|PYMTS|EPAY|EPAYMENT|EPYMT|AUTOPAY|AUTOPMT|AUTOPYMT|WEBPAY|BILLPAY|' +
  'EZPAY|PURCHASE|PURCHASES|DEBIT|ACH|ONLINE|REPLENISH|INSTALLMNT|INSTALLMENT|AUTODRAFT|SUBSCRIPT|SUBSCRIPTION|SUBS|' +
  'RECURRING|INVOICE|EDI|REFUND|RETURN|EBILL|PAYOUT|PAYOUTS|PAYROLL|PAYRLL|SALARY|WAGES'
));
/** Two words that mean the same as one of those. */
export const PAY_PAIRS = new Set(list(
  'BILL PAY|BILL PMT|BILL PYMT|BILL PAYMENT|AUTO PAY|AUTO PMT|WEB PAY|WEB PMT|WEB PMTS|ONLINE PMT|ONLINE PAY|ACH PMT|' +
  'AUTO REPL|DIRECT DEBIT|DIRECT DEP|DIR DEP|DIRECT DEPOSIT|NET PAY|PR PAYMENT|REG SALARY|PAYROLL DD|PAYROLL DEP|PAYRLL DEP|E PAYMENT|EDI PAYMNT|EDI PYMNTS|ON LINE'
));

/** What a bank debit or a deposit was for. It is written behind the name, and only there it is taken away. */
export const PURPOSES = new Set(list(
  'RENT|RESIDENT|HOA|DUES|MORTGAGE|MTG|TUITION|STUDENT|CHILDCARE|DAYCARE|TITHE|OFFERING|GIVING|DONATION|CONTRIB|PLEDGE|' +
  'GIFT|PREMIUM|INSURANCE|UTIL|UTILITY|INTERNET|CABLE|LOAN|LN|MEMBERSHIP|TAX|TAXES|LESSONS|STORAGE|PENSION|BENEFITS|BENEFIT|' +
  'TXBL|CARPAY|ASSESSMENT|CASHOUT|TRANSFER|DIVIDEND|REIMB|EXPENSE|DEPOSIT|DD|ALARM|TOLL|TOLLS|RETIREMENT|ANNUITY'
));
/** Two words of the same kind. They are never the end of a name, so they always go. */
export const PURPOSE_PAIRS = new Set(list(
  'HOA DUES|ASSN DUES|CLUB DUES|CLUB FEES|GYM DUES|SCHOOL FEE|LUNCH PMT|INS PREM|HOME INS|AUTO INS|ELEC BILL|GAS BILL|WATER BILL|' +
  'TRASH SVC|AUTO LOAN|HOME LOAN|PROP TAX|DMV FEE|FINE PMT|CHILD SUPP|TAX REFUND|TAX PRODS|LOAN PMT|LOAN PYMT|CAR PMT'
));

/** Banks and lenders. With them, what the money was for decides: a card, a car or a house are different payments. */
export const BANKS = new Set(list(
  'CHASE|JPMORGANCHASE|WELLSFARGO|CAPITALONE|CITI|CITIBANK|BANKOFAMERICA|BKOFAMERICA|USBANK|PNC|PNCBANK|TRUIST|TDBANK|' +
  'ALLY|ALLYBANK|DISCOVER|AMEX|AMERICANEXPRESS|USAA|NAVYFEDERAL|SOFI|REGIONS|FIFTHTHIRD|KEYBANK|HUNTINGTON|CITIZENS|MT|' +
  'BARCLAYS|BARCLAYCARD|SYNCHRONY|CARDMEMBERSERV'
));
export const BANK_SIDES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:MORTGAGE|MORTG|MTG|HOME LOAN|HOME)\b/, 'MORTGAGE'],
  [/\b(?:AUTO LOAN|AUTO|CARPAY|CAR|VEHICLE)\b/, 'AUTO'],
  [/\b(?:STUDENT|LOAN|LN|LENDING)\b/, 'LOAN'],
  [/\b(?:CREDIT|CRD|CARD|CRCARDPMT|EPAY|AUTOPAY)\b/, 'CARD']
];

/** The long and the short way to write a word count as the same one. */
export const SHORT_FORMS: Readonly<Record<string, string>> = {
  MARKET: 'MKT', FOODS: 'FDS', STORE: 'STR', SUPERCENTER: 'SUPERCTR', RESTAURANT: 'REST', PHARMACY: 'PHARM', CENTER: 'CTR',
  SERVICE: 'SVC', SERVICES: 'SVC', SVCS: 'SVC', INTERNATIONAL: 'INTL', DEPARTMENT: 'DEPT', MANAGEMENT: 'MGMT', PROPERTY: 'PROP',
  APARTMENTS: 'APTS', UNIVERSITY: 'UNIV', ASSOCIATION: 'ASSN', INSURANCE: 'INS', MORTGAGE: 'MTG', NATIONAL: 'NATL',
  AMERICAN: 'AMER', MOUNTAIN: 'MTN', MEDICAL: 'MED', HOSPITAL: 'HOSP', VETERINARY: 'VET', AUTOMOTIVE: 'AUTO', SUPPLY: 'SPLY',
  WAREHOUSE: 'WHSE', DISTRICT: 'DIST', COUNTY: 'CNTY', COMMUNITY: 'COMM', ELECTRIC: 'ELEC', ASSOCIATES: 'ASSOC', FAMILY: 'FAM',
  HEATING: 'HTG', BROTHERS: 'BROS', STREET: 'ST', AVENUE: 'AVE', GROUP: 'GRP', KITCHEN: 'KTCHN', SAINT: 'ST', FORT: 'FT'
};
/** The biggest shop writes itself in many ways, and nothing behind these words says more. */
export const SPELLINGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^AMZN\b/, 'AMAZON'],
  [/^AMAZON(?:\.COM| COM)? ?(?:MKTPLACE|MKTPL|MKTP|MARKETPLACE|MARKETPLA|RETAIL|RETA)\b(?: US| CA)?/, 'AMAZON'],
  [/^UBER (?:TRIP|RIDES?)\b.*$/, 'UBER'],
  [/^WM (?=SUPERC)/, 'WALMART '],
  [/^(\S+\.(?:COM|NET|ORG)) .*$/, '$1']
];
/** The legal form of a company, and the end of its web address. */
export const COMPANY_ENDS = new Set(['INC', 'LLC', 'LLP', 'LTD', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'PLC', 'COM', 'NET', 'ORG']);

/** Names with a number that belongs to them. Every other number at the end is the number of a shop. */
export const NUMBER_NAMES = /^(?:FOREVER 21|MOTEL 6|SUPER 8|PHILLIPS 66|PIER 1|STUDIO 6|UNION 76|CIRCLE K|CLUB 24)$/;

/** What people write behind the name in a transfer, when the bank sets no mark between the two. */
export const MEMO_WORDS = new Set(list(
  'RENT|DINNER|LUNCH|FOOD|GROCERIES|UTILITIES|BILL|BILLS|GAS|TICKETS|TRIP|HAIRCUT|NAILS|PLUMBER|BABYSITTING|TUTORING|GIFT|' +
  'BIRTHDAY|THANKS|THANK|HAPPY|FOR|DOG|WATER|ELECTRIC|INTERNET|WIFI|JANUARY|FEBRUARY|MARCH|APRIL|JUNE|JULY|AUGUST|' +
  'SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|JAN|FEB|MAR|APR|JUN|JUL|AUG|SEP|OCT|NOV|DEC|RIDE|PIZZA|SUSHI|DRINKS|VACATION|LOAN'
));
