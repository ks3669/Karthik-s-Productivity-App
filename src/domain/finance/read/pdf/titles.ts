/** Which way the money of a payment went. */
export type Way = 'in' | 'out';

const IN = /\bdeposits\b|\badditions\b|\bcredits\b|\bmoney in\b|\bpayments?\b|\brefunds\b|\breturns\b|\binterest (?:earned|paid)\b/;
const OUT = /\bwithdrawals\b|\bsubtractions\b|\bdeductions\b|\bdebits\b|\bchecks\b|\bpurchases?\b|\bcharges?\b|\bcharged\b|\bfees?\b|\bcash advances?\b|\bbalance transfers\b|\bmoney out\b/;
/** Paid from an account. On the paper of a card, a payment without such a word comes in. */
const PAID = /\b(?:electronic|bill|online|other) payments?\b/;
/** Words that mean one way on the paper of a card and the other way on the one of an account. What is added to a debt was spent. */
const VAGUE = /\b(?:(?:electronic|bill|online|other) )?payments?\b|\badditions\b|\bsubtractions\b/g;
/** A list of days and balances, or of rates. None of its rows is a payment. */
const NO_PAYMENTS = /\bdaily\b.*\bbalances?\b|\bbalances? by (?:day|date)\b|\binterest (?:charge |rate )?(?:calculation|summary)\b|\byear[- ]to[- ]date\b|\bupcoming\b|\bscheduled\b|\bpending\b/;
/** A title that says nothing about the way, so the one of an older title ends here. */
const ANY_WAY = /\b(?:transactions?|activity|history)\b/;
/** What is printed on the paper of every bank: 'Deposits are insured'. */
export const EVERYWHERE = /\binsured\b|\bfdic\b|\bncua\b/i;
/** A title is short. Anything longer is a sentence. */
const LONGEST_TITLE = 12;

/** A row that is a balance and nothing else. 'NEW BALANCE BOSTON' is a shop. */
export const BALANCE = /^(?:(?:beginning|opening|starting|previous|prior|last|ending|closing|new|current)\s+(?:statement\s+|account\s+|daily\s+)?)?balance(?:\s+(?:brought\s+|carried\s+)?forward)?(?:\s+(?:on|as of|at|for|from|this|last)\b.*)?[\s.:]*$/i;
export const TOTAL = /^(?:grand |sub-?)?totals?\b|\b(?:sub-?)?totals?:?$|\btotall?ing:?$/i;
/** 'Total checks' names a whole list. A shop can be called Total Wine. */
export const SUM = /\btotals?\b.*\b(?:checks|deposits|withdrawals|debits|credits|payments|purchases|charges|fees|additions|subtractions|transactions|activity)\b/i;
/** What the paper says about itself between its rows. */
export const PAPER = /^\W*(?:continued\b|indicates\b|denotes\b|page \d+ ?(?:of|\/) ?\d+\b|page \d+\W*$)/i;

/** What a title says about the rows below it. Nothing when it names both ways, or none. */
function wayOf(words: string): Way | undefined {
  const isPaid = PAID.test(words);
  const out = OUT.test(words) || isPaid;
  const into = IN.test(isPaid ? words.replace(PAID, ' ') : words);
  return out === into ? undefined : out ? 'out' : 'in';
}

export interface Title {
  way?: Way;
  /** Only a word like 'payments' says the way, and that is another one on a card than on an account. */
  isVague?: boolean;
  /** False above a list that holds no payments. */
  isOn: boolean;
  /** It is about checks, which can stand side by side. */
  isChecks: boolean;
}

/** What a row says about the ones below it, when it is a title. */
export function titleIn(all: readonly string[]): Title | undefined {
  if (all.length > LONGEST_TITLE || EVERYWHERE.test(all.join(' '))) return undefined;
  const words = all.join(' ').toLowerCase().replace(/\b(?:debit|credit) cards?\b/g, ' ');
  const isOff = NO_PAYMENTS.test(words);
  const way = wayOf(words);
  if (!isOff && !way && !ANY_WAY.test(words)) return undefined;
  const isVague = way !== undefined && !wayOf(words.replace(VAGUE, ' '));
  return { ...(way ? { way } : {}), ...(isVague ? { isVague } : {}), isOn: !isOff, isChecks: /\bchecks?\b/.test(words) };
}
