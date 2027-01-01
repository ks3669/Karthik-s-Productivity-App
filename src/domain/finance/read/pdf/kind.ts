import { cellsOf, type PaperRow } from './rows';
import { EVERYWHERE } from './titles';

/**
 * Whether a paper is the one of a card or of an account. This decides which way the money went, and the balances cannot
 * prove it: with all signs turned they fit as well. So there is an answer only when the paper says it in its own labels
 * and nothing speaks against it. Sentences never say what it is, because every bank prints some about all that it sells.
 * `named` means that it only has the name of an account, like 'Share Draft Checking'. Then its lines have to say the same.
 */
export type Sure = 'card' | 'account' | 'named';

/** What a paper says about its kind, also when that is not enough to be sure. */
export interface Kind {
  sure?: Sure;
  /** It has a day to pay or a smallest payment, so its balance is a debt and this is no account. */
  isOwed: boolean;
  /** It has the balances or the sums of an account, so this is no card. */
  isKept: boolean;
}

/** A label is short. Anything longer is a sentence. */
const LONGEST_LABEL = 6;
/** A cell with more letters than this has no labels in it. */
const LONGEST_CELL = 300;
/** What a label stands in front of: an amount or a day. */
const VALUE = /[-+=(]*\s*\$\s?[\d,]+(?:\.\d{2})?\)?|[-+(]?[\d,]*\.\d{2}\)?|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/;

/** What somebody has to pay back. Only a card has a day for it. */
const DUE = [/\bminimum (?:amount|payment)\b/i, /\bpayment due\b/i];
/** An account can have these as well, for its overdraft. */
const LENT = [/\bcredit (?:limit|line)\b/i, /\bavailable credit\b/i, /\bcash advances?\b/i, /\bbalance transfers?\b/i];
/** An account has them as well, when they were paid with its debit card. */
const PURCHASES = /^(?!.*\b(?:card|debit|pos|check)\b).*\bpurchases\b/i;

const ITS_BALANCE = /\b(?:beginning|opening|starting|ending|closing) (?:\w+ )?balance\b/i;
/** What goes in and out of an account. */
const MOVED = [/\bdeposits\b|\badditions\b/i, /\bwithdrawals\b|\bsubtractions\b/i, /\bchecks (?:paid|cleared)\b/i];
/** The name of an account. With both words it is about what the bank sells. */
const NAMED = /^(?!.*\bchecking\b.*\bsavings\b|.*\bsavings\b.*\bchecking\b).*\b(?:checking|savings|money market|share draft)\b/i;
/** Such a name as it stands on top of the paper, and not within a sentence: each word with a capital letter. */
const NAME = /^(?:[\p{Lu}\d][\p{L}\d&'.-]*\s+)*(?:CHECKING|Checking|SAVINGS|Savings|SHARE DRAFT|Share Draft)(?:\s+(?:ACCOUNT|Account))?$/u;
const PAID_FROM = /\b(?:pay|paid|autopay|auto|from|to|your|linked|transfers?|payments?|protection)\b/i;
/** The name of a bank, and what somebody saves when they pay a card faster. */
export const NO_ACCOUNT = /\bsavings (?:bank|and loan|=)/gi;

/** All labels of a paper: its short cells, and the words between the values of a row. */
const labelsOf = (rows: readonly PaperRow[]): string[] =>
  rows.flatMap((row) => cellsOf(row).flatMap(({ text }) => (text.length > LONGEST_CELL ? [] : text.split(VALUE))))
    .map((text) => text.replace(NO_ACCOUNT, ' ').replace(/\s+/g, ' ').trim())
    .filter((text) => text && text.split(' ').length <= LONGEST_LABEL && !EVERYWHERE.test(text));

export function kindOf(rows: readonly PaperRow[]): Kind {
  const labels = labelsOf(rows);
  const has = (word: RegExp) => labels.some((label) => word.test(label));
  const count = (words: readonly RegExp[]) => words.filter(has).length;
  const [due, lent, moved, isBegun] = [count(DUE), count(LENT), count(MOVED), has(ITS_BALANCE)];
  const says = { isOwed: due > 0, isKept: isBegun || moved > 0 };
  const isNamed = labels.some((label) => NAME.test(label) && !PAID_FROM.test(label));
  const ofCard = due + lent + Number(has(PURCHASES));
  if (ofCard) return says.isOwed && ofCard > 1 && !says.isKept && !isNamed ? { ...says, sure: 'card' } : says;
  if (isBegun && moved) return { ...says, sure: 'account' };
  // where the paper says so little about itself, one sentence about a card is enough for a doubt
  if (rows.some(({ text: words }) => [...DUE, ...LENT].some((word) => word.test(words)))) return says;
  if (Number(isBegun) + moved + Number(has(NAMED)) > 1) return { ...says, sure: 'account' };
  return isNamed ? { ...says, sure: 'named' } : says;
}
