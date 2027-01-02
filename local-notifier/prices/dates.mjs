/**
 * Whether an offer runs on the day of the look. The reader has no clock: it is told the day, and without it nothing
 * that names a date is believed. A date without a year is the one that lies nearest: at New Year, 'until December 31'
 * was most likely yesterday.
 *
 * Days are compared as texts like '2027-01-31'. A month is counted to the 31st, which does no harm for that.
 *
 * @typedef {{ from: string, to: string, hasYear: boolean, at: number, end: number }} Moment
 */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const YEAR = '((?:19[89]|20[0-4])\\d)';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
/** Winter is at both ends of a year, so it can mean all of it. */
const SEASONS = { spring: ['03', '05'], summer: ['06', '08'], fall: ['09', '11'], autumn: ['09', '11'], winter: ['01', '12'] };
const BEFORE_DAY = '(?<=\\b(?:until|till|through|thru|to|by|before|after|on|from|starting|ends?|ending|expires?|valid|begins?|starts?|and|between) |[–-] ?)';

const two = (number) => String(number).padStart(2, '0');
const monthOf = (word) => two(MONTHS.indexOf(word.slice(0, 3)) + 1);
const yearOf = (digits) => (digits.length === 2 ? `20${digits}` : digits);
const isDay = (month, day) => month >= 1 && month <= 12 && day >= 1 && day <= 31;
const onDay = (month, day, year) => (isDay(Number(month), Number(day)) ? { year, from: `${two(month)}-${two(day)}`, to: `${two(month)}-${two(day)}` } : null);
/** '12/31/2026' as it is written here, and '31/12/2026' as in most countries: where the first number can be no month, it is the day. */
const inNumbers = (first, second, year) => (Number(first) > 12 ? onDay(second, first, year) : onDay(first, second, year));
const inMonths = (first, last, year) => ({ year, from: `${first}-01`, to: `${last}-31` });

/** The ways to write a date, the longest first. Each gives a year, if there is one, and the days in it. */
const WAYS = [
  [`\\b${YEAR}-(\\d\\d)-(\\d\\d)\\b`, ([, year, month, day]) => onDay(month, day, year)],
  ['\\b(\\d{1,2})([/.-])(\\d{1,2})\\2((?:20)?\\d\\d)\\b', ([, first, , second, year]) => inNumbers(first, second, yearOf(year))],
  [`\\b${MONTH} ${DAY},? ${YEAR}\\b`, ([, month, day, year]) => onDay(monthOf(month), day, year)],
  [`\\b${DAY} (?:of )?${MONTH},? ${YEAR}\\b`, ([, day, month, year]) => onDay(monthOf(month), day, year)],
  [`\\b${MONTH},? (?:of )?${YEAR}\\b`, ([, month, year]) => inMonths(monthOf(month), monthOf(month), year)],
  [`\\b(spring|summer|fall|autumn|winter),? (?:of )?${YEAR}\\b`, ([, season, year]) => inMonths(...SEASONS[season], year)],
  [`\\bq([1-4]),? (?:of )?${YEAR}\\b`, ([, quarter, year]) => inMonths(two(quarter * 3 - 2), two(quarter * 3), year)],
  // A school year runs from one summer to the next.
  [`\\b${YEAR} ?[-–/] ?(?:20)?(\\d\\d)\\b(?!-)`, ([, year, next]) => (Number(next) === (Number(year) + 1) % 100 ? { year, from: '07-01', to: '08-31', isLong: true } : inMonths('01', '12', yearOf(next)))],
  [`(?<![$€£\\d.,/-])\\b${YEAR}\\b(?![,.]?\\d|%)`, ([, year]) => inMonths('01', '12', year)],
  [`\\b${MONTH} ${DAY}\\b(?!%|[.,]?\\d|/)`, ([, month, day]) => onDay(monthOf(month), day)],
  [`\\b${DAY} (?:of )?${MONTH}(?![a-z])`, ([, day, month]) => onDay(monthOf(month), day)],
  [`${BEFORE_DAY}(?!24/7\\b)(\\d{1,2})/(\\d{1,2})\\b(?!/)`, ([, first, second]) => inNumbers(first, second)],
  // 'May' and 'march' are other words as well, so those two need one before them that leads to a month.
  ['\\b(january|february|april|june|july|august|september|october|november|december)\\b', ([, month]) => inMonths(monthOf(month), monthOf(month))],
  [`(?<=\\b(?:in|until|till|through|thru|by|since|from|starting|before|after|during|of|to|this|all|every|each|early|mid|late) )${MONTH}(?! (?:be|get|have|also|save|not)\\b)`, ([, month]) => inMonths(monthOf(month), monthOf(month))]
].map(([way, read]) => [new RegExp(way, 'g'), read]);

const daysBetween = (one, other) => Math.abs(Date.parse(one.replace(/-31$/, '-28')) - Date.parse(other)) / 86_400_000;

/** All dates of a sentence in small letters, in their order. */
function datesIn(low) {
  const found = [];
  for (const [way, read] of WAYS) {
    if (low.search(way) < 0) continue;
    for (const match of low.matchAll(way)) {
      const at = match.index;
      const end = at + match[0].length;
      const date = found.some((other) => at < other.end && end > other.at) ? null : read(match);
      if (date) found.push({ ...date, at, end });
    }
  }
  return found.sort((one, other) => one.at - other.at);
}

/** Gives a date without a year the one of the next date in the sentence, or else the year in which it lies nearest. */
function withYears(dates, today) {
  return dates.map((date, at) => {
    const { from, to, year, isLong } = date;
    if (year) return { ...date, hasYear: true, from: `${year}-${from}`, to: `${isLong ? Number(year) + 1 : year}-${to}` };
    const next = dates.slice(at + 1).find((other) => other.year) ?? dates.find((other) => other.year);
    if (next) {
      // 'Between December 1 and March 31, 2027' begins in the year before.
      const own = next.at > date.at && from > next.to ? Number(next.year) - 1 : next.year;
      return { ...date, hasYear: true, from: `${own}-${from}`, to: `${own}-${to}` };
    }
    const now = Number(today.slice(0, 4));
    const [nearest] = [now - 1, now, now + 1].toSorted((one, other) => daysBetween(`${one}-${to}`, today) - daysBetween(`${other}-${to}`, today));
    return { ...date, hasYear: false, from: `${nearest}-${from}`, to: `${nearest}-${to}` };
  });
}

/** A time that comes back every year, or that only the day of writing makes clear: 'this Christmas', 'this summer', 'Fall '26'. */
/** 'Summer and spring break sailings' are things that somebody buys, and no time in which an offer holds. */
const OF_A_SEASON = /\b(?:(?:spring|summer|fall|autumn|winter|holiday)(?: break)?(?:,? (?:and|or|&) |, ))*(?:spring|summer|fall|autumn|winter|holiday)(?: break)? (?=(?:sailings|cruises|trips|tours|camps?|class(?:es)?|courses?|programs?(?! (?:that|which|where|in which)\b)|lessons|tires|coats|clothes|passes|tuition|leagues|workshops|rentals|stays|flights|sports|tickets)\b)/g;

const SEASON = '(?:spring|summer|fall|autumn|winter|holidays?)';
const UNSURE = new RegExp([
  "\\b(?:christmas|x-?mas|thanksgiving|easter|halloween|hanukkah|new year'?s?(?! old)|valentine'?s?|(?:labor|memorial|independence|veterans'?|presidents'?|mother'?s'?|father'?s'?|columbus|mlk) day|(?:4th|fourth) of july|st\\.? patrick'?s|juneteenth|spring break|back[- ]to[- ]school)\\b",
  "\\b(?:(?:teachers?|nurses?|military|educators?|police|first responders?)'? |appreciation |national (?:[a-z']+ ){1,4})(?:day|week|month)\\b(?! (?:pass|ticket|trip|rate))",
  `(?<!\\b(?:including|even|also|and) )\\b(?:this|all|in|during|for|over|through(?:out)?|until|till|by|every|each|early|mid|late)(?: the)? ${SEASON}(?= (?:only|long|season|semester|term|quarter|months?|break|when|while|with|at|on|and|or|from|to|G)\\b|'|[.,!?;:)]|$)`,
  `\\b${SEASON} (?:semester|term|quarter|season(?! (?:pass|ticket))|sale|specials?|promo(?:tion)?s?|offers?|deals?|session|savings|event)\\b`,
  '(?<!\\b(?:every|each) [a-z]+ )\\bthis (?:week(?:end)?|month|season|semester|term|quarter)\\b',
  // 'We take part in a summer program that gives …' tells of one that runs then only.
  `\\b${SEASON} programs? (?:that|which|where|in which)\\b`,
  // 'On Tuesdays' comes back every week, and 'this Tuesday' is one day.
  '\\b(?:this|next|coming|last|past) (?:mon|tues|wednes|thurs|fri|satur|sun)day\\b(?! (?:of|in) (?:every|each|the|a)\\b)', "'\\d\\d\\b(?!s)"
].join('|'));

const IS_START = /\b(?:from|starting|starts?|begin(?:s|ning)?|effective|as of|since|after|launch(?:es|ing)?|coming|available|between)(?: (?:on|in|at|this|the|early|late|mid))*\s*$/;
const IS_END = /(?:\b(?:until|till|til|through|thru|to|by|before|ends?|ended|ending|expires?|expired|expiring|and|valid|deadline:?|last day(?: to [a-z ]{2,20})?:?)(?: (?:on|in|the|end of|the end of|early|late|mid|(?:mon|tues|wednes|thurs|fri|satur|sun)day,?))*|[-–])\s*$/;
/** Words that can only mean a beginning: 'Since 2019, students pay half.' After 'from' or 'available' the day could be the only one. */
const IS_OPEN_START = /\b(?:since|start(?:s|ed|ing)|beg(?:ins|an|inning)|effective|as of)(?: (?:on|in|at|the|early|late|mid))*\s*$/;
const AND_ON = /^\s*onwards?\b/;
const LEADS_ON = /^\s*(?:to|through|thru|until|till|and|[-–])\s*$/;

/** What is not now, said without any date. */
const NOT_NOW = new RegExp([
  '(?<!\\bas )\\bsoon\\b', '\\btomorrow\\b', '\\byesterday\\b', '\\bupcoming\\b', '\\brecently\\b', '\\byears? ago\\b', '\\bblack friday\\b', '\\bcyber monday\\b', '\\blater (?:this|in the) (?:year|month|week|season)\\b',
  '\\b(?:when|once|after) (?:we|it|they) (?:open|launch|start)\\b', '\\bin the (?:near )?future\\b', '\\b(?:one|some) day\\b(?! (?:pass|ticket|only|a|each|every|per))',
  '\\bnext (?:week|month|year|season|semester|spring|summer|fall|autumn|winter|school year|january|february|march|april|may|june|july|august|september|october|november|december)\\b',
  // 'Within the last year' is how long a proof counts.
  '(?<!\\b(?:in|within|for|over) the )\\b(?:last|previous) (?:week|month|year|season|semester|spring|summer|fall|autumn|winter)\\b'
].join('|'));

const MAY_HAVE_DATE = /\d|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/;

/** All that can stand in a line that only says when something runs: 'Must sign up by November 30, 2026.' */
const OF_WHEN = new Set(`valid good available offer offers promotion promotional promo program period deal discount sale special runs run ran from until till til through thru to between and or by before after on in at the of
  only hurry now last first final day days date dates deadline redeem claim must sign up signup enroll enrollment enrol register registration order orders purchase purchases purchased made placed buy book join ends end ended ending
  expires expire expired expiring expiration starts start started starting begins begin began beginning launches launching effective monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thurs fri sat sun
  midnight noon pm am p.m a.m est edt pst pdt cst cdt et pt ct limited time this that it is be will for a an your you please online in-store season holiday holidays only`.split(/\s+/));
/** True for a line that only says when, and so can only be meant for what stands beside it. */
export function saysWhen(text) {
  const low = text.toLowerCase().replace(/[’‘]/g, "'");
  if (text.length > 160 || /©|\(c\)|copyright/.test(low) || !(MAY_HAVE_DATE.test(low) || UNSURE.test(low))) return false;
  const dates = datesIn(low);
  // 'Winter sale' is the name of something else, while 'This winter only' says when.
  if (!dates.length && !/\b(?:only|this|all|during|until|till|through|from|by|ends?|starts?|begins?|valid|good|runs?)\b/.test(low)) return false;
  const rest = dates.reduceRight((left, { at, end }) => `${left.slice(0, at)} ${left.slice(end)}`, low).replace(new RegExp(UNSURE, 'g'), ' ');
  if (rest === low || (/^\W*$/.test(rest) && /^\W*\d{4}\W*$/.test(low))) return false;
  return rest.split(/[^a-z.'-]+/).every((word) => word.replace(/^\W+|\W+$/g, '').length < 2 || OF_WHEN.has(word.replace(/^\W+|\W+$/g, '')));
}

/** A tax year is over before anybody can file for it, and what somebody earned in a year is no date of an offer. */
const OF_LAST_YEAR = /\btax (?:year|season) \d{4}\b|\bor (?:less|below|under) in \d{4}\b/g;

/**
 * Whether what a sentence says holds on that day: 'now', 'over', 'later', or 'unknown' when it names a date and nobody
 * said what day it is, or a time like 'this summer' of which nobody can tell when it is.
 * @param {string} sentence
 * @param {string} [today]  Like '2027-01-01'.
 */
export function timeOf(sentence, today) {
  const low = sentence.toLowerCase().replace(/[’‘]/g, "'").replace(OF_LAST_YEAR, ' ').replace(OF_A_SEASON, ' ');
  if (NOT_NOW.test(low)) return 'later';
  if (UNSURE.test(low)) return 'unknown';
  if (!MAY_HAVE_DATE.test(low)) return 'now';
  const dates = datesIn(low);
  if (!dates.length) return 'now';
  if (!today) return 'unknown';
  const moments = withYears(dates, today);
  const startsAt = (date, at) => IS_START.test(low.slice(0, date.at)) || (moments[at + 1] !== undefined && LEADS_ON.test(low.slice(date.end, moments[at + 1].at)));
  const last = moments.reduce((latest, one) => (one.to > latest.to ? one : latest));
  // 'Starting September 1' with no year has begun, when that was the last one. A year that is over must plainly be a beginning.
  const hasBegun = (one) => (one.hasYear ? IS_OPEN_START.test(low.slice(0, one.at)) || AND_ON.test(low.slice(one.end)) : startsAt(one, moments.indexOf(one)));
  if (last.to < today && !(last.hasYear ? moments.every(hasBegun) : hasBegun(last))) return 'over';
  return moments.some((one, at) => one.from > today && (startsAt(one, at) || !IS_END.test(low.slice(0, one.at)))) ? 'later' : 'now';
}

/** The day as the reader was told it, or undefined when that is no day. */
export const dayIn = (today) => (typeof today === 'string' && /^\d{4}-\d\d-\d\d$/.test(today) && Number.isFinite(Date.parse(today)) ? today : undefined);
