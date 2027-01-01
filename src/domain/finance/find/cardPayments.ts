import type { Account, Cents, Day, FinanceData, Transaction } from '../types';
import { numberOf } from './days';
import { bankWords, keyOf, kindOfKey } from './merchant';
import { countedAs } from './sums';

/**
 * A payment from a bank account to a credit card is in two statements: it leaves the bank account and it arrives on the
 * card. Both lines are one movement between own accounts, and the purchases on the card are what was really spent.
 */

/** The card can book a payment some days before the bank does, or after it. A bill that the bank pays by mail takes longest. */
const EARLIER = 5;
const LATER = 7;
/** So many days at the end of a statement can be quiet, and it still reaches to the day. */
const QUIET = 3;

const PAID = String.raw`(?:E-?)?(?:PAY|PAYMENT|PMT|PYMT)|EPAYMENT|AUTOPAY|CRCARDPMT|CCPYMT|BILL ?PAY`;
/** More ways in which a bank cuts these words short. On a card shops write some of them as well: 'AMAZON MKTPLACE PMTS'. */
const PAYS = String.raw`(?<![A-Z])(?:${PAID}|PAYMNT|PYMNTS?|PAYMENTS|PMTS|PYMTS)\b`;
/** Banks and shops that have a card of their own. Many other things are a card as well, so only these names count before the word. */
const NAMES = String.raw`CITI|CHASE|WELLS FARGO|WF|US ?BANK|PNC|TD BANK|NFCU|NAVY FEDERAL|USAA|TRUIST|REGIONS|BOFA|BANK OF AMERICA|KEYBANK|FIFTH THIRD|HUNTINGTON|CITIZENS|PENFED|BILT|MISSION LANE|PETAL|ROBINHOOD|TARGET|MACYS?|KOHLS?|NORDSTROM|BEST BUY|COSTCO|WALMART|LOWES|GAP|SAMS CLUB`;
/** What only a credit card has. */
const CARD = new RegExp([
  String.raw`\b(?:CREDIT|CR|CC) ?(?:CARD|CRD)\b`, String.raw`\bCRCARDPMT\b`, String.raw`\bCCPYMT\b`, String.raw`\bCARDMEMBER\b`, String.raw`\bCARD (?:SERV|SERVICES?|SRVC|SVCS?)\b`,
  String.raw`\b(?:CITI|CHASE|WELLS FARGO) CARDS?\b`, String.raw`\b(?:APPLE ?CARD|BARCLAYCARD|CITICARDS?)\b`, String.raw`\b(?:${NAMES}) ?CARDS?\b.*${PAYS}`, String.raw`(?<![A-Z])STORE ?CRD(?![A-Z])`,
  String.raw`\b(?:TO|PAYMENT) CRD \d`, String.raw`\bTRANSFER\b.* TO .*\bCARD X{2,}\d{4}\b`, String.raw`\bBANK\b.*\bCC ${PAYS}`,
  String.raw`\b(?:VISA|MASTERCARD) (?:DES:)?(?:ONLINE )?(?:PAYMENT|PMT|PYMT)\b`
].join('|'));
/** Banks that do little else than cards, so the word can also stand before the name: 'AUTHORIZED PMT COMENITY BANK'. */
const ONLY_CARDS = String.raw`\b(?:BREAD FINANCIAL|COMENITY(?! DIRECT)|SYNCB|SYF|CBNA|DSNB|CREDIT ONE|FIRST PREMIER|PREMIER BANKCARD)\b`;
/** Companies to which nearly everybody pays a card. Other banks lend money for houses as well, so their name alone says nothing. */
const ISSUER = new RegExp(String.raw`\b(?:AMEX|AMERICAN EXPRESS|DISCOVER|CAPITAL ONE|CITI(?! BIKE)|SYNCHRONY|GSBANK)\b.*${PAYS}|\bNAVY FEDERAL\b.*\bEPAY\b|${ONLY_CARDS}.*${PAYS}|${PAYS}.*${ONLY_CARDS}`);
/** With one of these it is another thing that a bank takes money for. */
const NO_CARD = /\b(?:LOANS?|MORTGAGE|MTG|CARPAY|HELOC|STUDENT|LEASE|INSURANCE|PREPAID|CASH ADVANCE|FTB|NYS DTF|IRS|TAX|SAVINGS?|SAV|INVEST\w*|BROKERAGE|DEPOSIT|ATM|FEE|INTEREST|ZELLE|PURCHASE|DEBIT CARD|GIFT CARD|AUTO(?! ?(?:PAY|PAYMENT|PMT|PYMT)\b))\b/;
/** Only this, and nobody knows to whom. */
const ONLY_PAYMENT = /^\s*(?:ACH |ELECTRONIC |AUTOMATIC )?(?:E-?)?PAYMENT[\s\d#*-]*$/;
const ARRIVED = new RegExp(String.raw`\bTHANK ?YOU\b|\bDIRECTPAY\b|(?<![A-Z])(?:${PAID})\b(?!.*\bREVERS)`);
/** Most lines are from shops. Without one of these there is nothing to find, and working out a key would take its time for nothing. */
const MAYBE = /PAY|PMT|PYM|CARD|CRD|THANK/;
/** Lines that the bank writes about other things, and money sent to people. A check can pay anybody, so it can pay a card. */
const ELSE = /^BANK (?!CARD PAYMENT|OWN TRANSFER)|^NOBODY (?:WIRE|ZELLE|VENMO|PAYPAL|CASH APP|APPLE CASH|GOOGLE PAY|WALLET)/;

/** A purchase with the telephone says 'APPLE PAY', and that is no payment to a card. */
const wordsOf = (row: Transaction): string => bankWords(row).toUpperCase().replace(/\b(?:APPLE|GOOGLE|SAMSUNG) PAY\b/g, ' ');

/** Categories that leave open what a line is, also when a model has said them. */
const OPEN: ReadonlyArray<Transaction['category']> = [undefined, 'Unclear', 'Transfer', 'Loans & Debt'];

/** What the person said about a line stands, so nothing here touches it. Transfer says the same as a payment to the own card. */
const isToldOther = ({ category, categoryBy }: Transaction): boolean => categoryBy === 'you' && category !== 'Transfer';

/** True for money that left the account to pay a credit card, as far as the words of the bank say so. */
export function paysCard(row: Transaction): boolean {
  if (row.amount >= 0 || isToldOther(row)) return false;
  const words = wordsOf(row);
  if (!MAYBE.test(words) || ONLY_PAYMENT.test(words) || NO_CARD.test(words)) return false;
  return CARD.test(words) || ISSUER.test(words) || keyOf(row) === 'BANK CARD PAYMENT';
}

/**
 * How well a line that left an account fits to money that arrived on a card: 0 when its words say so, 1 when nobody knows what it
 * is, 2 when only a model has a category for it. Nothing when it is clearly something else: a company or a person that
 * somebody found, a line the bank writes itself, or whatever the person said.
 */
function fitOf(row: Transaction): 0 | 1 | 2 | undefined {
  if (paysCard(row)) return 0;
  if (row.amount >= 0 || isToldOther(row) || row.company || NO_CARD.test(wordsOf(row))) return undefined;
  if (row.categoryBy === 'rule' && row.category !== 'Transfer') return undefined;
  const key = keyOf(row);
  if (kindOfKey(key) === 'person' || ELSE.test(key)) return undefined;
  return OPEN.includes(row.category) ? 1 : 2;
}

/**
 * True for money that arrived to pay a card. Where the account is a card, all money is that which comes back from no shop: a
 * shop is named, or its category says what was bought there. On any other account only the bank's own words say it.
 */
export function arrivedOnCard(row: Transaction, isCard: boolean): boolean {
  if (row.amount <= 0 || isToldOther(row)) return false;
  const key = keyOf(row);
  if (key === 'BANK CARD PAYMENT') return true;
  if (!isCard) return false;
  const isShop = kindOfKey(key) === 'company';
  // a shop can have the word 'payment' in its name as well, and then only its category tells it from a payment
  if (ARRIVED.test(wordsOf(row))) return !isShop || row.category === 'Income' || OPEN.includes(row.category);
  const { as } = countedAs(row);
  return as === 'neither' || (as === 'in' && !isShop);
}

/** The last digits of the card, when the line names them: 'Payment to Chase card ending in 9931'. */
const digitsIn = (row: Transaction): string | undefined => /(?:\bENDING IN|\bCRD|\bCARD|\.{2,}|X{2,}|\*+)\s*(\d{4})\b/.exec(wordsOf(row))?.[1];
/** The words of a line without its numbers. Payments to one card have the same every month. */
const sameEvery = (row: Transaction): string => wordsOf(row).replace(/\S*\d\S*/g, ' ').replace(/[^A-Z]+/g, ' ').trim();

interface Pair { row: Transaction; half: Transaction; fit: number; apart: number }

/** What arrived on a card with the line it came from: the same amount, a few days apart, one to one, the best fit and then the nearest first. */
function pairsOf(halves: readonly Transaction[], rows: readonly Transaction[]): Pair[] {
  const byAmount = new Map<Cents, Array<{ half: Transaction; on: number }>>();
  for (const half of halves) {
    const same = byAmount.get(half.amount) ?? [];
    same.push({ half, on: numberOf(half.date) });
    byAmount.set(half.amount, same);
  }
  const all = rows.flatMap(row => {
    const same = byAmount.get(-row.amount);
    if (!same) return [];
    const day = numberOf(row.date);
    const near = same.filter(({ half, on }) => on >= day - EARLIER && on <= day + LATER && half.accountId !== row.accountId);
    const fit = near.length ? fitOf(row) : undefined;
    return fit === undefined ? [] : near.map(({ half, on }): Pair => ({ row, half, fit, apart: Math.abs(on - day) }));
  });
  all.sort((a, b) => a.fit - b.fit || a.apart - b.apart);
  const taken = new Set<Transaction>();
  return all.filter(({ row, half }) => {
    if (taken.has(row) || taken.has(half)) return false;
    taken.add(row).add(half);
    return true;
  });
}

/** From which day to which day each file of each account goes. */
function spansOf(rows: readonly Transaction[], accounts: ReadonlySet<string>): Map<string, Array<{ from: number; to: number }>> {
  const files = new Map<string, { account: string; from: Day; to: Day }>();
  for (const { accountId, importId, alsoIn = [], date } of rows) {
    if (!accounts.has(accountId)) continue;
    for (const file of [importId, ...alsoIn]) {
      const span = files.get(file) ?? { account: accountId, from: date, to: date };
      files.set(file, { account: accountId, from: date < span.from ? date : span.from, to: date > span.to ? date : span.to });
    }
  }
  const spans = new Map<string, Array<{ from: number; to: number }>>([...accounts].map(account => [account, []]));
  for (const { account, from, to } of files.values()) spans.get(account)?.push({ from: numberOf(from), to: numberOf(to) });
  return spans;
}

/** Whether the lines of a card show a payment of that day: all of it, not at all, or only up to a day on which the other half may not be booked yet. */
function reachOf(spans: ReadonlyArray<{ from: number; to: number }>, day: number): 'whole' | 'none' | 'ends' {
  const near = spans.filter(({ from, to }) => from <= day + LATER && to >= day - QUIET);
  if (!near.length) return 'none';
  return near.some(({ to }) => to >= day + LATER) ? 'whole' : 'ends';
}

/** What is known about the payments to credit cards once all accounts are looked at together. */
export interface CardPayments {
  /** Went to a credit card whose lines are here. */
  toCards: ReadonlySet<Transaction>;
  /** Went to a credit card whose lines are not here, so this payment is all that is known of what was spent with it. */
  toOthers: ReadonlySet<Transaction>;
  /** The other halves. */
  arrived: ReadonlySet<Transaction>;
}

/**
 * Finds the payments to credit cards. What arrived on a card leads: its other half left another account, whatever its words
 * say. The words alone count only where the lines of the card are not here.
 *
 * At the end of the lines of a card, the other half of a payment can be missing only because the card books it some days
 * later. What was bought with the card is here, so counting the payment as well would count it twice. So it belongs to that
 * card, unless the line says that it is another one: by its digits, or because a line with the same words had another card.
 * At the beginning it is the other way round. What such a payment was for lies before the first line, so it counts.
 */
export function cardPayments({ rows, accounts }: Pick<FinanceData, 'rows' | 'accounts'>): CardPayments {
  const cards = new Map(accounts.filter(({ kind }) => kind === 'card').map(card => [card.id, card]));
  const from = rows.filter(row => row.amount < 0 && !cards.has(row.accountId));
  const sure = new Set(from.filter(paysCard));
  const pairs = pairsOf(rows.filter(row => arrivedOnCard(row, cards.has(row.accountId)) && keyOf(row) !== 'BANK REWARDS'), from);

  const toCards = new Set(pairs.map(({ row }) => row));
  const open = openPayments([...sure].filter(row => !toCards.has(row)), pairs, rows, cards);
  for (const row of open) toCards.add(row);
  return {
    toCards,
    // who set Transfer by hand does not want it to count
    toOthers: new Set([...sure].filter(row => !toCards.has(row) && row.categoryBy !== 'you')),
    arrived: new Set(pairs.map(({ half }) => half))
  };
}

/** Payments without another half that still belong to a card whose lines are here, because these end a little too early. */
function openPayments(alone: readonly Transaction[], pairs: readonly Pair[], rows: readonly Transaction[], cards: ReadonlyMap<string, Account>): Transaction[] {
  if (!alone.length || !cards.size) return [];
  const spans = spansOf(rows, new Set(cards.keys()));
  const reach = (row: Transaction, card: string) => reachOf(spans.get(card) ?? [], numberOf(row.date));
  const cardsOf = new Map<string, Set<string>>();
  for (const { row, half } of pairs) cardsOf.set(sameEvery(row), (cardsOf.get(sameEvery(row)) ?? new Set()).add(half.accountId));
  const withPayments = new Set(pairs.map(({ half }) => half.accountId));
  const others = new Set(alone.flatMap(row => [...cards.keys()].filter(card => reach(row, card) === 'whole').map(card => `${card} ${sameEvery(row)}`)));
  const isFor = (row: Transaction, { id, lastDigits }: Account): boolean => {
    const digits = digitsIn(row);
    if (digits && lastDigits) return digits === lastDigits;
    const known = cardsOf.get(sameEvery(row));
    return known ? known.has(id) : !withPayments.has(id) && !others.has(`${id} ${sameEvery(row)}`);
  };
  return alone.filter(row => [...cards.values()].some(card => reach(row, card.id) === 'ends' && isFor(row, card)));
}
