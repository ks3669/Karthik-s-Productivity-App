import type { Category, Cents, HighPayment, Transaction } from '../types';
import { keyOf, kindOfKey } from './merchant';

/**
 * The only kinds of spending where 'much more than usual' can be told from the lines alone. Rent, flights, taxes, fees to offices, loans
 * and schools are left out on purpose, because high and right is ordinary there. The same goes for doctors, vets,
 * furniture, gifts, and shops that sell a pen as well as a computer. A line without a category is left out too: it could be one of those.
 */
const TELLING = new Set<Category>([
  'Groceries', 'Restaurants', 'Transport', 'Entertainment', 'Subscriptions', 'Bills & Utilities', 'Insurance',
  'Personal Care & Fitness', 'Services'
]);

/** So many earlier payments show what is usual. With fewer, one odd one among them changes the picture. */
const ENOUGH = 6;
/** Only what is this many times the usual amount … */
const TIMES_USUAL = 3;
/** … and also this many times the highest one so far. Heating costs more every winter, so a bill has to stand out more. */
const TIMES_HIGHEST = 1.75;
const TIMES_HIGHEST_BILL = 2.5;
/** Three times a coffee is still no reason to look. */
const MORE_THAN_USUAL: Cents = 5000;
/** Where the amounts already jump around a lot, a high one says less. Counted in the usual distance from the middle. */
const FAR_OUT = 3.5;
/** Bills are higher in one season than in another. For them the highest one so far says more than the distance. */
const FAR_OUT_BILL = 2;

/** Keeps numbers in order while they come one by one, so the middle is always known. */
function insert(sorted: number[], value: number): void {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const half = (low + high) >> 1;
    if (sorted[half]! < value) low = half + 1;
    else high = half;
  }
  sorted.splice(low, 0, value);
}
const middle = (sorted: readonly number[]): number => sorted[sorted.length >> 1] ?? 0;

/** How far one amount lies from the middle, compared with the others. Counted in ratios, because prices differ in ratios. */
function farOut(sorted: readonly number[], amount: number): number {
  const usual = Math.log(middle(sorted));
  const spread = middle(sorted.map(one => Math.abs(Math.log(one) - usual)).sort((a, b) => a - b)) * 1.48;
  // amounts that are always equal still move a little sometimes, and a few payments show less of the real spread than many
  return (Math.log(amount) - usual) / (Math.max(spread, 0.15) * (1 + 2 / Math.sqrt(sorted.length)));
}

/** Payments much higher than usual. Leaves out what the person marked as fine. */
export function findHigh(rows: readonly Transaction[]): HighPayment[] {
  const groups = new Map<string, Transaction[]>();
  for (const row of rows) {
    if (row.amount >= 0) continue;
    const key = keyOf(row);
    if (kindOfKey(key) !== 'company') continue;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const high: HighPayment[] = [];
  for (const group of groups.values()) {
    // one line of another kind, like a hotel with a restaurant, makes the whole company unsure
    if (group.length <= ENOUGH || group.some(row => row.category && row.category !== 'Unclear' && !TELLING.has(row.category))) continue;
    const before: number[] = [];
    for (const row of [...group].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
      const amount = -row.amount;
      const usual = middle(before);
      const highest = before[before.length - 1] ?? 0;
      const [times, far] = row.category === 'Bills & Utilities' ? [TIMES_HIGHEST_BILL, FAR_OUT_BILL] : [TIMES_HIGHEST, FAR_OUT];
      if (before.length >= ENOUGH && row.category && TELLING.has(row.category) && !row.fine?.includes('unusual')
        && amount >= usual * TIMES_USUAL && amount - usual >= MORE_THAN_USUAL && amount >= highest * times && farOut(before, amount) >= far) {
        high.push({ rowId: row.id, usual });
      }
      insert(before, amount);
    }
  }
  return high;
}
