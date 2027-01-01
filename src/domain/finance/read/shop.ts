/**
 * Many credit unions, and some banks for some of their lines, write only the kind of payment into the description,
 * 'Point Of Sale Withdrawal', and the shop into the memo. Everything that looks for a company reads the description, so
 * here the two change places. Only a whole description that stands in this list counts, never a part of one, so the
 * same line comes out the same from every file and a description that names a shop stays as it is.
 *
 * Not in the list, because the description says more than the memo does: cash from a machine, checks, fees, interest
 * and moved money, and single words like 'DEPOSIT' that can mean any of them.
 */
const list = (text: string) => new Set(text.split('|'));

const KINDS = list(
  // paid with a card, or given back to it
  'POINT OF SALE|POINT OF SALE WITHDRAWAL|POINT OF SALE DEBIT|POINT OF SALE PURCHASE|POINT OF SALE DEPOSIT|POINT OF SALE CREDIT|' +
  'POS|POS WITHDRAWAL|POS DEBIT|POS PURCHASE|POS PURCH|POS TRANSACTION|POS DEPOSIT|POS CREDIT|POS REFUND|POS RETURN|POS PURCHASE RETURN|' +
  'DEBIT CARD|DEBIT CARD PURCHASE|DEBIT CARD WITHDRAWAL|DEBIT CARD DEBIT|DEBIT CARD TRANSACTION|DEBIT CARD CREDIT|DEBIT CARD REFUND|' +
  'DEBIT CARD RETURN|WITHDRAWAL DEBIT CARD|RECURRING WITHDRAWAL DEBIT CARD|DEPOSIT DEBIT CARD|CARD PURCHASE|CHECK CARD PURCHASE|' +
  'CHECKCARD PURCHASE|DEBIT PURCHASE|DEBIT PURCHASE VISA|DEBIT PURCHASE RET VISA|VISA PURCHASE|VISA PURCHASE NON PIN|VISA DEBIT|' +
  'PURCHASE|PURCHASE WITH PIN|MERCHANDISE RETURN|' +
  // sent from account to account
  'ACH|ACH DEBIT|ACH CREDIT|ACH WITHDRAWAL|ACH DEPOSIT|ACH PAYMENT|ACH TRANSACTION|EXTERNAL WITHDRAWAL|EXTERNAL DEPOSIT|' +
  'ELECTRONIC WITHDRAWAL|ELECTRONIC DEPOSIT|ELECTRONIC DEBIT|ELECTRONIC CREDIT|WEB AUTHORIZED PMT|PHONE AUTHORIZED PMT|' +
  'PREAUTHORIZED WITHDRAWAL|PREAUTHORIZED DEPOSIT|PREAUTHORIZED DEBIT|PREAUTHORIZED CREDIT|DIRECT DEBIT|DIRECT DEPOSIT|' +
  'BILL PAY|BILL PAYMENT|ONLINE BILL PAYMENT|WITHDRAWAL BILL PAYMENT|' +
  // the word a bank writes when it has no name
  'UNASSIGNED'
);

/** Words that name nobody. A memo of only these is no shop: 'CARD 1234 REF 99', 'TRANSFER TO SAVINGS'. */
const NOBODY = list(
  'POINT|OF|SALE|POS|DEBIT|CREDIT|CARD|CHECK|CHECKCARD|VISA|MASTERCARD|MC|PURCHASE|PURCH|WITHDRAWAL|DEPOSIT|PAYMENT|PMT|PYMT|ACH|' +
  'ELECTRONIC|EXTERNAL|TRANSACTION|TRANSFER|XFER|RETURN|RET|REFUND|REVERSAL|RECURRING|AUTHORIZED|PREAUTHORIZED|AUTH|WEB|PHONE|ONLINE|' +
  'MOBILE|BILL|PAY|DIRECT|PPD|CCD|TEL|ID|REF|REFERENCE|TRACE|TRAN|SEQ|NO|NUMBER|NUM|DATE|TIME|TYPE|CO|ENTRY|CODE|PIN|NON|WITH|ON|AT|' +
  'TO|FROM|THE|AND|FOR|IN|SHARE|CHECKING|SAVINGS|ACCOUNT|ACCT|ENDING|US|USA|ATM|CASH|FEE|THANK|YOU|AMOUNT|TERMINAL|NA|NONE|' +
  'UNASSIGNED|MERCHANDISE|EFFECTIVE|POSTED|PROCESSED|MEMO|DESCRIPTION'
);

/** The words of a text in capitals, without numbers, days, signs and hidden digits like XXXX1234. */
const wordsIn = (text: string) =>
  text.slice(0, 200).toUpperCase().replace(/\bX+\d*\b/g, ' ').split(/[^A-Z&']+/).filter((word) => /[A-Z]/.test(word));

/** The words of a text that can name somebody. */
export const namesIn = (text: string) => wordsIn(text).filter((word) => word.length > 1 && !NOBODY.has(word));

const isKind = (text: string) => KINDS.has(wordsIn(text).join(' '));
const namesShop = (text: string) => namesIn(text).length > 0;

interface Words {
  description: string;
  memo?: string;
}

/** The words of a line with the shop in the description. The kind of payment stands in the memo then, so nothing is lost. */
export function shopFirst({ description, memo }: Words): Words {
  if (memo && isKind(description) && namesShop(memo)) return { description: memo, memo: description };
  return { description, ...(memo ? { memo } : {}) };
}

/**
 * The same line as a bank writes it into a single text, the kind of payment first: 'POS PURCHASE GREENLEAF MARKET'. Nothing
 * when the memo holds no kind of payment, or when the description has it too. This is for finding a line again.
 */
export function kindFirst({ description, memo }: Words): string | undefined {
  if (!memo || !isKind(memo) || isKind(description)) return undefined;
  return description.toUpperCase().startsWith(memo.toUpperCase()) ? undefined : `${memo} ${description}`;
}

/**
 * Whether two lines name somebody else. A bank can write a name longer, shorter or with something in front, so the first
 * word of one only has to be anywhere in the other. A line that names nobody can be any other.
 */
export function namesOther(one: Words, other: Words): boolean {
  const [these, those] = [one, other].map(({ description, memo = '' }) => namesIn(`${description} ${memo}`).map((word) => word.slice(0, 4))) as [string[], string[]];
  const [first, second] = [these[0], those[0]];
  return first !== undefined && second !== undefined && !those.includes(first) && !these.includes(second);
}
