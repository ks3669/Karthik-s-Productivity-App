/**
 * Two pages of one site can give the same group different discounts, and then the bigger one is the one to show.
 * Only percentages are held against each other. Whether 20% off is more than '$5 off' or 'first month free' depends on
 * what somebody buys, and that is not ours to guess: there the clearest sentence stays.
 */

/** 'Up to 60%' is a promise for some things only, and '50-60%' is no one number. */
const VAGUE_BEFORE = /\b(?:up to|as (?:much|high) as|over|more than|at least|nearly|almost|about|around|between|an? (?:extra|additional)|extra|additional|another)\s*(?:an? )?$|[\d%] ?(?:-|–|to|or|and) ?$/;
const VAGUE_AFTER = /^(?:\+| ?(?:or|and) (?:more|up|higher)\b| ?(?:-|–|to) ?\d)/;
const IS_CUT_BEFORE = /\b(?:sav(?:e|es|ing|ings)|discounts?(?: of)?|reduction of|reduced by)[: ]+(?:an? )?$/;
const IS_CUT_AFTER = /^,? (?:[a-z'’-]+ ){0,4}?(?:off|discounts?|savings?|less|cheaper|reduction)\b/;

/**
 * The one percentage that a sentence takes off a price, or undefined when it names none, several or no exact one.
 * @param {string} said
 */
export function percentOff(said) {
  const text = said.toLowerCase().replace(/\s+/g, ' ');
  const all = [...text.matchAll(/(?<![\d.,])(\d{1,2}(?:\.\d{1,2})?) ?(?:%|percent\b)/g)];
  if (all.length !== 1 || (text.match(/%|\bpercent\b/g) ?? []).length !== 1) return undefined;
  const [{ 0: words, 1: number, index }] = all;
  const before = text.slice(0, index);
  const after = text.slice(index + words.length);
  if (VAGUE_BEFORE.test(before) || VAGUE_AFTER.test(after) || !(IS_CUT_BEFORE.test(before) || IS_CUT_AFTER.test(after))) return undefined;
  return Number(number);
}

/** Things a company sells beside the one that somebody has a subscription for. A long list does no harm: it only keeps the clearest sentence. */
const BESIDE = /\b(?:accessor(?:y|ies)|devices?|phones?|tablets?|laptops?|computers?|pcs?|hardware|equipment|gear|merch(?:andise)?|apparel|clothing|shoes|gifts?|gift cards?|books?|food|drinks?|snacks?|parking|shipping|delivery|installation|certifications?|exams?|workshops?|add-?ons?|products|items|select(?:ed)?|certain|participating)\b/i;
/** What ends soon, or is only for the first time, is not more than what lasts. A first year is as long as most people pay at once. */
const SHORT = /\bfirst (?:\w+ )?(?:days?|weeks?|months?|orders?|purchases?|visits?|class(?:es)?|box(?:es)?|bills?|payments?)\b|\b(?:today|tonight|this (?:week|weekend|month)|limited[- ]time|for a limited time|ends?|until|through|sale)\b/i;

/** Whether the percentage in a sentence is off the main thing and lasts, so that it may go before a clearer sentence. */
export const mayGoFirst = (said) => !BESIDE.test(said) && !SHORT.test(said);

/**
 * The offer to show for one group.
 * @template {{ said: string, link: string, isAsked: boolean }} Offer
 * @param {Offer[]} offers  Every offer for that group, the clearest first.
 * @returns {Offer}
 */
export function bestOf(offers) {
  const [clearest] = offers;
  const percent = percentOff(clearest.said);
  if (percent === undefined) return clearest;
  // Inside one page the clearest sentence speaks for the page. So each page has one voice here.
  const voices = offers.filter(({ link }, at) => offers.findIndex((one) => one.link === link) === at);
  let best = { percent, offer: clearest };
  for (const offer of voices) {
    const other = percentOff(offer.said) ?? 0;
    // What was asked for by its name does not give way to something else of the same company.
    if (other > best.percent && mayGoFirst(offer.said) && (offer.isAsked || !clearest.isAsked)) best = { percent: other, offer };
  }
  return best.offer;
}
