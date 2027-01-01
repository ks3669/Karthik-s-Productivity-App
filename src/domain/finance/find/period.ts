import type {
  Category, Cents, Day, DaySquare, Flow, FlowEnd, Follow, InOut, Part, PartInside, Period, RunningDay, Step, Stretch, StretchSum, Transaction
} from '../types';
import { dayOf, daysIn, monthPlus, numberOf } from './days';
import { keyOf, plainName } from './merchant';
import { Purse, REST, countedAs, labelOf, sidesOf, slicesOf, type Counted } from './sums';

/**
 * The numbers for the time the page shows: one month, or the 3, 6 or 12 months that end with it. A chart only draws
 * them and never counts anything itself. What a chart leads to must add up to what it showed.
 *
 * Money back from a shop takes away from what was spent there, and the whole stretch is counted as one. A coat bought in
 * November and given back in December is no spending in a view that has both months.
 */

const MONTHS: Record<Period, number> = { month: 1, '3m': 3, '6m': 6, year: 12 };

const firstDay = (month: string): Day => `${month}-01`;
const lastDay = (month: string): Day => `${month}-${String(daysIn(month)).padStart(2, '0')}`;

const span = (last: string, count: number) => {
  const months = Array.from({ length: count }, (_, index) => monthPlus(last, index - count + 1));
  return { months, from: firstDay(months[0] ?? last), to: lastDay(last) };
};

/** The stretch that ends with `month`, and the same number of months right before it. */
export function stretchOf(month: string, period: Period): Stretch {
  const count = MONTHS[period];
  return { period, ...span(month, count), before: span(monthPlus(month, -count), count) };
}

interface Time { from: Day; to: Day }

const within = (rows: readonly Transaction[], { from, to }: Time): Transaction[] => rows.filter(({ date }) => date >= from && date <= to);

function purseOf(rows: Iterable<Transaction>): Purse {
  const purse = new Purse();
  for (const row of rows) purse.add(row);
  return purse;
}

const inOut = ({ in: into, out }: { in: Cents; out: Cents }): InOut => ({ in: into, out, left: into - out });

/** So many days at the start of a file can be quiet, and the month still counts as whole. */
const QUIET_START = 7;

/** The first day of each account. */
function firstDays(rows: readonly Transaction[]): Map<string, Day> {
  const first = new Map<string, Day>();
  for (const { accountId, date } of rows) if (date < (first.get(accountId) ?? '9')) first.set(accountId, date);
  return first;
}

const accountsOf = (rows: readonly Transaction[]): string[] => [...new Set(rows.map(({ accountId }) => accountId))];

/**
 * The day on which the lines begin, when that is later than the stretch does, for 'Your lines begin on Oct 1, 2026.' Nothing when
 * they reach back far enough. Nobody took in a statement for the days before, so they are not days without spending.
 * It is the oldest line of all accounts that have a line in the stretch.
 */
export function linesBegin(rows: readonly Transaction[], stretch: Time): Day | undefined {
  const first = firstDays(rows);
  const here = accountsOf(within(rows, stretch));
  const begin = here.map(account => first.get(account) ?? '').sort()[0];
  return begin && begin > stretch.from ? begin : undefined;
}

/** The accounts that matter for a comparison. One that only moved own money does not, because such lines count nowhere. */
const accountsCounted = (rows: readonly Transaction[], { to, before }: Stretch): string[] =>
  accountsOf(within(rows, { from: before.from, to }).filter(row => countedAs(row).as !== 'neither'));

/**
 * The lines of the time before, or none when they would compare badly. Somebody who took in three months has nothing
 * to compare six months with. An account that only begins later would make the time before look cheap, and one that has
 * no line now, like a card not taken in yet, would make this time look cheap.
 */
function linesBefore(rows: readonly Transaction[], stretch: Stretch): Transaction[] {
  const first = firstDays(rows);
  const here = new Set(accountsOf(within(rows, stretch)));
  const latest = dayOf(numberOf(stretch.before.from) + QUIET_START);
  const isInBoth = (account: string) => here.has(account) && (first.get(account) ?? '9') < latest;
  return accountsCounted(rows, stretch).every(isInBoth) ? within(rows, stretch.before) : [];
}

/** The lines of an account can end so many days before the stretch does, and it still counts as whole. */
const QUIET_END = 3;

/**
 * Whether the lines of each account go on to the end of the stretch. One card whose statement closed on the 10th is enough to
 * make this time look cheap.
 */
function isWhole(rows: readonly Transaction[], stretch: Stretch): boolean {
  const end = dayOf(numberOf(stretch.to) - QUIET_END);
  const goingOn = new Set(accountsOf(rows.filter(({ date }) => date >= end)));
  const accounts = accountsCounted(rows, stretch);
  return accounts.length > 0 && accounts.every(account => goingOn.has(account));
}

/** The lines to compare the whole stretch with, or none when it is not whole itself. Ten days of December say nothing next to a whole November. */
const linesToCompare = (rows: readonly Transaction[], stretch: Stretch): Transaction[] => (isWhole(rows, stretch) ? linesBefore(rows, stretch) : []);

/**
 * Money in, money out and what is left, for the stretch and for the time before it. A stretch that is still going on, or
 * that was only taken in half, has no time before it here.
 */
export function stretchSum(rows: readonly Transaction[], stretch: Stretch): StretchSum {
  const before = linesToCompare(rows, stretch);
  return { ...inOut(purseOf(within(rows, stretch))), ...(before.length ? { before: inOut(purseOf(before)) } : {}) };
}

interface Group { key: string; label: string; amount: Cents; count: number }

const biggestFirst = (a: Group, b: Group): number => b.amount - a.amount || (a.key < b.key ? -1 : 1);

/** What was paid at each company, or what each one paid. `way` is -1 for money out and 1 for money in, so amounts are positive. */
function byCompany(rows: Iterable<Transaction>, way: 1 | -1): Group[] {
  const groups = new Map<string, Transaction[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups].map(([key, lines]): Group => {
    // as in the list: the company when it is known, and else what the bank wrote
    const named = lines.find(({ company }) => company) ?? lines[lines.length - 1];
    return {
      key,
      label: named?.company || plainName(named?.description ?? ''),
      amount: lines.reduce((sum, { amount }) => sum + amount * way, 0),
      count: lines.filter(({ amount }) => amount * way > 0).length
    };
  }).sort(biggestFirst);
}

/**
 * The biggest `most` and one for all the others. All amounts are above zero and add up to the whole. When more came back
 * from a small company than all the others took, the smallest named ones go to the others as well, until it fits.
 */
function biggest<G extends Group>(groups: G[], most: number): { named: G[]; rest: Pick<Group, 'amount' | 'count'> } {
  const sum = (some: Group[]) => some.reduce((all, { amount, count }) => ({ amount: all.amount + amount, count: all.count + count }), { amount: 0, count: 0 });
  // one that is left over alone keeps its name
  let end = groups.length === most + 1 && (groups[most]?.amount ?? 0) > 0 ? most + 1 : most;
  end = Math.min(end, groups.filter(({ amount }) => amount > 0).length);
  let rest = sum(groups.slice(end));
  while (rest.amount < 0 && end > 0) rest = sum(groups.slice(--end));
  return { named: groups.slice(0, end), rest };
}

/** So many companies stand inside a category before the others are one. */
const INSIDE = 7;

function insideOf(rows: Transaction[], most: number): PartInside[] {
  const { named, rest } = biggest(byCompany(rows, -1), most);
  const whole = named.reduce((sum, { amount }) => sum + amount, rest.amount);
  const all: PartInside[] = named.map(one => ({ ...one, share: one.amount / whole }));
  if (rest.amount > 0) all.push({ label: REST, ...rest, share: rest.amount / whole });
  return all;
}

/**
 * Spending by category, biggest first, at most `most` of them and then 'Everything else'. Each has its companies in the same way, at
 * most `companies` of them. A phone has room for fewer boxes, so it asks for fewer.
 */
export function partsOf(rows: readonly Transaction[], stretch: Stretch, most = 7, companies = INSIDE): Part[] {
  const here = within(rows, stretch);
  const purse = purseOf(here);
  const slices = slicesOf(purse, most);
  const named = new Map<Category, number>();
  slices.forEach(({ label, category }, index) => { if (label !== REST) named.set(category ?? 'Unclear', index); });
  // A category that adds up to nothing has no slice. Its lines belong to the others, and when there are none, to no slice.
  const others = slices.findIndex(({ label }) => label === REST);
  const lines: Transaction[][] = slices.map(() => []);
  for (const row of here) {
    const side = purse.sideOf(row);
    if (side.as === 'out') lines[named.get(side.category) ?? others]?.push(row);
  }
  return slices.map((slice, index) => {
    const own = lines[index] ?? [];
    return { ...slice, count: own.filter(({ amount }) => amount < 0).length, inside: insideOf(own, companies) };
  });
}

/** The weeks of a stretch, Monday to Sunday. The first and the last one can be shorter, so no day of another month is in them. */
function weeksOf({ from, to }: Time): Time[] {
  const weeks: Time[] = [];
  const end = numberOf(to);
  // day 0 was a Thursday
  for (let day = numberOf(from); day <= end;) {
    const sunday = Math.min(end, day + 6 - ((day + 3) % 7));
    weeks.push({ from: dayOf(day), to: dayOf(sunday) });
    day = sunday + 1;
  }
  return weeks;
}

/** What the lines of one step add up to on each side. Below zero when more came back in the step than was spent in it. */
type Sides = Record<Counted['as'], Cents>;

const addTo = (sides: Sides, { as }: Counted, { amount }: Transaction): void => { sides[as] += as === 'out' ? -amount : amount; };

/**
 * In and out step by step, oldest first: weeks for a month and for 3 months, months for 6 months and a year.
 * A line stands on the side where the whole stretch has it, so the steps add up to the stretch. Only when more came back in
 * one step than was spent in it, the rest is money in there, as everywhere. What is left always adds up.
 */
export function stepsOf(rows: readonly Transaction[], stretch: Stretch): Step[] {
  const isMonth = stretch.months.length > 3;
  const times = isMonth ? stretch.months.map(month => ({ from: firstDay(month), to: lastDay(month) })) : weeksOf(stretch);
  const here = within(rows, stretch);
  const purse = purseOf(here);
  const steps = times.map(time => ({ time, sides: { in: 0, out: 0, neither: 0 } }));
  const stepOn = new Map<Day, Sides | undefined>();
  for (const row of here) {
    if (!stepOn.has(row.date)) stepOn.set(row.date, steps.find(({ time }) => row.date <= time.to)?.sides);
    const sides = stepOn.get(row.date);
    if (sides) addTo(sides, purse.sideOf(row), row);
  }
  return steps.map(({ time, sides }) => ({
    ...time, isMonth,
    ...inOut({ in: Math.max(0, sides.in) + Math.max(0, -sides.out), out: Math.max(0, sides.out) + Math.max(0, -sides.in) })
  }));
}

/** On which side of its step each line stands, so that the lines behind a column add up to it. */
export function sidesInStep(rows: readonly Transaction[], stretch: Time, step: Time): (row: Transaction) => Counted {
  const sideOf = sidesOf(rows, stretch);
  const sides: Sides = { in: 0, out: 0, neither: 0 };
  for (const row of within(rows, step)) addTo(sides, sideOf(row), row);
  return row => {
    const counted = sideOf(row);
    if (counted.as === 'out' && sides.out < 0) return { as: 'in' };
    return counted.as === 'in' && sides.in < 0 ? { as: 'out', category: 'Unclear' } : counted;
  };
}

function linesByDay(rows: Iterable<Transaction>): Map<Day, Transaction[]> {
  const days = new Map<Day, Transaction[]>();
  for (const row of rows) {
    const list = days.get(row.date);
    if (list) list.push(row);
    else days.set(row.date, [row]);
  }
  return days;
}

/** What each of so many days from `from` on adds to what the line follows. Each line stands on the side where the whole time has it. */
function addedOf(rows: readonly Transaction[], from: Day, days: number, follow: Follow): Cents[] {
  const first = numberOf(from);
  const purse = purseOf(rows);
  const byDay = linesByDay(rows);
  return Array.from({ length: days }, (_, index) => {
    const sides: Sides = { in: 0, out: 0, neither: 0 };
    byDay.get(dayOf(first + index))?.forEach(row => addTo(sides, purse.sideOf(row), row));
    return follow === 'left' ? sides.in - sides.out : sides[follow];
  });
}

function sumsSoFar(added: readonly Cents[]): Cents[] {
  let sum = 0;
  return added.map(cents => (sum += cents));
}

const lengthOf = ({ from, to }: Time): number => numberOf(to) - numberOf(from) + 1;

/** How many days of the stretch are known. Some banks date a line a day ahead, and then that day counts as well. */
function knownDays(here: readonly Transaction[], { from, to }: Time, today: Day): number {
  const last = here.reduce((day, { date }) => (date > day ? date : day), today);
  return Math.max(0, lengthOf({ from, to: last < to ? last : to }));
}

/**
 * The running sum of what the line follows, for every day of the stretch. On its last day it is the number on top of the
 * page. 'Money out' can go down, and even start below zero, on a day when a shop paid something back.
 *
 * While the stretch is still going on, the time before it is there up to the same day. Once it is over, both stand side by
 * side as a whole, so the time before is only there when the numbers on top compare as well.
 */
export function runningOf(rows: readonly Transaction[], stretch: Stretch, follow: Follow, today: Day): RunningDay[] {
  const here = within(rows, stretch);
  const added = addedOf(here, stretch.from, knownDays(here, stretch, today), follow);
  const isOver = today > stretch.to;
  const earlier = isOver ? linesToCompare(rows, stretch) : linesBefore(rows, stretch);
  const [now, before] = [sumsSoFar(added), earlier.length ? sumsSoFar(addedOf(earlier, stretch.before.from, lengthOf(stretch.before), follow)) : []];
  const first = numberOf(stretch.from);
  return Array.from({ length: lengthOf(stretch) }, (_, index) => {
    const [total, was] = [now[index], before[index]];
    return { day: dayOf(first + index), ...(total === undefined ? {} : { total }), ...(was === undefined ? {} : { before: was }), added: added[index] ?? 0 };
  });
}

/** So many sources of money have a name of their own. Nearly everybody has one or two. */
const SOURCES = 5;

/** The key of a source that is a whole category. No merchant has small letters in its key. */
const keyOfTurned = (category: Category): string => `CATEGORY ${category}`;

/**
 * Which source each line of money in belongs to, by its key. Nothing for all other lines. Mostly it is the one who paid. But when
 * more came back in a category than was spent on it, its purchases stand on this side as well, and only the category as a
 * whole says what came in. With one company in it, the company is the better name.
 */
function sourcesIn(here: readonly Transaction[]): (row: Transaction) => string | undefined {
  const purse = purseOf(here);
  const turned = new Map<Category, Set<string>>();
  const turnedOf = (row: Transaction): Category | undefined => {
    const counted = countedAs(row);
    return counted.as === 'out' ? counted.category : undefined;
  };
  const isIn = (row: Transaction): boolean => purse.sideOf(row).as === 'in';
  for (const row of here) {
    const category = isIn(row) ? turnedOf(row) : undefined;
    if (category) turned.set(category, (turned.get(category) ?? new Set()).add(keyOf(row)));
  }
  return row => {
    if (!isIn(row)) return undefined;
    const category = turnedOf(row);
    return category && (turned.get(category)?.size ?? 0) > 1 ? keyOfTurned(category) : keyOf(row);
  };
}

/** The same for a list: the source of each line in a stretch, as `flowOf` has counted it. */
export const sourcesOf = (rows: readonly Transaction[], stretch: Time): (row: Transaction) => string | undefined => sourcesIn(within(rows, stretch));

/** All sources, the biggest first. */
function sourceGroups(here: readonly Transaction[]): Array<Group & { category?: Category }> {
  const sourceOf = sourcesIn(here);
  const turned = new Map<Category, Group & { category: Category }>();
  const others: Transaction[] = [];
  for (const row of here) {
    const key = sourceOf(row);
    if (key === undefined) continue;
    const counted = countedAs(row);
    if (counted.as !== 'out' || key !== keyOfTurned(counted.category)) {
      others.push(row);
      continue;
    }
    const { category } = counted;
    const group = turned.get(category) ?? { key, category, label: labelOf(category), amount: 0, count: 0 };
    group.amount += row.amount;
    if (row.amount > 0) group.count++;
    turned.set(category, group);
  }
  return [...byCompany(others, 1), ...turned.values()].sort(biggestFirst);
}

/** Where the money came from and where it went: at most `most` uses and then 'Everything else', and the same for the sources. */
export function flowOf(rows: readonly Transaction[], stretch: Stretch, most = 7): Flow {
  const here = within(rows, stretch);
  const purse = purseOf(here);
  const [into, out] = [purse.in, purse.out];
  const { named, rest } = biggest(sourceGroups(here), SOURCES);
  const sources: FlowEnd[] = named.map(({ label, amount, key, category }) => ({ label, amount, kind: 'source', key, ...(category ? { category } : {}) }));
  if (rest.amount > 0) sources.push({ label: REST, amount: rest.amount, kind: 'source' });
  const uses: FlowEnd[] = slicesOf(purse, most).map(({ label, amount, category }) => ({ label, amount, kind: 'use', ...(category ? { category } : {}) }));
  if (out > into) sources.push({ label: 'More than came in', amount: out - into, kind: 'from before' });
  if (into > out) uses.push({ label: 'Left', amount: into - out, kind: 'left' });
  return { total: Math.max(into, out), sources, uses };
}

/**
 * How dark a day is, by its amount next to the biggest day: 1 up to a 16th of it, 2 up to a quarter, 3 up to 9 of 16 parts, and 4 above.
 * The steps grow on purpose. With even ones the day of the rent would give nearly all other days the same lightest square.
 */
const levelOf = (out: Cents, most: Cents): DaySquare['level'] =>
  out <= 0 ? 0 : ([1, 2, 3] as const).find(level => 16 * out <= level * level * most) ?? 4;

/**
 * Every day of the stretch with what went out on it, less what shops paid back on it. It begins with the first line, when that is
 * later than the stretch, and ends with today: of the other days nobody knows anything. All days together are 'Out'.
 * Only when more came back in a category than was spent on it, they are not: 'Out' leaves that category away, but what was
 * bought on a day stays there, or the day of a big purchase would look empty.
 */
export function daysOf(rows: readonly Transaction[], stretch: Stretch, today: Day): DaySquare[] {
  const here = within(rows, stretch);
  const byDay = linesByDay(here);
  const known = { from: linesBegin(rows, stretch) ?? stretch.from, to: stretch.to };
  const from = numberOf(known.from);
  const days = Array.from({ length: knownDays(here, known, today) }, (_, index) => {
    const day = dayOf(from + index);
    const lines = (byDay.get(day) ?? []).filter(row => countedAs(row).as === 'out');
    return { day, out: lines.reduce((sum, { amount }) => sum - amount, 0), count: lines.filter(({ amount }) => amount < 0).length };
  });
  const most = Math.max(0, ...days.map(({ out }) => out));
  return days.map(one => ({ ...one, level: levelOf(one.out, most) }));
}
