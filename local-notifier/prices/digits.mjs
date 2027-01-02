/**
 * Numbers in words become digits, so that everything else has to know only one way to write a price:
 * 'ten percent off' and '10% off', 'five bucks', '75 cents' and '$0.75'. Only money and percentages are changed.
 */
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const IN_WORDS = `(?:(?:${TENS.join('|')})(?:[- ](?:${ONES.slice(1, 10).join('|')}))?|${[...ONES].reverse().join('|')})`;
const numberOf = (words) => words.toLowerCase().split(/[- ]/).reduce((sum, word) => sum + (ONES.includes(word) ? ONES.indexOf(word) : (TENS.indexOf(word) + 2) * 10), 0);

const PERCENT = new RegExp(`\\b(${IN_WORDS})[- ](?:percent|per cent)\\b`, 'gi');
const DOLLARS = new RegExp(`(?<![$€£\\d.,])\\b(?:(\\d+(?:\\.\\d\\d)?)|(${IN_WORDS})|(an?))[- ](?:dollars?|bucks?)\\b(?! (?:stores?|amounts?|menus?|tacos?|nights?|days?)\\b)`, 'gi');
const CENTS = new RegExp(`(?<![$€£\\d.,])\\b(?:(\\d{1,2})|(${IN_WORDS})) ?(?:cents\\b|¢)`, 'gi');
/** '10.99' without any sign, as on many menus. */
const BARE = /(?<=\b(?:for|just|only|pay|pays|at|is|are|get in for) )(\d{1,3}\.\d\d)\b(?! ?(?:%|percent|miles?|ounces?|oz|lbs?|pounds?|inch(?:es)?|feet|gpa|or higher|out of|stars?|points?)\b|\.\d)/gi;
const IS_IT = /\b\d{1,3}\.\d\d\b|percent|per cent|dollar|buck|cents|¢|fiver|tenner/i;

export function inDigits(text) {
  if (!IS_IT.test(text)) return text;
  return text.replace(BARE, '$$$1').replace(/\b(?:a|one) (fiver|tenner)\b/gi, (_, one) => (/^f/i.test(one) ? '$5' : '$10')).replace(PERCENT, (_, words) => `${numberOf(words)}%`)
    .replace(DOLLARS, (_, digits, words, one) => `$${digits ?? (one ? 1 : numberOf(words))}`)
    .replace(CENTS, (_, digits, words) => `$0.${String(digits ?? numberOf(words)).padStart(2, '0')}`);
}
