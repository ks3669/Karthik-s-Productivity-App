import type { AccountKind, FileAccount, FileProblem, StatementFile, StatementLine } from '../types';
import { readStamp } from './day';
import { bankName } from './layouts';
import { checkOf, finish, formatOf, lastDigitsOf, memoText, MOST_LINES, oneLine, severalAccounts, TOO_LONG } from './lines';
import { below, readMoney } from './money';
import { shopFirst } from './shop';
import { wayOfType } from './sign';

/** One payment as the file has it: the names of its tags and what stands behind them. */
type Fields = Map<string, string>;

/** What a QFX file holds, before any of it is checked. */
interface Found {
  payments: Array<{ fields: Fields; row: number }>;
  accounts: Set<string>;
  kind?: AccountKind;
  bank: string;
  currency: string;
  /** Quicken put its own number into the file, so it is a QFX file. */
  quicken: boolean;
  investment: boolean;
}

const SIGNS: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Turns '&amp;' and '&#39;' back into signs, once. */
const plain = (text: string) =>
  text.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]{2,4}));/gi, (all: string, number?: string, hex?: string, name?: string) => {
    if (name) return SIGNS[name.toLowerCase()] ?? all;
    const code = number ? Number(number) : parseInt(hex ?? '', 16);
    return code >= 32 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : ' ';
  });

/**
 * Walks through the tags once, from the first to the last. The old form of these files never closes a tag that holds a
 * text and the newer one does. Both work, because a text ends where the next tag begins. `</NAME>` comes as '/NAME'.
 */
function eachTag(text: string, see: (tag: string, value: string, at: number) => void) {
  let at = text.indexOf('<');
  while (at >= 0) {
    if (text.startsWith('<!--', at)) {
      const end = text.indexOf('-->', at);
      if (end < 0) return;
      at = text.indexOf('<', end);
      continue;
    }
    const close = text.indexOf('>', at);
    if (close < 0) return;
    const tag = text.slice(at + 1, Math.min(close, at + 60)).trim().toUpperCase();
    let next = text.indexOf('<', close);
    let value: string;
    if (text.startsWith('<![CDATA[', close + 1)) {
      const end = text.indexOf(']]>', close);
      if (end < 0) return;
      value = text.slice(close + 10, end);
      next = text.indexOf('<', end);
    } else {
      value = plain(text.slice(close + 1, next < 0 ? undefined : next));
    }
    see(tag, value.trim(), at);
    at = next;
  }
}

const KINDS: Readonly<Record<string, AccountKind>> = { CHECKING: 'checking', SAVINGS: 'savings', MONEYMRKT: 'savings', CREDITLINE: 'other', CD: 'other' };

/** Collects the payments and what the file says about the account. */
function collect(text: string): Found {
  const found: Found = { payments: [], accounts: new Set(), bank: '', currency: '', quicken: false, investment: false };
  let fields: Fields | undefined;
  let account = '';
  let inAccount = false;
  // the row is counted along the way, so a long file is not counted from its start for each payment
  let row = 1;
  let lineEnd = text.indexOf('\n');
  const rowAt = (at: number) => {
    for (; lineEnd >= 0 && lineEnd < at; lineEnd = text.indexOf('\n', lineEnd + 1)) row += 1;
    return row;
  };
  const aboutFile: Readonly<Record<string, (value: string) => void>> = {
    ORG: (value) => { found.bank ||= oneLine(value).slice(0, 60); },
    CURDEF: (value) => { found.currency ||= value.toUpperCase().slice(0, 3); },
    'INTU.BID': () => { found.quicken = true; },
    INVSTMTRS: () => { found.investment = true; },
    BANKACCTFROM: () => { inAccount = true; },
    CCACCTFROM: () => { inAccount = true; found.kind ??= 'card'; },
    '/BANKACCTFROM': () => { inAccount = false; },
    '/CCACCTFROM': () => { inAccount = false; },
    ACCTID: (value) => { if (inAccount) account = value; },
    ACCTTYPE: (value) => { if (inAccount && Object.hasOwn(KINDS, value.toUpperCase())) found.kind ??= KINDS[value.toUpperCase()]; }
  };
  eachTag(text, (tag, value, at) => {
    if (tag === 'STMTTRN') {
      if (found.payments.length > MOST_LINES) return;
      fields = new Map();
      inAccount = false;
      found.payments.push({ fields, row: rowAt(at) });
      found.accounts.add(account);
    } else if (tag === '/STMTTRN' || tag === '/BANKTRANLIST') {
      fields = undefined;
    } else if (fields) {
      if (value && !fields.has(tag)) fields.set(tag, value);
    } else if (Object.hasOwn(aboutFile, tag)) {
      aboutFile[tag]?.(value);
    }
  });
  return found;
}

/** Which sign most debits and most credits of a file have. 0 when it has none of them. */
interface Usual {
  out: number;
  in: number;
}

function usualSigns(payments: Found['payments']): Usual {
  const usual: Usual = { out: 0, in: 0 };
  for (const { fields } of payments) {
    const way = wayOfType(fields.get('TRNTYPE') ?? '');
    if (way) usual[way] += Math.sign(readMoney(fields.get('TRNAMT') ?? '')?.cents ?? 0);
  }
  return usual;
}

/**
 * The amount of one payment, or in simple words why there is none. By the rules of the format money out has a minus, on
 * cards too, and most files follow them. Where the debits have none, the words DEBIT and CREDIT count, but only when the
 * file does it more than once and in the same way.
 */
function amountOf(fields: Fields, usual: Usual): number | string {
  const written = fields.get('TRNAMT') ?? '';
  const cents = readMoney(written)?.cents;
  if (cents === undefined) return written ? `"${oneLine(written).slice(0, 30)}" is not an amount.` : 'This payment has no amount.';
  if (cents === 0) return 'The amount is zero.';
  if (usual.out < 0 || (usual.out === 0 && usual.in >= 0)) return cents;
  const way = wayOfType(fields.get('TRNTYPE') ?? '');
  const isSure = way && Math.sign(cents) === Math.sign(usual[way]) && Math.abs(usual.out) + Math.abs(usual.in) > 1;
  if (!isSure) return 'The file does not show if this is money in or money out.';
  return way === 'out' ? below(cents) : Math.abs(cents);
}

/** One payment as a line, or in simple words why it is none. */
function lineOf(fields: Fields, usual: Usual): StatementLine | string {
  const day = readStamp(fields.get('DTPOSTED') ?? fields.get('DTUSER') ?? '');
  if ('why' in day) return day.why.replace('This row', 'This payment');
  const amount = amountOf(fields, usual);
  if (typeof amount === 'string') return amount;
  const [name, type, check, bankId] =
    ['NAME', 'TRNTYPE', 'CHECKNUM', 'FITID'].map((tag) => oneLine(fields.get(tag) ?? '')) as [string, string, string, string];
  const more = memoText(fields.get('MEMO') ?? '');
  const checkNumber = checkOf(check);
  return {
    date: day.day,
    ...shopFirst({ description: name || more || type || 'No description', memo: name && more.toLowerCase() !== name.toLowerCase() ? more : undefined }),
    amount,
    ...(checkNumber ? { checkNumber } : {}),
    ...(bankId ? { bankId: bankId.slice(0, 255) } : {})
  };
}

/**
 * The bank's number of a line is only good when each line has its own. Some banks give the same one to different
 * payments, and then all but the first would get lost. Those numbers are taken away.
 */
function withoutSharedIds(lines: readonly StatementLine[]): StatementLine[] {
  const seen = new Map<string, string>();
  const shared = new Set<string>();
  for (const { bankId, date, amount, description, memo } of lines) {
    if (!bankId) continue;
    // some banks make the number of the day and the amount, and then two shops have the same one
    const what = `${date} ${amount} ${description} ${memo}`;
    if ((seen.get(bankId) ?? what) !== what) shared.add(bankId);
    seen.set(bankId, what);
  }
  return lines.map((line) => {
    if (!line.bankId || !shared.has(line.bankId)) return line;
    const { bankId: _, ...rest } = line;
    return rest;
  });
}

export const isOfx = (text: string) => /^\s*(?:OFXHEADER|<\?OFX)/i.test(text.slice(0, 200)) || /<OFX>/i.test(text.slice(0, 5_000));

/** Reads a QFX or OFX file, the old form and the newer one. */
export function readOfx(text: string, fileName: string): StatementFile | FileProblem {
  const { payments, accounts, kind, bank, currency, quicken, investment } = collect(text);
  if (payments.length > MOST_LINES) return { problem: TOO_LONG };
  if (!payments.length && investment) {
    return { problem: 'This is the file of an investment account. Finance reads the statements of bank accounts and cards.' };
  }
  if (accounts.size > 1) {
    return { problem: severalAccounts(accounts.size) };
  }
  if (currency && currency !== 'USD') {
    return { problem: `The amounts in this file are in ${oneLine(currency)}. Finance only counts US dollars.` };
  }
  const usual = usualSigns(payments);
  const skipped: StatementFile['skipped'] = [];
  const lines: StatementLine[] = [];
  for (const { fields, row } of payments) {
    const line = lineOf(fields, usual);
    if (typeof line === 'string') skipped.push({ row, why: line });
    else lines.push(line);
  }
  const [number = ''] = accounts;
  const lastDigits = lastDigitsOf(number);
  const account: FileAccount = { ...(bank ? { bank: bankName(bank) } : {}), ...(kind ? { kind } : {}), ...(lastDigits ? { lastDigits } : {}) };
  const written = quicken || /\.qfx$/i.test(fileName) ? 'QFX' : 'OFX';
  return finish(formatOf(account, written), account, withoutSharedIds(lines), skipped);
}
