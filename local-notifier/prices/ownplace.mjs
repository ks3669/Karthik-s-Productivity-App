import { partsOf } from './names.mjs';

/**
 * Whose place a site is. At a university 'The counseling center is free for students' is no lower price: everybody who
 * comes there is a student, and the same goes for seniors in a home for seniors. There only a saving in numbers, or a
 * dearer price for other people, is an offer for its own group. What it gives to others stays as it is.
 */
const PLACES = {
  students: /\b(?:universit(?:y|ies)|colleges?|schools?|academ(?:y|ies)|institutes?|conservator(?:y|ium)|polytechnic|collegiate|seminary|test prep|tutoring|student (?:housing|living|apartments?|residences?|rentals?|loans?|cards?|checking|credit|banking))\b/i,
  seniors: /\b(?:senior (?:living|homes?|residences?|apartments?|communit(?:y|ies)|care|center)|retirement|assisted living|independent living|active adult|elder ?care|memory care|55\+ (?:living|communit(?:y|ies)|homes?|apartments?))\b/i,
  teachers: /\b(?:teach(?:ers?|ing)['’]?s? (?:stores?|suppl(?:y|ies)|shop|resources?|marketplace|credit union)|(?:classroom|school) suppl(?:y|ies))\b/i,
  military: /\b(?:(?:military|army|navy)(?:[ /&+-]|and )*(?:navy )?(?:surplus|supply|gear|outfitters|lodging|housing|exchange|stores?)|surplus)\b/i,
  medical: /\b(?:scrubs?|nurs(?:e|es|ing) (?:uniforms?|shoes?|suppl(?:y|ies)|jobs|staffing|ceu?s?)|medical (?:uniforms?|apparel|staffing)|hospitals?|clinics?|medical center)\b/i,
  responders: /\b(?:(?:police|fire|ems|public safety|first responder) (?:suppl(?:y|ies)|gear|equipment|uniforms?|store|academy))\b/i,
  assistance: /\b(?:food bank|food pantry|housing authority|legal aid|community action)\b/i
};

/**
 * The groups that a site is there for, as its names, its title and its main heading say.
 * @param {import('./html.mjs').Seen} home  The front page.
 * @param {string} site
 * @param {string} [name]  What was asked for.
 * @returns {Set<string>}
 */
export function ownGroupsOf(home, site, name = '') {
  const heading = home.head ? home.blocks.slice(home.head.from, home.head.to).join(' ').slice(0, 200) : '';
  const all = [name, ...home.names, ...partsOf(home.title), heading].join(' | ');
  const own = Object.keys(PLACES).filter((group) => PLACES[group].test(all));
  return new Set(site.endsWith('.edu') ? [...own, 'students'] : own);
}

const IS_IN_NUMBERS = /\d ?(?:%|percent\b)|[$€£]\s?\d[\d.,]*(?: [a-z]+){0,3} (?:off|less|discount|savings?|reduction)\b|\b(?:savings?|discount|reduction) of (?:up to |over )?[$€£]\s?\d|\bsaves? (?:up to |over |an? (?:extra )?)?[$€£]\s?\d|\bhalf[- ](?:price|off|fare)\b|\bhalf (?:of )?(?:the|our|what) (?:[a-z-]+ ){0,3}(?:price|rate|fare|cost|admission|fee|pays?)\b/i;
/** True when an offer may be shown for the own group of a site: its saving is a number. Prices are compared elsewhere. */
export const isSavingInNumbers = (said) => IS_IN_NUMBERS.test(said);
