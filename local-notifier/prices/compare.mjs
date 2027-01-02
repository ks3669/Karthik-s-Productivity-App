/**
 * Whether the prices of a sentence are lower for the group at all. 'Students pay $25, everyone else pays $15.' names a
 * group and a price, and it is no offer.
 *
 * @typedef {{ from: number, to: number, letter: string, words: string, group?: string }} Mark  A place in a shape, as `shapeOf` gives it.
 */

const moneyIn = (words) => Number(/[$€£]\s?([\d,]+(?:\.\d{1,2})?)/.exec(words)?.[1].replaceAll(',', ''));

/** Each of the people in a sentence with the price that stands beside them. */
function pairsIn(marks) {
  const pairs = [];
  let who = [];
  let isPriced = false;
  for (const mark of marks) {
    if ('GOX'.includes(mark.letter)) {
      if (isPriced) who = [];
      isPriced = false;
      who.push(mark);
    } else if (mark.letter === 'P' && !isPriced) {
      pairs.push(...who.map((one) => ({ ...one, money: moneyIn(mark.words), at: mark.from })));
      isPriced = true;
    }
  }
  return pairs;
}

/**
 * The groups of a sentence that pay as much as everybody else, or more.
 * @param {Mark[]} marks
 * @returns {Set<string>}
 */
export function payNoLess(marks) {
  const pairs = pairsIn(marks);
  // 'Families with a SNAP card pay $2' has one price for both, and compares nothing.
  const others = pairs.filter(({ letter }) => letter === 'O');
  return new Set(pairs.filter((one) => one.letter === 'G' && others.some((other) => other.at !== one.at && one.money >= other.money)).map(({ group }) => group));
}

/** Numbers that are no lower price: nothing off, more than all of it, or a number that the page does not show clearly. */
const NONSENSE = /(?<![\d.,])0+(?:\.0+)? ?(?:%|percent\b)|(?<![\d.,])(?:[2-9]\d\d|1[1-9]\d|10[1-9]|\d{4,})(?:\.\d+)? ?%|\d%\d|\ufffc|[$€£]\s?0(?:\.00?)?(?![\d.]*\d)/;
/** 'Students pay $5 more.' */
const MORE = /\bP more\b|\b(?:extra|additional|another) P\b|\bP (?:extra|surcharge|on top)\b|\bpays? (?:full|the (?:same|full|regular|usual|normal))\b(?! price[^.]*\bbut\b)/;

export const isNoLess = (said, shape) => NONSENSE.test(said) || MORE.test(shape);

/** The price in a row of a list, like 'Adults: $27' beside 'Seniors: $24'. */
const USUAL_ROW = /^(?:general(?: admission)?|adults?|regular|standard|everyone(?: else)?|full price|non-?members?)\b[^$€£]{0,40}([$€£]\s?[\d,]+(?:\.\d{1,2})?)(?![^$€£]*[$€£])/i;
/** True when a row of the same list shows that everybody pays as little. */
export function isUsualBeside(said, rows) {
  const own = /^[^$€£]{3,60}[$€£]\s?[\d,.]+[^$€£]{0,20}$/.test(said) ? moneyIn(said) : NaN;
  return rows.some((row) => moneyIn(USUAL_ROW.exec(row)?.[1] ?? '') <= own);
}
