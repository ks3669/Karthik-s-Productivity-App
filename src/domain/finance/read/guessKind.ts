import type { AccountKind, StatementLine } from '../types';
import { isCardBill } from './sign';

/** What a person can say about an account. 'other' only means that nobody has said anything yet. */
export type KnownKind = Exclude<AccountKind, 'other'>;

/** So much of a text is enough to see what kind of line it is. */
const LONGEST = 200;

/** Money that only an account gets. Shops send money back to cards as well, so a refund says nothing. */
const COMES_TO_ACCOUNT =
  /\b(?:PAYROLL|SALARY|DIRECT ?DEP(?:OSIT)?|DIR DEP|(?:CHECK|MOBILE|CASH|ATM|REMOTE|BRANCH|COUNTER|ELECTRONIC|ACH) DEPOSIT|DEPOSIT FROM|(?:TRANSFER|XFER|ZELLE|VENMO)\b.*\bFROM|INTEREST (?:PAID|EARNED|PAYMENT)|DIVIDEND|TAX REF(?:UND)?|TREAS 310|SSA)\b/;
/** Money that only an account sends: checks, cash, people, and the bills of cards. */
const LEAVES_ACCOUNT =
  /\b(?:ATM|(?:TRANSFER|XFER|ZELLE|VENMO)\b.*\bTO|OVERDRAFT|(?:MONTHLY|MAINTENANCE) (?:SERVICE |MAINTENANCE )*(?:FEE|CHARGE)|(?:PPD|WEB|CCD|TEL) ID|BILL ?PAY|BILLPMT|BILL PMT|(?:CARD|CRD)\b.*\b(?:AUTOPAY|E?PAYMENT|EPAY|PYMT|PMT)|(?:AUTOPAY|E?PAYMENT|EPAY|PYMT|PMT)\b.*\b(?:CARD|CRD))\b|^(?:CASHED )?(?:CHECK|CHK)(?: PAID)?\b[\s#\d]*$/;
/** The bill of a card that an account pays, in the words of the card, and the marks of money that went from bank to bank. */
const PAYS_CARD = new RegExp('\\b(?:AMERICAN EXPRESS|AMEX|DISCOVER|CAPITAL ONE|BARCLAY\\w*|SYNCHRONY|SYNCB|COMENITY|CBNA|BREAD FINANCIAL|CREDIT ONE|BILT ?CARD|WF|WELLS FARGO|' +
  'BK OF AMER|CARDMEMBER SE?RV|CC|CREDIT CARD)\\b.*\\b(?:E?-?PAYMENT|E?PAY|PMT|(?:CC)?PYMT|CRCARDPMT|AUTO ?PAY)\\b|\\bCRCARDPMT\\b|\\b(?:INDN|CO ID|DES):');
/** No card pays a loan, and none sends money away. */
const NEVER_ON_CARD = /\b(?:MORTGAGE|MTG|LOAN|LENDING|AUTO FINANCE)\b.*\b(?:PAYMENT|PMT|PYMT|PAY)\b|(?<!\bBALANCE )\b(?:TRANSFER|TRNSFR|XFER)\b/;
/** A purchase with the card of an account. A credit card only writes the shop, because all its lines are purchases. */
const BOUGHT_FROM_ACCOUNT = /\b(?:DEBIT CARD|CHECK ?CARD|CARD PURCHASE|DBT CRD|DEBIT PURCHASE|POS (?:DEB(?:IT)?|PUR(?:CHASE)?)|PURCHASE AUTHORI[ZS]ED|VISA DDA)\b/;
/** The bill of a card that was paid, as the card writes it. Apple calls it a deposit. */
const BILL_ARRIVED = /\bPAYMENT\b.*\bTHANK ?YOU\b|^ACH DEPOSIT INTERNET TRANSFER\b/;
/** What only a card takes. */
const COSTS_ON_CARD = /\bINTEREST CHARGED?\b|\bPURCHASE INTEREST\b|\bCASH ADVANCE\b|\bANNUAL (?:MEMBERSHIP )?FEE\b|\bMEMBERSHIP FEE\b|\bBALANCE TRANSFER FEE\b/;
/** Every line of a savings account is one of these, and none of them is a purchase, a salary or a bill. */
const SAVED = /^(?!.*\b(?:PURCHASE|POS|CARD|CHECK|PAYROLL|SALARY|DIRECT ?DEP(?:OSIT)?|BILL ?PAY)\b).*\b(?:INTEREST|DIVIDEND|TRANSFER|XFER|DEPOSIT|WITHDRAWAL|ROUND UP|KEEP THE CHANGE)\b/;
/** A card writes its bank in front of a paid bill: 'CAPITAL ONE MOBILE PYMT'. */
const BANKS = /\b(?:CAPITAL ONE|CHASE|CITI(?:BANK|CARDS?)?|DISCOVER|AMERICAN EXPRESS|AMEX|BANK OF AMERICA|WELLS FARGO|US BANK|BARCLAYS?|SYNCHRONY|APPLE)\b/g;

/** With fewer lines than this, purchases alone do not tell a card from an account. */
const ENOUGH = 3;

/**
 * Whether lines are from a bank account or a credit card, for a file that does not say it. No model: it only counts lines
 * that one of the two never has. Somebody sees the answer and can change it, but every number that stands on the page
 * afterwards depends on it. In doubt it is a bank account: a card that is taken for one still shows all that was spent,
 * while an account that is taken for a card would lose what was earned.
 */
export function guessKind(lines: ReadonlyArray<Pick<StatementLine, 'amount' | 'description' | 'memo'>>): KnownKind {
  let [card, account, otherIn, saved] = [0, 0, 0, 0];
  for (const { amount, description, memo = '' } of lines) {
    const words = `${description.slice(0, LONGEST)} ${memo.slice(0, LONGEST)}`.toUpperCase().trim();
    if (SAVED.test(words)) saved += 1;
    if (amount > 0) {
      // the bill of a card arrives on the card, and no bank thanks for money that arrives on an account
      if (isCardBill(words.replace(BANKS, ' ')) || BILL_ARRIVED.test(words)) card += 1;
      else if (COMES_TO_ACCOUNT.test(words)) account += 1;
      else otherIn += 1;
    } else if (COSTS_ON_CARD.test(words)) card += 1;
    else if ([LEAVES_ACCOUNT, PAYS_CARD, NEVER_ON_CARD, BOUGHT_FROM_ACCOUNT].some((one) => one.test(words))) account += 1;
  }
  if (lines.length && saved === lines.length) return 'savings';
  if (card || account) return card > account ? 'card' : 'checking';
  // only purchases, and hardly anything that came back
  return lines.length >= ENOUGH && otherIn <= lines.length / 5 ? 'card' : 'checking';
}
