import type { Named } from './lineName';

/** Banks whose name can stand in a line they write themselves: 'NON-CHASE ATM FEE'. */
const BANK_NAMES = 'CHASE|WELLS|FARGO|WF|BANK|OF|AMERICA|BKOFAMERICA|CITIBANK|CITI|US|PNC|TD|TRUIST|REGIONS|FIFTH|THIRD|KEYBANK|' +
  'HUNTINGTON|M&T|CITIZENS|ALLY|NAVY|FEDERAL|USAA|CAPITAL|ONE|DISCOVER|AMEX|CARDTRONICS|ALLPOINT|MONEYPASS';
/** Without the little words, which are in lines of every bank. */
const BANK_WORDS = new Set(BANK_NAMES.split('|').filter(word => word !== 'OF' && word !== 'US' && word !== 'BANK' && word !== 'ONE'));

/** Every word a bank needs for its own lines. A line with any other word in it names somebody. */
const OWN_WORDS = new Set((BANK_NAMES + '|' +
  'MONTHLY|SERVICE|FEE|FEES|MAINTENANCE|CHARGE|CHARGED|CHARGES|ACCOUNT|ACCT|PAPER|STATEMENT|STOP|PAYMENT|MINIMUM|BALANCE|RETURNED|ITEM|' +
  'NSF|INSUFFICIENT|FUNDS|DORMANT|CASHIERS|CHECK|CHECKS|COUNTER|DEPOSITED|ANALYSIS|EXCESS|TRANSACTION|CARD|REPLACEMENT|MONEY|ORDER|' +
  'OVERDRAFT|FOR|ACTIVITY|OD|PROTECTION|TRANSFER|TRANSFERS|EXTENDED|PAID|NON|ATM|WITH|OUT|NETWORK|SURCHARGE|INTL|WITHDRAWAL|INQUIRY|' +
  'FOREIGN|LATE|PAST|DUE|TRANS|EXCHANGE|CURRENCY|CONVERSION|INTERNATIONAL|INTEREST|ON|PURCHASE|PURCHASES|CASH|ADVANCE|ADVANCES|' +
  'FINANCE|PERIODIC|ANNUAL|MEMBERSHIP|RENEWAL|WIRE|DOMESTIC|INCOMING|OUTGOING|ONLINE|DEPOSIT|EDEPOSIT|EATM|MADE|AT|MOBILE|REMOTE|' +
  'CREDIT|DEBIT|ID|NUMBER|BRANCH|TELLER|CUSTOMER|POS|MISC|MISCELLANEOUS|ELECTRONIC|ACH|ADJUSTMENT|MEMO|BILL|REVERSAL|PROVISIONAL|' +
  'MERCHANT|TERMINAL|EFT|PREAUTHORIZED|INTERNET|THANK|YOU|WEB|AUTOMATIC|AUTOPAY|PAY|RECEIVED|PYMT|PMT|DIRECTPAY|FULL|FROM|TO|' +
  'CHK|CONF|ENDING|IN|CRD|EPAY|EPAYMENT|E|CARDMEMBER|CHECKING|SAVINGS|SAV|MMA|DDA|SHARE|XFER|INTERNAL|KEEP|THE|ROUND|UP|SAVE|AS|' +
  'GO|IOD|INT|EARNED|DIVIDEND|DIVIDENDS|ORDINARY|QUALIFIED|BACK|REWARD|REWARDS|CASHBACK|BONUS|REDEMPTION|POINTS|REFERRAL|NEW|' +
  'INVESTMENT|BOOK|BANKING|PLATINUM|REF|VISA|MASTERCARD|CONFIRMATION|PERIOD|DRAFT|CASHED|SUBSTITUTE|INCLEARING|NO|BUSINESS|EVERYDAY'
).split('|'));

/** What kind of own line it is. The first one that fits counts. `nobody` marks lines where every single one is something else. */
const KINDS: ReadonlyArray<readonly [RegExp, string, Named['kind']]> = [
  [/\bATM\b.*\b(?:FEE|FEES|SURCHARGE|CHARGE)\b/, 'ATM FEE', 'bank'],
  [/\bWIRE\b.*\bFEE\b/, 'WIRE FEE', 'bank'],
  [/\b(?:FOREIGN|INTL|INTERNATIONAL|CURRENCY)\b.*\bFEE\b/, 'FOREIGN TRANSACTION FEE', 'bank'],
  [/\bINTEREST CHARGE|\bFINANCE CHARGE|\bPURCHASE INTEREST|\bCASH ADVANCE|\bOVERDRAFT INTEREST|\bBALANCE TRANSFER FEE/, 'INTEREST CHARGE', 'bank'],
  [/\b(?:OVERDRAFT|OD|NSF|INSUFFICIENT|RETURNED)\b.*\b(?:FEE|CHARGE)\b/, 'OVERDRAFT FEE', 'bank'],
  [/\b(?:LATE|PAST DUE)\b.*\b(?:FEE|CHARGE)\b/, 'LATE FEE', 'bank'],
  [/\b(?:ANNUAL|RENEWAL)\b.*\bFEE\b/, 'ANNUAL FEE', 'bank'],
  [/\b(?:FEE|FEES|CHARGE)\b/, 'FEE', 'bank'],
  [/\bWIRE\b|\bBOOK TRANSFER\b/, 'WIRE', 'nobody'],
  [/\b(?:REWARDS?|CASHBACK|REDEMPTION|BONUS)\b/, 'REWARDS', 'bank'],
  [/\bDIVIDENDS?\b/, 'DIVIDEND', 'bank'],
  [/\b(?:INTEREST|INT EARNED)\b/, 'INTEREST PAID', 'bank'],
  [/\b(?:E?ATM|CASH)\b.*\bDEPOSIT\b|\bDEPOSIT\b.*\bATM\b/, 'ATM DEPOSIT', 'bank'],
  [/\b(?:ATM|CASH)\b/, 'ATM WITHDRAWAL', 'bank'],
  [/\b(?:TRANSFER|TRANSFERS|XFER)\b/, 'OWN TRANSFER', 'bank'],
  [/\bTHANK YOU\b|\b(?:CARD|CRD|CARDMEMBER)\b.*\b(?:PAYMENT|EPAY|EPAYMENT|AUTOPAY|PYMT|PMT)\b|\bPAYMENT\b.*\b(?:CARD|CRD|CHK|CHECKING|RECEIVED)\b|^(?:ACH |ELECTRONIC |AUTOMATIC )?(?:E )?PAYMENT(?: RECEIVED)?$|\bAUTOPAY\b|\bDIRECTPAY\b/, 'CARD PAYMENT', 'bank'],
  [/\bE?DEPOSIT\b|\bCOUNTER CREDIT\b/, 'DEPOSIT', 'nobody']
];

const WIRE = /^(?:(?:INCOMING|OUTGOING|DOMESTIC|INTL|INTERNATIONAL|ONLINE)\s+)*WIRE\s+(?:TRANSFER|TYPE|OUT|IN)\b|^(?:INCOMING|OUTGOING) WIRE\b|^FEDWIRE\b|^WT FED|^BOOK TRANSFER\b/;
const OWN_TRANSFER = /^(?:(?:ONLINE|BANKING|INTERNET|MOBILE|RECURRING|AUTOMATIC|AUTO|FUNDS|INTERNAL|ACCOUNT|SCHEDULED|OVERDRAFT|PROTECTION|MONEY)\s+)*(?:TRANSFER|XFER)\b.*(?:\b(?:SAV|SAVINGS|CHK|CHECKING|MMA|DDA|SHARE|ACCT|ACCOUNT)\b|X{4,}|\.{3})|^KEEP THE CHANGE\b|^ROUND UP\b|^SAVE AS YOU GO\b/;
const ATM_LINE = /^(?:(?:NON-)?[A-Z&]+\s+){0,3}E?ATM\b(?!\s*\*)|\bATM (?:WITHDRAWAL|FEE)\b|^CASH WITHDRAWAL\b/;
const BRANCH_DEPOSIT = /^EDEPOSIT\b|^(?:COUNTER |BRANCH |TELLER |REMOTE ONLINE |MOBILE )?(?:CHECK )?DEPOSIT (?:MADE|ID)\b/;
const CHECK_LINE = /^(?:CASHED |SUBSTITUTE |INCLEARING )?(?:CHECK|CHK|DRAFT)(?: PAID)?(?: NO\.?)?\s*#?\s*(\d+)?(?:\s+\d+)?$/;

/** Numbers go, but a name with a number in it stays: ROUND1. */
function onlyNumber(word: string): string {
  const inside = word.replace(/[^A-Z]/g, '');
  return inside.length < 3 || /^X+$/.test(inside) || OWN_WORDS.has(inside) ? ' ' : ` ${inside} `;
}

/** What is left when numbers, days and references are gone from a line of the bank. */
function ownWords(line: string): string[] {
  return line
    .replace(/^(?:FEE|CHARGE)\s*[:-]\s+/, '')
    .replace(/\bFOR (?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\b/g, ' ')
    .replace(/\b(?:PERIOD ENDING|REF|ACCT|CONF)\s*#?\s*[\dX/-]+/g, ' ')
    .replace(/\S*\d\S*/g, onlyNumber)
    .replace(/[^A-Z&]+/g, ' ')
    .trim().split(' ').filter(word => word && !/^X+$/.test(word));
}

/** A line that the bank wrote about itself: a fee, interest, cash, a check, money moved between own accounts. */
export function bankLine(line: string): Named | null {
  const check = CHECK_LINE.exec(line);
  // every check pays somebody else, so its number belongs to the key
  if (check) return { kind: 'nobody', name: ('CHECK ' + (check[1] ?? '').replace(/^0+(?=\d)/, '')).trim() };
  if (/^(?:PAYPAL|VENMO|ZELLE|CASH APP|APPLE CASH)\b/.test(line)) return null;
  const words = ownWords(line);
  const text = words.join(' ');
  if (words.length && words.every(word => OWN_WORDS.has(word))) {
    const kind = KINDS.find(([has]) => has.test(text));
    if (kind) return { kind: kind[2], name: kind[1] };
    return words.some(word => BANK_WORDS.has(word)) ? null : { kind: 'nobody', name: text };
  }
  if (WIRE.test(line)) return { kind: 'nobody', name: 'WIRE' };
  if (OWN_TRANSFER.test(line)) return { kind: 'bank', name: 'OWN TRANSFER' };
  if (/^(?:QUALIFIED|ORDINARY) DIVIDEND\b/.test(line)) return { kind: 'bank', name: 'DIVIDEND' };
  if (/\bPAYMENT\b.*\bTHANK YOU\b/.test(line)) return { kind: 'bank', name: 'CARD PAYMENT' };
  if (ATM_LINE.test(line)) return { kind: 'bank', name: /DEPOSIT/.test(line) ? 'ATM DEPOSIT' : /\bFEE\b/.test(line) ? 'ATM FEE' : 'ATM WITHDRAWAL' };
  if (BRANCH_DEPOSIT.test(line)) return { kind: 'nobody', name: 'DEPOSIT' };
  return null;
}
