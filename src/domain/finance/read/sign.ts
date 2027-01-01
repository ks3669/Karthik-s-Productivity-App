import type { AccountKind, Cents, FileProblem } from '../types';
import { fitsBalance } from './columns';
import type { SignRule } from './layouts';
import { below } from './money';

/** A line whose amount is read, but where it may still be open which way the money went. */
export interface OpenAmount {
  cents: Cents;
  /** True when the file itself said it: two columns, or CR and DR. */
  settled: boolean;
  /** What the file calls this kind of line: 'Sale', 'DEBIT', 'Payment'. */
  type: string;
  description: string;
  balance?: Cents;
}

type Way = 'in' | 'out';

const WAY_OF_TYPE = new Map<string, Way>([
  ...['debit', 'dr', 'db', 'd', 'sale', 'purchase', 'withdrawal', 'withdraw', 'fee', 'service charge', 'srvchg', 'check', 'atm', 'pos',
    'ach debit', 'debit card', 'card purchase', 'cash advance', 'directdebit', 'repeatpmt', 'cash', 'charge', 'interest charge', 'fees'
  ].map((name): [string, Way] => [name, 'out']),
  ...['credit', 'cr', 'c', 'deposit', 'dep', 'directdep', 'return', 'refund', 'ach credit', 'direct deposit', 'div', 'interest paid', 'interest earned'
  ].map((name): [string, Way] => [name, 'in'])
]);

/** What a type says about the way. 'Payment' says nothing here: from an account it goes out, on a card it comes in. */
export const wayOfType = (type: string): Way | undefined =>
  WAY_OF_TYPE.get(type.slice(0, 40).toLowerCase().replace(/[^a-z]+/g, ' ').trim());

/** Money that surely comes in, on an account and on a card. Looked for first: 'ATM FEE REFUND' comes in. 'DEPOSIT' alone can be a shop. */
const COMES_IN =
  /\b(?:PAYROLL|DIRECT ?DEP(?:OSIT)?|DIR DEP|SALARY|(?:CHECK|MOBILE|CASH|ATM|REMOTE|BRANCH|COUNTER|ELECTRONIC) DEPOSIT|DEPOSIT FROM|REFUND|REBATE|FEE (?:REVERSAL|REVERSED|WAIVED)|(?:TRANSFER|XFER|ZELLE) (?:PAYMENT )?FROM|PURCHASE RETURN|INTEREST (?:PAID|EARNED|PAYMENT)|PAYMENT RECEIVED|PAYMENT ?[-,]* ?THANK ?YOU)\b/;
/** Money that surely goes out. */
const GOES_OUT = /\b(?:PURCHASE|WITHDRAWAL|(?:TRANSFER|XFER|ZELLE) (?:PAYMENT )?TO|SERVICE (?:FEE|CHARGE)|LATE FEE|ANNUAL FEE|INTEREST CHARGED?|OVERDRAFT|ATM|CHECK ?#? ?\d+)\b/;
/** The words in the line of a paid card bill. */
const BILL = ['PAYMENT', 'PYMT', 'AUTOPAY', 'EPAYMENT', 'EPAY'];
const AROUND_BILL = new Set([...BILL, 'AUTO', 'AUTOMATIC', 'PAY', 'E', 'ELECTRONIC', 'ONLINE', 'MOBILE', 'INTERNET', 'WEB', 'BANK', 'CARD',
  'CREDIT', 'RECEIVED', 'THANK', 'YOU', 'THANKS', 'ID', 'CONF', 'REF', 'ENDING', 'IN', 'FROM', 'CHK', 'CHECKING', 'ACH', 'WEBSITE', 'APP', 'THE', 'BY']);

const wordsIn = (description: string) => description.slice(0, 200).toUpperCase().split(/[^A-Z]+/).filter(Boolean);

/**
 * Whether a line is the paid bill of this very card. There it names no company: 'ONLINE PAYMENT, THANK YOU'. A bill
 * that was paid from an account says to whom: 'ONLINE PAYMENT CITY POWER', and that one says nothing about signs.
 */
export function isCardBill(description: string): boolean {
  const words = wordsIn(description);
  return words.some((word) => BILL.includes(word)) && words.every((word) => AROUND_BILL.has(word));
}

const wayOfWords = (description: string): Way | undefined => {
  const words = description.slice(0, 200).toUpperCase();
  if (COMES_IN.test(words)) return 'in';
  return GOES_OUT.test(words) ? 'out' : undefined;
};

/** What the words of a file say about its signs. `unclear` means: they contradict each other. */
type Verdict = 'minus is out' | 'plus is out' | 'unclear' | undefined;

/** Weighs two counts. A few odd lines among many do not matter. */
function weigh(usual: number, turned: number): Verdict {
  if (!usual && !turned) return undefined;
  if (usual >= 4 * turned) return 'minus is out';
  return turned >= 4 * usual ? 'plus is out' : 'unclear';
}

/** How many lines there are whose words alone tell the way, and whose sign fits to them, or is the other way round. */
function countWords(lines: readonly OpenAmount[]): [usual: number, turned: number] {
  let [usual, turned] = [0, 0];
  for (const { cents, type, description } of lines) {
    const way = wayOfType(type) ?? wayOfWords(description);
    if (!way || !cents) continue;
    if ((way === 'out') === (cents < 0)) usual += 1;
    else turned += 1;
  }
  return [usual, turned];
}

const fromWords = (lines: readonly OpenAmount[]): Verdict => weigh(...countWords(lines));

/** The paid bill has the other sign than nearly all other lines: so this is the file of a card. */
function fromCardBill(lines: readonly OpenAmount[]): Verdict {
  let [minus, plus, billMinus, billPlus] = [0, 0, 0, 0];
  for (const { cents, description } of lines) {
    const bill = isCardBill(description);
    if (cents < 0 && bill) billMinus += 1;
    else if (cents < 0) minus += 1;
    else if (cents > 0 && bill) billPlus += 1;
    else if (cents > 0) plus += 1;
  }
  if (plus >= 2 && plus >= 4 * minus && billMinus > billPlus) return 'plus is out';
  return minus >= 2 && minus >= 4 * plus && billPlus > billMinus ? 'minus is out' : undefined;
}

/**
 * Whether the words of finished lines say that money in and money out are the wrong way round: a salary that went out, or
 * a paid card bill among money that came in. A few lines alone can be shops with such names.
 */
export function isTurned(lines: ReadonlyArray<{ amount: Cents; description: string }>): boolean {
  const signed = lines.map(({ amount, description }) => ({ cents: amount, description, type: '', settled: true }));
  const [usual, turned] = countWords(signed);
  return (turned > 1 && turned > lines.length / 10 && turned >= 4 * usual) || fromCardBill(signed) === 'plus is out';
}

/** What the words of finished lines say about their signs: `plus is out` means that they are the wrong way round. */
export const wordsSay = (lines: ReadonlyArray<{ amount: Cents; description: string }>): Verdict =>
  fromWords(lines.map(({ amount, description }) => ({ cents: amount, description, type: '', settled: true })));

/**
 * What the balance says. The one of an account grows with money that comes in, but the one of a card is what somebody
 * owes and grows with money that goes out. So a balance that grows with a plus proves nothing. One that grows with a
 * minus is a card with a minus for money out, because no bank gives an account a minus for money that comes in.
 */
const fromBalance = (lines: readonly OpenAmount[]): Verdict => (fitsBalance(lines).turned > 0.8 ? 'minus is out' : undefined);

/**
 * What the numbers alone say. Where a purchase has no minus, only paid bills and refunds have one, and nobody has many
 * more refunds than purchases. With only a few lines this proves nothing.
 */
function fromCounts(lines: readonly OpenAmount[]): Verdict {
  const plus = lines.filter(({ cents }) => cents > 0).length;
  const minus = lines.filter(({ cents, description }) => cents < 0 && !wordsIn(description).some((word) => BILL.includes(word))).length;
  return minus >= 3 + 3 * plus ? 'minus is out' : undefined;
}

export const CANNOT_TELL =
  'This file does not show which amounts are money out and which are money in. Download it as QFX from your bank\'s site instead, or as a CSV with one column for debits and one for credits.';

/** Gives every line its amount as our data counts it, below zero is money out. `undefined` where nobody can tell. */
type Signs = Array<Cents | undefined>;

const turn = (cents: Cents): Cents => (cents === 0 ? 0 : -cents);
const keep = (lines: readonly OpenAmount[]): Signs => lines.map(({ cents }) => cents);
const flip = (lines: readonly OpenAmount[]): Signs => lines.map(({ cents, settled }) => (settled ? cents : turn(cents)));

/** The type of each line decides. On a card, which is where things are sold, 'Payment' is money that comes in. */
function byType(lines: readonly OpenAmount[], kind: AccountKind | undefined): Signs {
  const isCard = kind === 'card' || lines.some(({ type }) => /^(?:sale|purchase)$/i.test(type));
  return lines.map(({ cents, settled, type }) => {
    if (settled) return cents;
    const way = wayOfType(type) ?? (isCard && /^payment$/i.test(type) ? 'in' : undefined);
    if (!way) return undefined;
    return way === 'out' ? below(cents) : Math.abs(cents);
  });
}

/**
 * The balance gives each line its sign, except for the one line without a balance before it. Whether it is the balance of
 * an account or what somebody owes on a card, the words have to say.
 */
function byBalance(lines: readonly OpenAmount[]): Signs | undefined {
  const step = fitsBalance(lines).newestFirst ? -1 : 1;
  const signs = lines.map(({ cents, balance, settled }, at) => {
    const before = lines[at - step]?.balance;
    if (settled) return cents;
    if (balance === undefined || before === undefined) return undefined;
    return Math.abs(balance - before) === cents ? balance - before : undefined;
  });
  const known = lines.flatMap((line, at) => (signs[at] === undefined ? [] : [{ ...line, cents: signs[at] }]));
  if (known.length < 0.8 * (lines.length - 1)) return undefined;
  const verdict = agreed([fromWords(known), fromCardBill(known)]) ?? fromCounts(known);
  if (verdict === 'minus is out') return signs;
  return verdict === 'plus is out' ? signs.map((cents) => (cents === undefined ? undefined : turn(cents))) : undefined;
}

/** A file whose amounts have no sign at all. The amounts alone say nothing, so something else has to. */
function withoutSigns(lines: readonly OpenAmount[], kind: AccountKind | undefined): Signs | FileProblem {
  const typed = byType(lines, kind);
  if (typed.filter((cents) => cents !== undefined).length >= 0.8 * lines.length) return typed;
  return byBalance(lines) ?? { problem: CANNOT_TELL };
}

/** The one thing that all of them say, or `unclear` when they do not agree. */
function agreed(verdicts: readonly Verdict[]): Verdict {
  const said = new Set(verdicts.filter((it) => it !== undefined));
  return said.size > 1 ? 'unclear' : [...said][0];
}

/** For what is or may be a card of a bank that we know: its paid bill may still show that this file does it the other way. */
function checkCard(lines: readonly OpenAmount[], rule: SignRule): SignRule {
  const seen = fromCardBill(lines);
  return !seen || seen === 'unclear' || fromWords(lines) === rule ? rule : seen;
}

/**
 * For signs and words that contradict each other: the types can settle it when every line has one that we know.
 * Where most debits have no minus, nobody can tell what one with a minus means, so that line stays open.
 */
function contradicted(lines: readonly OpenAmount[], kind: AccountKind | undefined): Signs | FileProblem {
  const typed = byType(lines, kind);
  if (typed.some((cents) => cents === undefined)) return { problem: CANNOT_TELL };
  const debits = lines.filter(({ type }) => wayOfType(type) === 'out');
  if (debits.filter(({ cents }) => cents < 0).length > debits.length / 2) return typed;
  return typed.map((cents, at) => ((lines[at]?.cents ?? 0) < 0 ? undefined : cents));
}

/**
 * Finds out which way the money went. A wrong sign is the worst mistake of this part, so in doubt there is no answer:
 * a line without one is left out with a reason, and a file without one is a `FileProblem`.
 */
export function signsOf(lines: readonly OpenAmount[], rule: SignRule | undefined, kind: AccountKind | undefined): Signs | FileProblem {
  const open = lines.filter(({ settled }) => !settled);
  if (!open.length) return keep(lines);
  if (rule === 'type says') return byType(lines, kind);
  if (rule === 'minus is out' && kind && kind !== 'card') return keep(lines);
  if (rule) return checkCard(open, rule) === 'plus is out' ? flip(lines) : keep(lines);
  if (open.every(({ cents }) => cents >= 0)) return withoutSigns(lines, kind);
  const verdict = agreed([fromWords(open), fromCardBill(open), fromBalance(open)]) ?? fromCounts(open) ?? 'unclear';
  if (verdict === 'unclear') return contradicted(lines, kind);
  return verdict === 'plus is out' ? flip(lines) : keep(lines);
}
