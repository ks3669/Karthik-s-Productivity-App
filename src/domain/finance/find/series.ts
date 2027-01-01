import type { Category, Cents, Day, Rhythm, Series, Transaction } from '../types';
import { dayOf, numberOf } from './days';
import { bankWords, keyOf, kindOfKey, plainName } from './merchant';
import { PATIENCE, STEPS, evenness, longestChain, rollOn } from './rhythm';
import type { Chain, Event, Evenness } from './rhythm';

/**
 * What tells a charge that comes back from a habit:
 *  - A subscription takes the same amount in even steps. A weekly shopping trip is even too, but never the same amount.
 *  - A bill can change its amount, but then it comes once a month or less. The bank's own words say best that it is one:
 *    the category can be the guess of a small model, and that calls a power company a thing for the home.
 *  - Fuel for 40 dollars every Friday is both even and equal. So shops, restaurants and fuel need more proof than others.
 *  - Three visits at the same price can look monthly by chance. So the fewer payments there are, the better the days must fit.
 * In doubt there is no series: a wrong one would become a wrong reminder.
 */

/** Here people go when they like, so equal and even can be chance. */
const HABITS = new Set<Category>(['Groceries', 'Restaurants', 'Shopping', 'Transport', 'Entertainment', 'Home', 'Pets', 'Travel']);
/** Here the amount may change from one time to the next. */
export const BILLS = new Set<Category>(['Bills & Utilities', 'Insurance', 'Housing', 'Loans & Debt', 'Subscriptions', 'Education']);
/** Here already two of them are enough for a quiet offer. */
const LIKELY = new Set<Category>([...BILLS, 'Charity & Gifts', 'Income']);
/** The bank or the company says itself that the charge comes back, that it is a bill, or that the money is a salary. */
const SAYS_SO = /\bRECURRING\b|\bSUBSCR|\bMEMBERSHIP\b|\bCLUB (?:FEES|DUES)\b|\bGYM DUES\b|\bHOA\b/i;
const BILL = new RegExp([
  '\\b(?:AUTO|EZ)[ -]?PA?Y', '\\bE?-?BILL ?-?(?:PA?Y|PA?Y?MN?T)', '\\bUTIL(?:ITY|ITIES|S)?\\b',
  '\\b(?:ELECTRIC|ENERGY|SEWER|REFUSE|SANITATION|INTERNET)\\b', '\\b(?:WATER|GAS|POWER|PHONE|TRASH) (?:BILL|DEPT|DISTRICT|AUTHORITY)\\b'
].join('|'), 'i');
const SALARY = /\bPAYROLL\b|\bPAYRLL\b|\bDIR(?:ECT)? DEP|\bSALARY\b|\bWAGES\b|\bPENSION\b/i;

/**
 * A series together with whether it is over: charts of earlier months need those as well. `company` is there when somebody
 * knows it, and `name` is the same then. `nameToShare` needs the difference.
 */
export interface KnownSeries extends Series { stopped: boolean; company?: string }

interface Found { chain: Chain; even: Evenness; steady: boolean; older: Event[]; likely: boolean }

const middle = (numbers: readonly number[]): number => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** The same amount every time, or a new price that then stays. */
function isSteady(events: readonly Event[]): boolean {
  let changes = 0;
  for (let index = 1; index < events.length; index++) if (events[index]!.amount !== events[index - 1]!.amount) changes++;
  return changes === 0 || (events.length > 2 && changes <= events.length / 4 + 0.25);
}

/** `category` can be the guess of a small model, so the words of the bank (`says`, `bill`) count more. */
interface Facts { category: Category | undefined; person: boolean; out: boolean; says: boolean; bill: boolean; alone: boolean }

/** Two payments are little proof. They count only where nearly everything comes back, and when nothing else speaks against it. */
function enoughWithTwo({ category, says, alone }: Facts, rhythm: Rhythm, off: number): boolean {
  if (rhythm === 'weekly' || !alone) return false;
  if (rhythm === 'every two weeks') return category === 'Income' && off <= 1;
  return (says || (!!category && LIKELY.has(category))) && off <= 3;
}

/** So many days the payments may lie beside their plan, when nothing but the days and the amount speaks for a series. */
function allowedOff(count: number, short: boolean): number {
  const proof = short ? count - 3 : count - 2;
  return proof < 1 ? -1 : Math.min(3, Math.ceil(proof / (short ? 2 : 1)));
}

function steadyCounts(facts: Facts, { chain, even }: Found): boolean {
  const { category, says, person } = facts;
  const { rhythm } = chain.step;
  const count = chain.events.length;
  if (count < 2) return false;
  if (category === 'Transfer' && !(person && count > 2)) return false;
  if (count === 2) return !person && enoughWithTwo(facts, rhythm, even.off);
  const short = !!chain.step.days;
  if (category && HABITS.has(category) && !says) return !short && count > 3 && even.off <= 1;
  if (rhythm === 'weekly') return count > 3 && even.off <= 1;
  // uneven days are fine where nearly everything comes back, it is only offered more quietly
  return says || (!!category && LIKELY.has(category)) || even.off <= allowedOff(count, short);
}

function changingCounts({ category, bill, says, out, alone }: Facts, { chain, even }: Found, salary: boolean): boolean {
  const amounts = chain.events.map(event => Math.abs(event.amount));
  const usual = middle(amounts);
  const count = chain.events.length;
  if (count < 3 || even.off > chain.step.slack || amounts.some(amount => amount > usual * 4 || amount * 4 < usual)) return false;
  // hours change, and so does a salary, in any rhythm
  if (!out) return salary || category === 'Income';
  if (chain.step.days) return false;
  if (bill || (category && BILLS.has(category))) return true;
  // Without a category, three even months are mostly a bill, so the days may speak alone. With one like Health or Services
  // they are mostly chance: on 160 made-up accounts that rule gave 15 wrong ones and not a single bill more.
  if (category && category !== 'Unclear') return false;
  return (says || count > 4 || (alone && even.off <= 1)) && even.off <= 2 && amounts.every(amount => amount < usual * 2 && amount * 2 > usual);
}

/** Something besides the days speaks for a series. With a changing amount that has to be more. */
function isLikely({ bill, says, out, category }: Facts, steady: boolean): boolean {
  if (bill || (steady && says)) return true;
  return !!category && (steady || !out ? LIKELY : BILLS).has(category);
}

/** Looks for one rhythm in some payments. Few of them may stay over, or it is no rhythm but chance. */
function oneRhythm(events: readonly Event[], facts: Facts, salary: boolean): Found | null {
  let best: Found | null = null;
  for (const step of STEPS) {
    const chain = longestChain(events, step);
    if (!chain || chain.events.length < 2) continue;
    const count = chain.events.length;
    const start = events.indexOf(chain.events[0]!);
    const over = events.length - start - count;
    if (over > count / 6 || chain.missed > count / 5 || (best && count <= best.chain.events.length)) continue;
    const before = events.slice(0, start);
    const earlier = before.length > 1 ? longestChain(before, step) : null;
    const older = earlier && earlier.events.length > 1 && earlier.events.length >= before.length * 0.8 ? earlier.events : [];
    if (before.length - older.length > count / 2) continue;
    const steady = isSteady(chain.events);
    const found: Found = { chain, even: evenness(chain), steady, older, likely: salary || isLikely(facts, steady) };
    const alone = { ...facts, alone: facts.alone && events.length === count };
    if (found.steady ? steadyCounts(alone, found) : changingCounts(alone, found, salary)) best = found;
  }
  return best;
}

/** The price went up: the first payment with an amount that was never there before, right when one was due. */
function withNewPrice(found: Found, left: readonly Event[]): Found {
  let current = found;
  for (;;) {
    const last = current.chain.events[current.chain.events.length - 1]!;
    const next = left.find(event => event.day > last.day && Math.abs(event.day - current.even.next) <= current.chain.step.slack
      && Math.abs(event.amount) < Math.abs(last.amount) * 1.5 && Math.abs(event.amount) * 1.5 > Math.abs(last.amount)
      && (event.amount === last.amount || !left.some(other => other.amount === event.amount && other.day <= last.day)));
    if (!next || !current.steady) return current;
    const { chain } = current;
    const longer: Chain = { ...chain, events: [...chain.events, next], at: [...chain.at, (chain.at[chain.at.length - 1] ?? 0) + 1] };
    current = { ...current, chain: longer, even: evenness(longer) };
  }
}

/** All rhythms in the payments of one merchant: first all of them together, then amount by amount. */
function allRhythms(events: Event[], facts: Facts, salary: boolean): Found[] {
  const all = oneRhythm(events, facts, salary);
  if (all) return [all];
  const amounts = new Map<Cents, Event[]>();
  for (const event of events) amounts.set(event.amount, [...(amounts.get(event.amount) ?? []), event]);
  if (amounts.size === 1) return [];
  const found: Found[] = [];
  const used = new Set<Event>();
  const byStart = [...amounts.values()].filter(same => same.length > 1).sort((a, b) => a[0]!.day - b[0]!.day);
  for (const same of byStart) {
    const free = same.filter(event => !used.has(event));
    const one = free.length > 1 ? oneRhythm(free, { ...facts, alone: false }, false) : null;
    if (!one) continue;
    const whole = withNewPrice(one, events.filter(event => !used.has(event) && !one.chain.events.includes(event)));
    [...whole.chain.events, ...whole.older].forEach(event => used.add(event));
    found.push(whole);
  }
  const rest = events.filter(event => !used.has(event));
  const last = found.length && rest.length > 2 ? oneRhythm(rest, { ...facts, alone: false }, salary) : null;
  return last ? [...found, last] : found;
}

/** The same amount twice within a day is one payment that was taken twice, not a step of the rhythm. */
function eventsOf(rows: readonly Transaction[], group: readonly number[]): Event[] {
  const events = group.map(row => ({ row, day: numberOf(rows[row]!.date), amount: rows[row]!.amount }))
    .sort((a, b) => a.day - b.day || a.amount - b.amount);
  return events.filter((event, index) => {
    for (let before = index - 1; before >= 0 && event.day - events[before]!.day <= 1; before--) {
      if (events[before]!.amount === event.amount) return false;
    }
    return true;
  });
}

/** The category most of the lines have. */
export function mainCategory(rows: readonly Transaction[], group: readonly number[]): Category | undefined {
  const counts = new Map<Category, number>();
  for (const row of group) {
    const category = rows[row]!.category;
    if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Rows by their key, with the numbers of the rows. */
export function byKey(rows: readonly Transaction[], wanted: (row: Transaction) => boolean): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  rows.forEach((row, index) => {
    if (!row.amount || !wanted(row)) return;
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(index);
    else groups.set(key, [index]);
  });
  return groups;
}

/** Keys that can hold a series. Cash, checks, interest and money between own accounts cannot. */
function canComeBack(key: string, category: Category | undefined, out: boolean): boolean {
  const kind = kindOfKey(key);
  if (kind === 'nobody' || category === 'Cash & ATM') return false;
  if (kind === 'bank') return key === 'BANK FEE' && out;
  if (category === 'Transfer') return kind === 'person';
  // money back from a shop is no income
  return out ? category !== 'Income' : !category || category === 'Income' || category === 'Unclear';
}

function rhythmsOf(rows: readonly Transaction[], key: string, group: readonly number[]): Found[] {
  const category = mainCategory(rows, group);
  const out = rows[group[0]!]!.amount < 0;
  if (group.length < 2 || !canComeBack(key, category, out)) return [];
  const events = eventsOf(rows, group);
  const share = (pattern: RegExp): boolean => group.filter(row => pattern.test(bankWords(rows[row]!))).length > group.length / 2;
  const bill = out && share(BILL);
  const facts: Facts = { category, person: kindOfKey(key) === 'person', out, bill, says: bill || (out && share(SAYS_SO)), alone: true };
  const salary = !out && share(SALARY);
  const found = allRhythms(events, facts, salary);
  const accounts = new Set(group.map(row => rows[row]!.accountId));
  if (found.length || accounts.size < 2) return found;
  // two people can pay the same company, each from an account of their own
  return [...accounts].flatMap(account => allRhythms(events.filter(event => rows[event.row]!.accountId === account), facts, salary));
}

/** The last day the file of each account knows about. After that, a missing payment says nothing. */
export function lastDays(rows: readonly Transaction[]): Map<string, Day> {
  const last = new Map<string, Day>();
  for (const row of rows) if (row.date > (last.get(row.accountId) ?? '')) last.set(row.accountId, row.date);
  return last;
}

/** Weekends are taken into account already, so days that still lie further apart than this are uneven. */
const EVEN = 2;
/** After so many days without a new file, nobody knows whether a series still goes on. */
const OLD_FILE = 92;
/** True when the payment after the last one is so late that no more will come. `known` is the last day its file knows about. */
export const isOver = (next: number, rhythm: Rhythm, today: number, known: number): boolean =>
  Math.min(today, known) > next + PATIENCE[rhythm] || today > Math.max(known + OLD_FILE, next + PATIENCE[rhythm]);

function toSeries(rows: readonly Transaction[], key: string, found: Found, today: number, known: number): KnownSeries {
  const { chain, even, steady } = found;
  const events = [...found.older, ...chain.events];
  const last = events[events.length - 1]!;
  const row = rows[last.row]!;
  const count = chain.events.length;
  const category = mainCategory(rows, events.map(event => event.row));
  const { rhythm } = chain.step;
  const over = isOver(even.next, rhythm, today, known);
  return {
    key, name: row.company || plainName(row.description), ...(row.company ? { company: row.company } : {}), rhythm,
    amount: steady ? last.amount : middle(events.slice(-12).map(event => event.amount)), varies: !steady,
    ...(category ? { category } : {}), rowIds: events.map(event => rows[event.row]!.id), last: row.date,
    next: dayOf(over ? even.next : rollOn(even.next, chain.step, today)),
    // three visits to a place of any kind can still be chance, three bills are not
    sure: count > (found.likely ? 2 : 3) && even.off <= EVEN && chain.missed === 0, stopped: over
  };
}

/** Every charge and income that came back, also those that are over. For the charts of earlier months. */
export function everySeries(rows: readonly Transaction[], today: Day): KnownSeries[] {
  const last = lastDays(rows);
  const now = numberOf(today);
  const all: KnownSeries[] = [];
  const taken = new Set<string>();
  for (const out of [true, false]) {
    for (const [key, group] of byKey(rows, row => row.amount < 0 === out)) {
      const firstDay = ({ older, chain }: Found): number => (older[0] ?? chain.events[0]!).day;
      for (const one of rhythmsOf(rows, key, group).sort((a, b) => firstDay(a) - firstDay(b))) {
        const [start, end] = [one.older[0] ?? one.chain.events[0]!, one.chain.events[one.chain.events.length - 1]!];
        const series = toSeries(rows, key, one, now, numberOf(last.get(rows[end.row]!.accountId) ?? today));
        // one company can take two charges: a later one gets its first amount into the key, so a mark counts for one of them
        if (taken.has(key)) series.key = `${key} ${Math.abs(start.amount)}`;
        taken.add(series.key);
        all.push(series);
      }
    }
  }
  return all.sort((a, b) => (a.next < b.next ? -1 : a.next > b.next ? 1 : a.amount - b.amount));
}

/** Charges and incomes that come back and go on. `today` decides which ones have stopped. */
export function findSeries(rows: readonly Transaction[], today: Day): Series[] {
  return everySeries(rows, today).filter(series => !series.stopped).map(({ stopped, ...series }) => {
    void stopped;
    return series;
  });
}
