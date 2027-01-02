import type { Cents, Day, Transaction } from '../types';
import { monthOf, monthPlus, numberOf } from './days';
import { bankWords, merchantKey } from './merchant';

/** One kind of fee that the bank took, for example 'monthly service fee'. */
export interface FeeKind {
  name: string;
  times: number;
  /** All of them together, above zero. */
  total: Cents;
  /** What one of them was. Missing when they were not all the same. */
  each?: Cents;
}

/** All that the bank took for itself in the last time. */
export interface BankFees {
  total: Cents;
  /** From the month of the first one to the month of the last one, both counted. */
  months: number;
  /** The most expensive kind first. */
  kinds: FeeKind[];
  last: Day;
  /** Their lines, oldest first. */
  rowIds: string[];
}

/** Fees are added up over a year, counted back from the last one. What was before that is over. */
const MONTHS = 12;
/** Less than this together is not worth a row: it is one fee for a machine of another bank, or two. */
const FLOOR: Cents = 1000;
/** A bank gives a fee back within this many days, if it does. */
const GIVEN_BACK = 45;
/** So soon the same amount has to be back when the line does not say that it was a fee: 'OVERDRAFT REFUND', 'COURTESY CREDIT'. */
const SOON = 7;
const COMES_BACK = /\b(?:REFUND(?:ED)?|REVERSAL|REVERSED|REBATE|WAIVED|COURTESY CREDIT)\b/i;

/** The bank's own words, for the fees that share one key. The first one that fits counts. */
const PLAIN_FEES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bMONTHLY\b.*\bMAINTENANCE\b/, 'monthly maintenance fee'], [/\bMONTHLY\b/, 'monthly service fee'], [/\bPAPER STATEMENT\b/, 'paper statement fee'],
  [/\bSTOP PAYMENT\b/, 'stop payment fee'], [/\bMINIMUM BALANCE\b/, 'minimum balance fee'], [/\bMAINTENANCE\b/, 'account maintenance fee'],
  [/\bSERVICE (?:FEE|CHARGE)\b/, 'service fee']
];
const RETURNED_FEES: ReadonlyArray<readonly [RegExp, string]> = [[/\bRETURNED\b/, 'returned item fee'], [/\b(?:NSF|INSUFFICIENT)\b/, 'insufficient funds fee']];

/**
 * Why a fee comes. It decides for how long it stays fine once somebody said so. One that comes 'by itself' is fine with this amount, for
 * good. One that follows what somebody does often, like paying in another country, is fine whatever its amount. A 'penalty' is
 * fine only this time: the next one is asked again.
 */
type Nature = 'by itself' | 'by habit' | 'penalty';
interface Kind { name: string; nature: Nature }

/**
 * The fees that count, by the key of their line. Interest is the price of a loan and no fee. What a card costs once a year is
 * left out too: it was agreed on, and it does not add up month by month.
 */
const FEES: Readonly<Record<string, Kind & { closer?: typeof PLAIN_FEES }>> = {
  'BANK FEE': { name: 'bank fee', nature: 'by itself', closer: PLAIN_FEES },
  'BANK ATM FEE': { name: 'ATM fee', nature: 'by habit' }, 'BANK WIRE FEE': { name: 'wire fee', nature: 'by habit' },
  'BANK FOREIGN TRANSACTION FEE': { name: 'foreign transaction fee', nature: 'by habit' },
  'BANK OVERDRAFT FEE': { name: 'overdraft fee', nature: 'penalty', closer: RETURNED_FEES }, 'BANK LATE FEE': { name: 'late fee', nature: 'penalty' }
};
const A_FEE = /\b(?:FEES?|CHARGE|SURCHARGE)\b/i;
/**
 * Some banks write the name of the account or of a payment after their fee, so the line has no key of a bank. Nobody else takes a
 * fee for an overdraft. A monthly fee can also be one of a gym, so that line has to be under fees already.
 */
const OVERDRAFT = /^OVERDRAFT (?:ITEM )?(?:FEE|CHARGE)\b/i;
const MONTHLY = /^MONTHLY (?:SERVICE |MAINTENANCE |ACCOUNT )?(?:FEE|CHARGE)\b/i;
const isWithName = ({ category }: Transaction, words: string): boolean => MONTHLY.test(words) && category === 'Fees & Interest';
const ONCE_A_YEAR = /\b(?:MEMBERSHIP|ANNUAL|YEARLY)\b/i;

/** No bank takes more than this for taking out money. A line above it that names both is the money itself, with the fee in it or beside it. */
const MOST_FOR_CASH: Cents = 1500;
const WITHDRAWAL = /\b(?:WITHDRAWALS?|WITHDRAWL|WITHDRWL|WTHDRWL|WDL|W\/D)\b/;
/** What a fee is called when its line says no more than that something was taken for the withdrawal. */
const ONLY_FOR_CASH = new Set(['ATM fee', 'bank fee', 'service fee']);
/** A line can name a withdrawal and still be a fee of another kind: 'ATM WITHDRAWAL OVERDRAFT FEE'. That kind counts then, whatever the amount. */
const OTHER_THAN_CASH: ReadonlyArray<readonly [RegExp, Kind]> = [
  [/\bOVERDRAFT\b|\bOD (?:ITEM )?(?:FEE|CHARGE)\b/, { name: 'overdraft fee', nature: 'penalty' }],
  [/\bRETURNED (?:ITEM|CHECK|PAYMENT)\b/, { name: 'returned item fee', nature: 'penalty' }],
  [/\b(?:NSF|INSUFFICIENT FUNDS)\b/, { name: 'insufficient funds fee', nature: 'penalty' }],
  [/\b(?:LATE|PAST DUE)(?: PAYMENT)? (?:FEE|CHARGE)\b/, { name: 'late fee', nature: 'penalty' }],
  [/\b(?:FOREIGN|INTERNATIONAL|INTL) (?:TRANSACTION|TRANS|EXCHANGE) (?:FEE|CHARGE)\b/, { name: 'foreign transaction fee', nature: 'by habit' }]
];

/** What kind of fee a line is, or nothing for every other line. */
export function feeOf(row: Transaction): Kind | undefined {
  const { description, amount } = row;
  if (amount >= 0 || !A_FEE.test(description) || ONCE_A_YEAR.test(description)) return undefined;
  const words = bankWords({ description }).toUpperCase();
  if (OVERDRAFT.test(words)) return { name: 'overdraft fee', nature: 'penalty' };
  const ofCash = WITHDRAWAL.test(words);
  const other = ofCash && OTHER_THAN_CASH.find(([has]) => has.test(words))?.[1];
  if (other) return other;
  const kind = FEES[isWithName(row, words) ? 'BANK FEE' : merchantKey(description)];
  if (!kind) return undefined;
  const name = kind.closer?.find(([has]) => has.test(words))?.[1] ?? kind.name;
  return ofCash && -amount > MOST_FOR_CASH && ONLY_FOR_CASH.has(name) ? undefined : { name, nature: kind.nature };
}

interface Fee extends Kind { row: Transaction; day: number }

/**
 * Takes away what the bank gave back. First the newest fee with the same amount, and when the line says that it is about fees, then as
 * many as the money is enough for. `fees` are sorted, the oldest first.
 */
function withoutGivenBack(fees: readonly Fee[], rows: readonly Transaction[]): Fee[] {
  const ofAccount = new Map<string, Fee[]>();
  for (const fee of fees) {
    const list = ofAccount.get(fee.row.accountId);
    if (list) list.push(fee);
    else ofAccount.set(fee.row.accountId, [fee]);
  }
  const gone = new Set<Fee>();
  /** What is not given back yet of the days before, the newest first. */
  const before = (accountId: string, day: number, days: number): Fee[] => {
    const list = ofAccount.get(accountId) ?? [];
    let [from, to] = [0, list.length];
    while (from < to) {
      const middle = (from + to) >> 1;
      if (list[middle]!.day <= day) from = middle + 1;
      else to = middle;
    }
    const found: Fee[] = [];
    for (let at = from - 1; at >= 0 && day - list[at]!.day <= days; at--) if (!gone.has(list[at]!)) found.push(list[at]!);
    return found;
  };
  const back = rows.filter(({ amount, description }) => amount > 0 && (A_FEE.test(description) || COMES_BACK.test(description))).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const { accountId, date, amount, description } of back) {
    const saysFee = A_FEE.test(description);
    const mine = before(accountId, numberOf(date), saysFee ? GIVEN_BACK : SOON);
    const same = mine.find(({ row }) => row.amount === -amount);
    let money = same || !saysFee ? 0 : amount;
    if (same) gone.add(same);
    for (const fee of mine) {
      if (-fee.row.amount > money) continue;
      money += fee.row.amount;
      gone.add(fee);
    }
  }
  return fees.filter(fee => !gone.has(fee));
}

function kindsOf(fees: readonly Fee[]): FeeKind[] {
  const kinds = new Map<string, Cents[]>();
  for (const { name, row } of fees) kinds.set(name, [...(kinds.get(name) ?? []), -row.amount]);
  return [...kinds].map(([name, amounts]): FeeKind => ({
    name, times: amounts.length, total: amounts.reduce((sum, one) => sum + one, 0), ...(amounts.every(one => one === amounts[0]) ? { each: amounts[0]! } : {})
  })).sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1));
}

/**
 * What the bank took in fees, added up, when they came in more than one month. What the person marked as fine is left out, and so
 * are the later fees that are fine with it: who said yes to twelve dollars a month is not asked every month.
 */
export function findFees(rows: readonly Transaction[]): BankFees | undefined {
  const all = rows.flatMap((row): Fee[] => {
    const kind = feeOf(row);
    return kind ? [{ row, day: numberOf(row.date), ...kind }] : [];
  }).sort((a, b) => a.day - b.day);
  if (all.length < 2) return undefined;
  const isMarked = ({ row }: Fee) => !!row.fine?.includes('fee');
  /** What one yes counts for. */
  const reach = ({ name, nature, row }: Fee) => (nature === 'by habit' ? name : nature === 'penalty' ? row.id : `${name} ${row.amount}`);
  const fine = new Set(all.filter(isMarked).map(reach));
  const asked = withoutGivenBack(all, rows).filter(fee => !fine.has(reach(fee)));
  const last = asked[asked.length - 1]?.row.date;
  if (!last) return undefined;
  const from = monthPlus(monthOf(last), 1 - MONTHS);
  const fees = asked.filter(({ row }) => monthOf(row.date) >= from);
  const total = fees.reduce((sum, { row }) => sum - row.amount, 0);
  const first = monthOf(fees[0]!.row.date);
  let months = 1;
  while (monthPlus(first, months - 1) < monthOf(last)) months++;
  if (months < 2 || total < FLOOR) return undefined;
  return { total, months, kinds: kindsOf(fees), last, rowIds: fees.map(({ row }) => row.id) };
}
