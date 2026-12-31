import type { Category, Cents, Guess } from '../../../domain/finance/types';
import { key } from './text';

/**
 * Lines the bank writes itself, like 'MONTHLY SERVICE FEE'. No shop stands in them, and what they are is certain, so
 * no model is asked. Only whole phrases count: a line with anything else in it is left to the models.
 */
interface BankLine {
  /** What it is, or nothing for a line that says nothing, like 'CHECK 1023' or 'DEPOSIT'. */
  is?: Category;
  /** Only when money came in: 'INTEREST PAYMENT' that takes money is something else. */
  onlyIn?: boolean;
  /** Read in the spelling of `key`: capital letters, and no signs but the gaps between words. */
  phrases: RegExp;
}

const MONTH = '(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*';
/** What a bank adds behind its phrase: a day, a month, a number, the last digits of an account. */
const TAIL = `(?: (?:\\d+|ON|OF|FOR|REF|ACCT|ACCOUNT|CARD|ENDING|IN|PERIOD|PAYMENT|DUE|PAST|ACTIVITY|${MONTH}))*$`;

const whole = (...phrases: string[]): RegExp => new RegExp(`^(?:${phrases.join('|')})${TAIL}`);
const begins = (...phrases: string[]): RegExp => new RegExp(`^(?:${phrases.join('|')})\\b(?!.* FEE\\b)`);

const BANK_LINES: BankLine[] = [
  {
    is: 'Fees & Interest',
    phrases: whole(
      '(?:FEE |CHARGE )?MONTHLY (?:SERVICE|MAINTENANCE|ACCOUNT) (?:FEE|CHARGE)', '(?:FEE |CHARGE )?SERVICE CHARGE',
      '(?:FEE |CHARGE )?(?:ACCOUNT MAINTENANCE|PAPER STATEMENT|STOP PAYMENT|MINIMUM BALANCE|DORMANT ACCOUNT|ACCOUNT ANALYSIS) FEE',
      '(?:FEE |CHARGE )?(?:RETURNED (?:DEPOSITED )?ITEM|NSF|INSUFFICIENT FUNDS|EXCESS TRANSACTION|CASHIERS CHECK|COUNTER CHECK|CARD REPLACEMENT|MONEY ORDER) FEE',
      '(?:FEE |CHARGE )?(?:EXTENDED )?(?:OVERDRAFT|OD) (?:(?:ITEM |PAID |PROTECTION TRANSFER )?FEE|CHARGE|INTEREST)',
      '(?:FEE |CHARGE )?(?:NON [A-Z\\d ]{2,45} |OUT OF NETWORK |INTL |FOREIGN )?ATM (?:(?:WITHDRAWAL |BALANCE INQUIRY )?FEE|SURCHARGE|SERVICE CHARGE)(?: WITH)?',
      '(?:FEE |CHARGE )?LATE (?:PAYMENT )?(?:FEE|CHARGE)', '(?:FEE |CHARGE )?PAST DUE FEE',
      '(?:FEE |CHARGE )?(?:FOREIGN|INTL|INTERNATIONAL) (?:TRANSACTION|TRANS|EXCHANGE|SERVICE) FEE', '(?:FEE |CHARGE )?CURRENCY CONVERSION FEE',
      '(?:FEE |CHARGE )?(?:PURCHASE )?INTEREST CHARGED?(?: ON)?(?: PURCHASES| CASH ADVANCES| BALANCE TRANSFERS)?',
      '(?:FEE |CHARGE )?(?:PERIODIC )?FINANCE CHARGE', '(?:FEE |CHARGE )?CASH ADVANCE (?:FEE|INTEREST)', '(?:FEE |CHARGE )?BALANCE TRANSFER FEE',
      '(?:FEE |CHARGE )?(?:CARD ANNUAL|ANNUAL|ANNUAL CARD|ANNUAL MEMBERSHIP|RENEWAL MEMBERSHIP) FEE',
      '(?:FEE |CHARGE )?(?:(?:ONLINE|DOMESTIC|INTL|INTERNATIONAL|INCOMING|OUTGOING) )*WIRE (?:TRANSFER )?FEE'
    )
  },
  {
    is: 'Cash & ATM',
    phrases: begins(
      '(?:NON [A-Z\\d ]{2,45} |CARDTRONICS |ALLPOINT )?ATM (?:CASH |CHECK )?(?:WITHDRAWAL|WITHDRAW|WITHDRWL|WD|W D|DEPOSIT)',
      'BKOFAMERICA ATM [\\d ]*(?:WITHDRWL|DEPOSIT)', '(?:CASH )?WITHDRAWAL AT ATM', 'DEPOSIT MADE AT ATM', 'EATM DEPOSIT', 'CASH WITHDRAWAL'
    )
  },
  {
    is: 'Transfer',
    phrases: begins(
      '(?:(?:ONLINE|ONLINE BANKING|INTERNET|MOBILE|AUTOMATIC|FUNDS|RECURRING|OVERDRAFT PROTECTION) )?(?:TRANSFER|XFER) (?:TO|FROM) (?:SAV|SAVINGS|CHK|CHECKING|MMA|DDA|SHARE|ACCT|X{4,}\\d*)',
      'KEEP THE CHANGE TRANSFER', 'SAVE AS YOU GO TRANSFER', '(?:INCOMING|OUTGOING) WIRE', 'FEDWIRE (?:CREDIT|DEBIT)', 'WIRE TYPE WIRE',
      '(?:(?:ONLINE|DOMESTIC|INTL|INTERNATIONAL) )*WIRE (?:TRANSFER|OUT|IN)', 'WT FED \\d+', 'ONLINE TRANSFER REF \\w+ (?:TO|FROM)'
    )
  },
  {
    is: 'Transfer',
    phrases: whole(
      '(?:ACCOUNT|INTERNAL|ROUND UP) TRANSFER', 'TRANSFER (?:DEBIT|CREDIT)', 'BOOK TRANSFER (?:DEBIT|CREDIT)',
      '(?:(?:AUTOMATIC|AUTOPAY|ONLINE|INTERNET|MOBILE|ELECTRONIC|E) )*(?:PAYMENT|PMT)(?: RECEIVED)? THANK YOU(?: MOBILE| WEB| ATLANTA GA)?',
      'DIRECTPAY FULL BALANCE', 'CARDMEMBER PAYMENT', 'CREDIT CARD PAYMENT', 'PAYMENT TO (?:CREDIT CARD|CHASE CARD ENDING IN)',
      'ONLINE BANKING PAYMENT TO CRD \\d+(?: CONFIRMATION)?', 'CAPITAL ONE AUTOPAY PYMT', 'CITI CARD ONLINE PAYMENT'
    )
  },
  {
    is: 'Income',
    onlyIn: true,
    phrases: whole(
      '(?:MONTHLY |SAVINGS |CREDIT |IOD )?INTEREST(?: PAYMENT| EARNED| PAID| CREDIT)?', 'INT EARNED',
      '(?:SHARE |DEPOSIT |ORDINARY |QUALIFIED )?DIVIDEND(?: CREDIT| RECEIVED| EARNED)?',
      'CASH ?BACK (?:REWARD|REDEMPTION|BONUS)(?: REDEMPTION)?', 'CASH REWARDS CREDIT', 'REWARDS? REDEMPTION(?: CREDIT)?',
      'STATEMENT CREDIT REWARDS', 'REWARDS STATEMENT CREDIT', 'POINTS REDEMPTION CREDIT'
    )
  },
  {
    // The bank wrote it, but nobody can tell what for.
    phrases: whole(
      '(?:CASHED |SUBSTITUTE |INCLEARING )?CHECK(?: NO| PAID)? \\d+', 'DRAFT \\d+',
      '(?:MOBILE (?:CHECK )?|REMOTE ONLINE |BRANCH |TELLER |CUSTOMER |COUNTER )?DEPOSIT(?: ID NUMBER)?', 'COUNTER CREDIT',
      'WITHDRAWAL', '(?:MISC|MISCELLANEOUS) (?:DEBIT|CREDIT)', '(?:DEBIT |CREDIT )?ADJUSTMENT', '(?:CREDIT|DEBIT) MEMO', 'DEBIT', 'CREDIT',
      'REVERSAL', 'PROVISIONAL CREDIT', 'RETURNED ITEM'
    )
  },
  { phrases: begins('EDEPOSIT IN BRANCH') }
];

/** The guess for a line of the bank: its category, or an empty one for a line that says nothing. Otherwise not one of its lines. */
export function bankLine(description: string, amount: Cents): Guess | null {
  const text = key(description);
  const found = BANK_LINES.find(({ phrases, onlyIn }) => (!onlyIn || amount > 0) && phrases.test(text));
  if (!found) return null;
  return found.is ? { category: found.is, categoryBy: 'rule' } : {};
}
