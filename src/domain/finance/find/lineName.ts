import { bankLine } from './bankLines';
import { personLine } from './people';
import {
  BANKS, BANK_SIDES, CITIES, CITY_ENDS, COMPANY_ENDS, NUMBER_NAMES, PAY_PAIRS, PAY_WORDS, PURPOSES, PURPOSE_PAIRS, READERS,
  SPELLINGS, STATES, UMBRELLAS
} from './words';

/**
 * Who a line of a statement names. `company` is a shop or any other company, `person` somebody who got or sent money,
 * `bank` the bank itself (a fee, interest), and `nobody` a line that tells nothing, like 'DEPOSIT' or 'CHECK 722'.
 */
export interface Named {
  kind: 'company' | 'person' | 'bank' | 'nobody';
  /** In capitals, without what the bank put around it. */
  name: string;
}

/** The words a payment begins with. All kinds of payment in the list of `read/shop.ts` have to be gone after this. */
const FRONT = new RegExp('^(?:' + [
  'POINT OF SALE(?: (?:DEBIT|WITHDRAWAL|PURCHASE|DEPOSIT|CREDIT))?', '(?:VISA|MC|VSA|DBT) (?:DDA )?(?:PURCHASE|PUR|PMT|DEBIT)(?: \\(?NON[ -]PIN\\)?)?',
  'DEBIT PURCHASE RET -?VISA', 'CHECK ?CARD', 'UNASSIGNED',
  '(?:DIGITAL|DEBIT|CREDIT|VIRTUAL|CONTACTLESS|RECURRING|ATM)? ?(?:DEBIT )?CARD (?:PURCHASE|PAYMENT|RETURN|REFUND)', 'DIRECT (?:DEPOSIT|DEP|DEBIT)',
  'PAYROLL (?:DEPOSIT|DEP|PAYMENT|FROM)', '(?:EXTERNAL|ELECTRONIC|MOBILE) (?:WITHDRAWAL|DEPOSIT|DEBIT|CREDIT|PAYMENT|PMT)', '(?:WEB|PHONE) AUTHORIZED PMT',
  'ONLINE BILL (?:PAYMENT|PAY)', 'ONLINE (?:BANKING )?PAYMENT', 'BILL ?PAY(?:MENT)?', 'MERCHANDISE (?:RETURN|CREDIT)', 'CREDIT VOUCHER',
  'PURCH(?:ASE)?', 'PAYMENT', 'RECURRING', 'WITHDRAWAL', 'DEPOSIT', 'ACH', 'POS', 'DEBIT', 'EFT', 'PREAUTHORIZED',
  'REFUND', 'RETURN', 'APLPAY', 'CHECK\\s*#?\\s*\\d+(?: PAYEE)?'
].join('|') + ')(?![A-Z])[\\s:-]*');
/** What stands between those words and the name: the card, the day, the time and numbers. */
const FILLER = new RegExp('^(?:' + [
  '\\d{1,2}/\\d{2}(?:/\\d{2,4})?', '\\d{2}-\\d{2}(?:-\\d{2,4})?', '\\d{1,2}:\\d{2} ?[AP]?M?', '#?\\d{4,}(?= +\\S)', 'POS\\d+', 'X{3,}\\d*',
  'L\\d{3}', '(?:TIME|DATE) ?(?=\\d)', '(?:VISA|MC|DEB|CARD|WITH PIN|AUTHORIZED ON|CREDIT(?! (?:KARMA|ONE|ACCEPTANCE|UNION|SESAME))|PMT|DEP|ELECTRONIC|TRANSACTION)(?![A-Z])', 'AP (?=\\d{6})',
  '(?:FROM|TO) ', '[-:]'
].join('|') + ')\\s*');
const READER_MARK = new RegExp(`^(?:${READERS})\\s?\\*\\s*(?=[^\\s*]*[A-Z])|^SP (?=[A-Z])|^DD (?=DOORDASH )`);

/** What stands behind the name. Taken away again and again until nothing of it is left. */
const TAILS: RegExp[] = [
  /\s+APPLE PAY ENDING IN \d{4}$/,
  /\s+S\d{12,} CARD \d{4}$/,
  /\s+DATE \d\d\/\d\d\/\d\d.*$/,
  /\s+CARD\s*#?\d{4}$/,
  /\s+(?:CONF(?:IRMATION)?|REF(?:ERENCE)?|INV(?:OICE)?|ACCT|TRN|TRACE|CKF)\s*[#:]*\s*[A-Z0-9]*\d[A-Z0-9]*$/,
  /\s+ON-?LINE(?: PMT)?(?: \S*\d\S*)?$/,
  /\s+\d{1,2}[/-]\d{2}(?:[/-]\d{2,4})?$/,
  /\s+(?:1-?)?\(?\d{3}\)?[-. ]\d{3}[-. ]?\d{4}$/,
  /\s+\d{3}-\d{4}$/,
  /\s+(?:PURCHASE )?(?:RETURN|REFUND|PURCHASE)$/,
  /\s+(?:HTTPS?|WWW)?\S*\.(?:COM|NET|ORG|IO|CO|TV|APP|GOV|EDU)(?:\/\S*)?$/,
  /\s*#\s*[A-Z]?\d*[A-Z]{0,2}$/,
  /\s+(?:STORE|STR|NO|UNIT|SHOP)\s?#?\d+$/,
  /\s+F\d{2,}$|F\d{4,}$/,
  /\s+(?=\S*[A-Z])(?=\S*\d\S*\d)[A-Z0-9-]{5,}$/,
  // a long code in the middle: nothing behind it belongs to the name
  /\s+(?=\d*[A-Z])(?=(?:[A-Z]*\d){3})[A-Z0-9]{8,}\s.*$/,
  /\s+-\s.*$/,
  /\s+USA$/,
  /\s*T-\d+$/,
  /\s+\d+$/,
  /(?<=[A-Z]{3})\d{5,}$/,
  /\s*[*:,;.-]+$/
];

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();
const letters = (text: string): string => text.replace(/[^A-Z]/g, '');

function withoutTails(text: string): string {
  let rest = text;
  // a real line is done after a few turns, a made-up one with a hundred marks behind each other is not
  for (let again = true, turn = 0; again && turn < 8; turn++) {
    again = false;
    for (const tail of TAILS) {
      const shorter = rest.replace(tail, '');
      if (shorter === rest || !/[A-Z]/.test(shorter) || NUMBER_NAMES.test(rest)) continue;
      rest = shorter;
      again = true;
    }
  }
  return rest;
}

/** Takes a city from the end of the words. A name like 'CITY OF AUSTIN' keeps it. */
function withoutCity(words: string[], glued: boolean): string[] | null {
  for (let count = Math.min(4, words.length); count > 0; count--) {
    const at = words.length - count;
    const city = words.slice(at).join('').replace(/[.']/g, '');
    if (CITIES.has(city)) return words[at - 1] === 'OF' ? words : words.slice(0, at);
  }
  const text = words.join(' ');
  const end = CITY_ENDS.find(name => (glued || name.length > 7) && text.endsWith(name) && text.length > name.length + 1);
  return end ? text.slice(0, -end.length).trim().split(' ') : null;
}

/** Takes city and state from the end: 'STARLITE LANES 0423 AUSTIN TX'. Null when the line does not end like that. */
function withoutPlace(text: string, glued: boolean): string | null {
  const words = text.replace(/\s+USA?$/, '').replace(/ ([A-Z]{2})US$/, ' $1').split(' ');
  const state = words.pop() ?? '';
  if (!STATES.has(state) || !words.length) return null;
  const last = words[words.length - 1] ?? '';
  // a phone number or a web address stands where the city would be
  if (/^\d{3}-\d{3}-\d{4}$|\.(?:COM|NET|ORG)$/.test(last)) return words.join(' ');
  while (words.length > 1 && /^[*\d-]+$/.test(words[words.length - 1] ?? '')) words.pop();
  const rest = withoutCity(words, glued);
  if (rest) return rest.join(' ');
  // a town that is not in the list still ends the name, if the number of the shop stands before it
  const number = words.findIndex((word, at) => at > 0 && /^(?:#\d+|\d{3,})$/.test(word));
  return (number > 0 ? words.slice(0, number) : words).join(' ');
}

const STREET = /^(.*?) \d{1,5} (?:[A-Z']+ ){1,3}(?:ST|AVE|BLVD|RD|DR|WAY|HWY|PKWY|LN|CT|PL|SQ|PIKE|TRL)\b.* \d{5}(?:-\d{4})? [A-Z]{2} USA$/;

/** The name in a card payment. Empty when the line names nobody. */
function cardName(line: string, asSent: string): string {
  const street = STREET.exec(line);
  if (street) return withoutTails(street[1] ?? '');
  const short = withoutTails(line);
  const glued = /^DEBIT PURCHASE (?:RET )?-VISA/.test(asSent);
  const place = withoutPlace(short, glued);
  if (place === null) return short;
  return withoutTails(place);
}

function withoutFront(text: string): string {
  let rest = text.replace(/^\d{4} (?=DEBIT CARD)/, '').replace(/^\d{1,2}\/\d{2}(?:\/\d{2,4})? /, '');
  let front = false;
  for (let turn = 0; turn < 12; turn++) {
    const shorter = rest.replace(FRONT, '');
    const next = shorter !== rest ? shorter : front ? rest.replace(FILLER, '') : rest;
    if (next === rest) break;
    front = true;
    rest = next;
  }
  return rest;
}

/** 'UBER *EATS' is Uber Eats, but the words behind most other stars are only a number or a kind of order. */
function aroundStar(text: string): string {
  const star = text.indexOf('*');
  if (star < 0) return text;
  const [before, behind] = [text.slice(0, star).trim(), clean(text.slice(star + 1).replace(/\*/g, ' '))];
  if (letters(before).length < 3) return behind || before;
  if (!UMBRELLAS.has(/^[A-Z]+/.exec(before)?.[0] ?? '')) return before.replace(/(\S) [A-Z]$/, '$1');
  return clean(before + ' ' + behind.split(' ').filter(word => !/\d/.test(word) && !/[./]/.test(word)).join(' '));
}

/** Takes words like 'BILL PAY' and 'AUTOPAY' from the end, and with a bank debit also what it was for. */
function withoutPurpose(text: string, debit: boolean): string {
  const words = text.split(' ');
  let bill = debit;
  while (words.length > 1) {
    const last = letters(words[words.length - 1] ?? '');
    const pair = letters(words[words.length - 2] ?? '') + ' ' + last;
    const gone = words.length > 2 && (PAY_PAIRS.has(pair) || PURPOSE_PAIRS.has(pair)) ? 2
      : !/[A-Z0-9]/.test(words[words.length - 1] ?? '') || PAY_WORDS.has(last) || (bill && PURPOSES.has(last)) ? 1 : 0;
    // 'PA WATER BILL': two letters of a state alone are no name
    if (!gone || (words.length - gone === 1 && STATES.has(words[0] ?? ''))) break;
    words.length -= gone;
    // 'LOAN PMT' and 'HOA PMT': what stands before the word is what it was for
    bill ||= /^(?:PMTS?|PYMTS?|DEP|DD)$/.test(last);
  }
  return words.join(' ');
}

/** With a bank, the card, the car and the house stay different payments. */
function bankSide(name: string, purpose: string): string {
  const bank = BANKS.has(letters(name)) ? name : '';
  if (!bank) return '';
  const side = BANK_SIDES.find(([says]) => says.test(purpose));
  if (side) return `${bank} ${side[1]}`;
  return withoutPurpose(`${bank} ${purpose}`, true) === bank ? bank : '';
}

interface Debit { name: string; purpose: string }

/** Lines where the bank says itself which part is the company: 'ORIG CO NAME:… CO ENTRY DESCR:…'. */
function markedDebit(line: string, asSent: string): Debit | null {
  const chase = /^ORIG CO NAME:(.*?)\s*ORIG ID:.*?CO ENTRY DESCR:(.*?)\s*SEC:/.exec(line);
  if (chase) return { name: chase[1] ?? '', purpose: chase[2] ?? '' };
  // step by step, because one expression for all of it tries every DES with every ID
  const des = line.indexOf(' DES:');
  const id = des < 0 ? -1 : line.indexOf(' ID:', des + 5);
  const behind = id < 0 ? null : /^(\S*).*?\bINDN:/.exec(line.slice(id + 4));
  if (behind) {
    const name = line.slice(0, des);
    return { name: name === 'PAYPAL' && behind[1] ? behind[1] : name, purpose: line.slice(des + 5, id) };
  }
  const typed = /^(?:WITHDRAWAL|DEPOSIT) ACH (.*?) TYPE: (.*?) ID: /.exec(line);
  if (typed) return { name: typed[1] ?? '', purpose: typed[2] ?? '' };
  const external = /^EXTERNAL (?:WITHDRAWAL|DEPOSIT) (.*) - (.*)$/.exec(line);
  if (external) return { name: external[1] ?? '', purpose: external[2] ?? '' };
  if (!/ (?:PPD|WEB|CCD|TEL) ID: \S+$/.test(line)) return null;
  // the columns are 16, 10 and 14 letters wide, as long as the file kept the spaces
  const kept = asSent.toUpperCase().trim();
  if (/\s{2}/.test(kept) || kept.charAt(16) === ' ') return { name: kept.slice(0, 16), purpose: kept.slice(17, 27) };
  return { name: line.replace(/(?: \S*\d\S*)? (?:PPD|WEB|CCD|TEL) ID: \S+$/, ''), purpose: '' };
}

const DEBIT_FRONT = /^(?:ACH|PAYROLL|WITHDRAWAL FROM|DEPOSIT FROM|DIRECT DEP|DIRECT DEBIT|EFT|PREAUTHORIZED|EXTERNAL|ELECTRONIC (?:WITHDRAWAL|DEPOSIT)|(?:WEB|PHONE) AUTHORIZED)/;
/** '… PAYMENT 260515 0289536 MALIK RICHARDSON': a day, a number and the name of the person who has the account. */
const DAY_NUMBER_WHO = /^(?!POS|VISA|CHECKCARD|PURCHASE|DEBIT|CARD)(.+?) (?:\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])|(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{2}) \S*\d\S*(?: [A-Z][A-Z' .,-]*)?$/;

/** 'SQ *' in front, or a shop number, a town and a state behind, stand only in card payments, whatever the bank calls the line. */
function isShop(text: string): boolean {
  if (READER_MARK.test(text)) return true;
  const place = text.replace(/\s+\d{1,2}\/\d{2}$/, '');
  return / (?:#|T-)?\d{3,} [A-Z .']+$/.test(place) && withoutPlace(place, false) !== null;
}

function debitLine(line: string, asSent: string): string | null {
  const marked = markedDebit(line, asSent);
  if (marked) {
    const name = withoutTails(withoutPurpose(clean(marked.name), false));
    return bankSide(name, marked.purpose) || name;
  }
  const dated = DAY_NUMBER_WHO.exec(line);
  if (!dated && !DEBIT_FRONT.test(line)) return null;
  const whole = dated ? dated[1] ?? '' : withoutFront(line);
  if (isShop(whole)) return null;
  const text = withoutTails(whole);
  const words = text.split(' ');
  for (let count = Math.min(3, words.length - 1); count > 0; count--) {
    const side = bankSide(words.slice(0, count).join(' '), words[count] ?? '');
    if (side) return side;
  }
  // 'ACCT 12345678 AUTOPAY': the number is at the end only now
  return withoutTails(withoutPurpose(text, true));
}

/** PayPal takes the money from the account and names the shop behind it. */
function paypalShop(line: string): string | null {
  const paid = /\bPAYPAL INST XFER\b\s*(.*)$/.exec(line);
  if (!paid) return null;
  const rest = (paid[1] ?? '').replace(/\s*WEB ID:.*$/, '');
  return /^\d{6} /.test(rest) ? rest.split(' ')[1] ?? '' : rest;
}

function companyName(line: string, asSent: string): string {
  const paypal = paypalShop(line);
  if (paypal !== null) return paypal;
  const debit = debitLine(line, asSent);
  if (debit !== null) return debit;
  const body = withoutFront(line).replace(READER_MARK, '').replace(READER_MARK, '').replace(/^DOORDASH (?=\S+ \S)/, '');
  return withoutTails(withoutPurpose(clean(aroundStar(cardName(body, line))), false));
}

const WALLETS = /^(?:VENMO|PAYPAL|CASH APP|APPLE CASH|ZELLE|GOOGLE PAY)(?: INC)?(?: (?:ECHECK|CASH OUT|CASHOUT|SENT MONEY|TRANSFER|INST XFER))?$/;

/**
 * No bank writes more about one payment than this. A made-up file can, and on thousands of letters some of the expressions
 * here need minutes, every time Finance is opened.
 */
export const LONGEST = 200;

/** Reads one line of a statement: who does it name? */
export function readName(whole: string): Named {
  const description = whole.slice(0, LONGEST);
  const line = clean(description.toUpperCase().replace(/[’`]/g, "'"));
  const known = bankLine(line) ?? personLine(line);
  if (known) return known;
  const name = SPELLINGS.reduce((text, [from, to]) => text.replace(from, to), clean(companyName(line, description)));
  if (!/[A-Z].*[A-Z0-9]/.test(name) || STATES.has(name)) return { kind: 'nobody', name: line.replace(/[^A-Z ]+/g, ' ').trim().split(/\s+/).slice(0, 3).join(' ') };
  // money through one of these, without a name: it can be somebody else every time
  if (WALLETS.test(name)) return { kind: 'nobody', name };
  return { kind: 'company', name };
}

/** The words of a name that count: no legal form, no THE, no web ending, and no lost apostrophe. */
export function nameWords(name: string): string[] {
  const words = name
    .replace(/'/g, '').replace(/\.(?=\w\b)/g, '').replace(/&/g, ' ').replace(/[^A-Z0-9]+/g, ' ')
    .replace(/ (?=S\b)/g, '').trim().split(' ')
    .filter(word => word !== 'AND');
  if (words[0] === 'THE' && words.length > 1) words.shift();
  const legal = words.findIndex((word, at) => at > 0 && /^(?:INC|LLC|LLP|LTD|CORP)$/.test(word));
  if (legal > 0) words.length = legal;
  while (words.length > 1 && COMPANY_ENDS.has(words[words.length - 1] ?? '')) words.pop();
  return words;
}
