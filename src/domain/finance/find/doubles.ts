import type { Category, Cents, DoubleCharge, Transaction } from '../types';
import { numberOf } from './days';
import { keyOf, kindOfKey } from './merchant';
import { BILLS } from './series';

/**
 * Kinds of spending where the same amount twice is ordinary, so nothing is ever said:
 * two tickets for one flight, a fee for each of two bookings, two children at one school, one fee to an office for each of two people, cash taken out twice.
 */
const NEVER = new Set<Category>(['Travel', 'Education', 'Cash & ATM', 'Transfer', 'Fees & Interest', 'Government & Taxes', 'Immigration', 'Income']);

/** Below this amount people really pay twice: a bus there and back, two coffees, two tickets, a doctor for two children. */
const FLOORS: Partial<Record<Category, Cents>> = { Transport: 3000, Entertainment: 3000, Health: 6000 };
const FLOOR: Cents = 1500;

/** The money of one of them is already back. */
const refunded = (back: readonly Transaction[] | undefined, amount: Cents, day: number): boolean =>
  !!back?.some(row => row.amount === -amount && numberOf(row.date) >= day && numberOf(row.date) - day <= 45);

/** The number of an order ('AMZN MKTP US*2X3AB45C0') or of a flight ticket, which has 13 digits. */
const orderOf = (row: Transaction): string => /\*\s?([A-Z0-9-]*\d[A-Z0-9-]*)|\b(\d{13})\b/i.exec(row.description)?.[0] ?? '';
/** Two orders with numbers of their own are two purchases, also when they cost the same. */
const otherOrders = (run: readonly Transaction[]): boolean => !!orderOf(run[0]!) && new Set(run.map(orderOf)).size === run.length;

/** Lines of one merchant and one amount, side by side as long as no more than a day lies between them. */
function neighbours(rows: readonly Transaction[]): Transaction[][] {
  const runs: Transaction[][] = [];
  for (const row of rows) {
    const run = runs[runs.length - 1];
    const before = run?.[run.length - 1];
    if (run && before && numberOf(row.date) - numberOf(before.date) <= 1) run.push(row);
    else runs.push([row]);
  }
  return runs;
}

function whyDouble(run: readonly Transaction[]): string {
  const times = run.length === 2 ? 'twice' : `${run.length} times`;
  return run[0]!.date === run[run.length - 1]!.date
    ? `The same company took the same amount ${times} on one day`
    : `The same company took the same amount ${times} within two days`;
}

/** Same amounts that somebody pays often in a row are a habit: parking at work, lunch at the same place. */
function isHabit(run: readonly Transaction[], runs: readonly Transaction[][]): boolean {
  if (runs.filter(other => other.length > 1).length > 1) return true;
  const [first, last] = [numberOf(run[0]!.date), numberOf(run[run.length - 1]!.date)];
  if (last - first > 1) return true;
  const near = runs.filter(other => other !== run && other.some(row => numberOf(row.date) > first - 11 && numberOf(row.date) < last + 11));
  return near.length > 1;
}

/**
 * Two payments on two days in a row are often two visits. So they count only when the company took this amount at no other
 * time, from any account: then it is not simply what a visit there costs. A bill always has the same amount, so for bills
 * that says nothing. Otherwise only the payments of one and the same day are left.
 */
function notJustVisits(open: readonly Transaction[], run: readonly Transaction[], times: number): readonly Transaction[] {
  const { category } = run[0]!;
  if (times === run.length || (category && BILLS.has(category))) return open;
  return open.filter(row => open.some(other => other !== row && other.date === row.date));
}

/** Payments that look taken twice. Leaves out what the person marked as fine. */
export function findDoubles(rows: readonly Transaction[]): DoubleCharge[] {
  const groups = new Map<string, Transaction[]>();
  const back = new Map<string, Transaction[]>();
  const times = new Map<string, number>();
  for (const row of rows) {
    if (!row.amount || (row.category && NEVER.has(row.category))) continue;
    const key = keyOf(row);
    // a check or a line without a name can be somebody else every time
    if (kindOfKey(key) !== 'company') continue;
    times.set(`${key}|${row.amount}`, (times.get(`${key}|${row.amount}`) ?? 0) + 1);
    const [into, name] = row.amount > 0 ? [back, key] : [groups, `${row.accountId}|${key}|${row.amount}`];
    const group = into.get(name);
    if (group) group.push(row);
    else into.set(name, [row]);
  }
  const doubles: DoubleCharge[] = [];
  for (const group of groups.values()) {
    const { amount } = group[0]!;
    if (group.length < 2 || Math.abs(amount) < FLOOR) continue;
    const key = keyOf(group[0]!);
    const runs = neighbours([...group].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
    for (const run of runs) {
      const asked = run.filter(row => !row.fine?.includes('duplicate') && Math.abs(amount) >= ((row.category && FLOORS[row.category]) ?? FLOOR));
      const open = notJustVisits(asked, run, times.get(`${key}|${amount}`)!);
      if (open.length < 2 || isHabit(run, runs) || otherOrders(open) || refunded(back.get(key), amount, numberOf(run[0]!.date))) continue;
      doubles.push({ rowIds: open.map(row => row.id), why: whyDouble(open) });
    }
  }
  return doubles;
}
