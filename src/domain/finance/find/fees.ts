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

/** The bank's own words, for the fees that share one key. The first one that fits counts. */
const PLAIN_FEES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bMONTHLY\b.*\bMAINTENANCE\b/, 'monthly maintenance fee'], [/\bMONTHLY\b/, 'monthly service fee'], [/\bPAPER STATEMENT\b/, 'paper statement fee'],
  [/\bSTOP PAYMENT\b/, 'stop payment fee'], [/\bMINIMUM BALANCE\b/, 'minimum balance fee'], [/\bMAINTENANCE\b/, 'account maintenance fee'],
  [/\bSERVICE (?:FEE|CHARGE)\b/, 'service fee']
];
const RETURNED_FEES: ReadonlyArray<readonly [RegExp, string]> = [[/\bRETURNED\b/, 'returned item fee'], [/\b(?:NSF|INSUFFICIENT)\b/, 'insufficient funds fee']];

/**
 * The fees that count, by the key of their line. Interest is the price of a loan and no fee. What a card costs once a year is
 * left out too: it was agreed on, and it does not add up month by month.
 */
const FEES: Readonly<Record<string, readonly [name: string, closer?: typeof PLAIN_FEES]>> = {
  'BANK FEE': ['bank fee', PLAIN_FEES], 'BANK ATM FEE': ['ATM fee'], 'BANK OVERDRAFT FEE': ['overdraft fee', RETURNED_FEES], 'BANK LATE FEE': ['late fee'],
  'BANK WIRE FEE': ['wire fee'], 'BANK FOREIGN TRANSACTION FEE': ['foreign transaction fee']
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

/** What kind of fee a line is, or nothing for every other line. */
export function feeOf(row: Transaction): string | undefined {
  const { description, amount } = row;
  if (amount >= 0 || !A_FEE.test(description) || ONCE_A_YEAR.test(description)) return undefined;
  const words = bankWords({ description }).toUpperCase();
  if (OVERDRAFT.test(words)) return 'overdraft fee';
  const [name, closer] = FEES[isWithName(row, words) ? 'BANK FEE' : merchantKey(description)] ?? [];
  return closer?.find(([has]) => has.test(words))?.[1] ?? name;
}

interface Fee { row: Transaction; name: string }

/** Takes away what the bank gave back: first the fee with the same amount, and then as many as the money is enough for. */
function withoutGivenBack(fees: readonly Fee[], rows: readonly Transaction[]): Fee[] {
  let left = [...fees];
  for (const back of rows) {
    if (back.amount <= 0 || !A_FEE.test(back.description)) continue;
    const day = numberOf(back.date);
    const mine = left.filter(({ row }) => row.accountId === back.accountId && row.date <= back.date && day - numberOf(row.date) <= GIVEN_BACK).reverse();
    const same = mine.find(({ row }) => row.amount === -back.amount);
    let money = back.amount;
    const gone = new Set(same ? [same] : mine.filter(({ row }) => {
      if (-row.amount > money) return false;
      money += row.amount;
      return true;
    }));
    left = left.filter(fee => !gone.has(fee));
  }
  return left;
}

function kindsOf(fees: readonly Fee[]): FeeKind[] {
  const kinds = new Map<string, Cents[]>();
  for (const { name, row } of fees) kinds.set(name, [...(kinds.get(name) ?? []), -row.amount]);
  return [...kinds].map(([name, amounts]): FeeKind => ({
    name, times: amounts.length, total: amounts.reduce((sum, one) => sum + one, 0), ...(amounts.every(one => one === amounts[0]) ? { each: amounts[0]! } : {})
  })).sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1));
}

/**
 * What the bank took in fees, added up, when they came in more than one month. What the person marked as fine is left
 * out, and so is every later fee of the same kind and amount: who said yes to twelve dollars a month is not asked every month.
 */
export function findFees(rows: readonly Transaction[]): BankFees | undefined {
  const all = rows.flatMap((row): Fee[] => {
    const name = feeOf(row);
    return name ? [{ row, name }] : [];
  });
  if (all.length < 2) return undefined;
  const kindOf = ({ name, row }: Fee) => `${name} ${row.amount}`;
  const fine = new Set(all.filter(({ row }) => row.fine?.includes('fee')).map(kindOf));
  const asked = withoutGivenBack(all, rows).filter(fee => !fine.has(kindOf(fee))).sort((a, b) => (a.row.date < b.row.date ? -1 : a.row.date > b.row.date ? 1 : 0));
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
