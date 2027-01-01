import { REST, countedAs, keyOf, plainName, sidesInStep, sidesOf, sourcesOf } from '../../domain/finance/find';
import type { Account, Category, Day, DaySquare, FlowEnd, Follow, Part, PartInside, Step, Stretch, Transaction } from '../../domain/finance/types';
import { accountWords, dayWords, monthOf, monthWords, yearOf } from './words';

/** Lines whose category nobody knows. */
export const NO_CATEGORY = 'none';

/** Categories of spending: these, or all but these. */
interface Kinds {
  categories: Category[];
  but?: boolean;
}

/** Merchants by their key: these, or all but these. */
interface Merchants {
  keys: string[];
  but?: boolean;
}

/** One thing that a chart or a line leads to. The functions `linesOf…` below make it from what a chart has drawn. */
export type Only =
  | { by: 'in' }
  | { by: 'out' }
  /** One part of 'Where it went'. */
  | ({ by: 'bar'; name: string } & Kinds)
  /** One company, or all the others, inside a part of 'Where it went'. */
  | { by: 'inside'; name: string; part: Kinds; merchants: Merchants }
  /** Where money came from: one source of 'Money flow', or all the others. */
  | { by: 'source'; name: string; merchants: Merchants }
  /** One week or month of 'In and out': all that came in or went out in it, or one of the two. */
  | { by: 'step'; from: Day; to: Day; isMonth: boolean; side?: 'in' | 'out' }
  /** One day: what was spent on it, or what the line of 'Over time' follows. */
  | { by: 'day'; day: Day; follow?: Follow }
  /** All lines of one merchant in one year. */
  | { by: 'merchant'; key: string; name: string; year: string }
  /** Certain lines, whatever month they are from. */
  | { by: 'rows'; ids: string[]; name: string };

const kindsOf = (part: Part, parts: readonly Part[]): Kinds =>
  part.category || part.label !== REST
    ? { categories: [part.category ?? 'Unclear'] }
    : { categories: parts.filter((one) => one !== part && one.label !== REST).map((one) => one.category ?? 'Unclear'), but: true };

const merchantsOf = (one: { key?: string }, all: ReadonlyArray<{ key?: string }>): Merchants =>
  one.key !== undefined ? { keys: [one.key] } : { keys: all.flatMap(({ key }) => (key === undefined ? [] : [key])), but: true };

/** The lines of a part of 'Where it went'. `parts` are all that were drawn with it. */
export const linesOfPart = (part: Part, parts: readonly Part[]): Only => ({ by: 'bar', name: part.label, ...kindsOf(part, parts) });

/** The lines of one company inside a part. */
export const linesInside = (inside: PartInside, part: Part, parts: readonly Part[]): Only =>
  ({ by: 'inside', name: `${inside.label}, ${part.label}`, part: kindsOf(part, parts), merchants: merchantsOf(inside, part.inside) });

/** The lines of one week or month. `side` when only one of the two columns is meant. */
export const linesOfStep = ({ from, to, isMonth }: Step, side?: 'in' | 'out'): Only => ({ by: 'step', from, to, isMonth, ...(side ? { side } : {}) });

/** The lines of one day. */
export const linesOfDay = ({ day }: Pick<DaySquare, 'day'>, follow?: Follow): Only => ({ by: 'day', day, ...(follow ? { follow } : {}) });

/** The lines of one end of 'Money flow'. 'Left' and 'From before' have none of their own. */
export function linesOfEnd(end: FlowEnd, { sources, uses }: { sources: readonly FlowEnd[]; uses: readonly FlowEnd[] }): Only | null {
  if (end.kind === 'source') return { by: 'source', name: end.label === REST ? 'Other money in' : `From ${end.label}`, merchants: merchantsOf(end, sources.filter(({ kind }) => kind === 'source')) };
  if (end.kind !== 'use') return null;
  const named = uses.filter(({ kind, label }) => kind === 'use' && label !== REST).map(({ category }) => category ?? 'Unclear');
  return { by: 'bar', name: end.label, ...(end.label === REST ? { categories: named, but: true } : { categories: [end.category ?? 'Unclear'] }) };
}

/** What the list of lines shows. Empty words and no `only` mean all lines of the month. */
export interface Shown {
  find: string;
  account: string;
  category: Category | typeof NO_CATEGORY | '';
  only: Only | null;
}

export const ALL: Shown = { find: '', account: '', category: '', only: null };

export const isAll = ({ find, account, category, only }: Shown): boolean => !find.trim() && !account && !category && !only;

/** 'Unclear' is saved, but it says nothing, so it counts as no category. */
export const knownCategory = ({ category }: Pick<Transaction, 'category'>): Category | undefined =>
  category === 'Unclear' ? undefined : category;

/** What one of our models said about a line, and not the bank, a list or the person. Only this gets stars. */
export const isGuessedName = ({ company, companyBy }: Transaction): boolean => companyBy === 'model' && Boolean(company);
export const isGuessedKind = (row: Transaction): boolean => row.categoryBy === 'model' && knownCategory(row) !== undefined;

export const nameOf = (row: Transaction): string => row.company || plainName(row.description);

/** The time a list is about: one month as '2026-12', or a stretch. */
type Time = string | Span;
type Span = Pick<Stretch, 'from' | 'to'>;

const spanOf = (time: Time): Span => (typeof time === 'string' ? { from: `${time}-01`, to: `${time}-31` } : time);

const has = <T>(all: readonly T[], one: T, but?: boolean): boolean => all.includes(one) !== Boolean(but);

/** What is counted by the same rules as the numbers of the charts, so what a chart leads to adds up to what it showed. */
type Counting = Exclude<Only, { by: 'merchant' | 'rows' | 'source' }>;

/** The sides that the chart itself has counted with. A square counts its day alone, the line of 'Over time' the whole stretch. */
function sidesFor(rows: readonly Transaction[], span: Span, only: Counting): typeof countedAs {
  if (only.by === 'step') return sidesInStep(rows, span, only);
  return sidesOf(rows, only.by === 'day' && !only.follow ? { from: only.day, to: only.day } : span);
}

function isInTime({ date }: Transaction, only: Counting): boolean {
  if (only.by === 'day') return date === only.day;
  return only.by !== 'step' || (date >= only.from && date <= only.to);
}

function isOnSide(row: Transaction, only: Counting, counted: ReturnType<typeof countedAs>): boolean {
  const isOn = (side: Follow = 'left') => (side === 'left' ? counted.as !== 'neither' : counted.as === side);
  const isSpentOn = ({ categories, but }: Kinds) => counted.as === 'out' && has(categories, counted.category, but);
  const isAmong = ({ keys, but }: Merchants) => has(keys, keyOf(row), but);
  switch (only.by) {
    case 'in':
    case 'out': return isOn(only.by);
    case 'bar': return isSpentOn(only);
    case 'inside': return isSpentOn(only.part) && isAmong(only.merchants);
    case 'step': return isOn(only.side);
    case 'day': return isOn(only.follow ?? 'out');
  }
}

/** Which lines a chart or a line leads to. */
function fitting(rows: readonly Transaction[], time: Time, only: Only | null): (row: Transaction) => boolean {
  if (only?.by === 'merchant') return (row) => yearOf(row.date) === only.year && keyOf(row) === only.key;
  if (only?.by === 'rows') return ({ id }) => only.ids.includes(id);
  const span = spanOf(time);
  const isHere = ({ date }: Transaction) => date >= span.from && date <= span.to;
  if (!only) return isHere;
  if (only.by === 'source') {
    const sourceOf = sourcesOf(rows, span);
    return (row) => {
      const source = isHere(row) ? sourceOf(row) : undefined;
      return source !== undefined && has(only.merchants.keys, source, only.merchants.but);
    };
  }
  const sideOf = sidesFor(rows, span, only);
  return (row) => isHere(row) && isInTime(row, only) && isOnSide(row, only, sideOf(row));
}

function hasWords(row: Transaction, words: string[]): boolean {
  const all = [row.company, row.description, row.memo, row.note, row.category, row.checkNumber, (Math.abs(row.amount) / 100).toFixed(2)]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => all.includes(word));
}

/** The lines to show, newest first. */
export function pick(rows: readonly Transaction[], time: Time, { find, account, category, only }: Shown): Transaction[] {
  // '$1,204.50' is found as well as '1204.50'.
  const words = find.toLowerCase().replace(/\$|(?<=\d),(?=\d{3})/g, '').split(/\s+/).filter(Boolean);
  const isWanted = fitting(rows, time, only);
  return rows
    .filter((row) =>
      isWanted(row) &&
      (!account || row.accountId === account) &&
      (!category || (knownCategory(row) ?? NO_CATEGORY) === category) &&
      (!words.length || hasWords(row, words)))
    // Two lines of one day keep the order of the bank.
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

/** 'Week of Dec 7', and 'Oct 1 to 4' for a week that the stretch has cut. */
function weekWords(from: Day, to: Day): string {
  if (from === to) return dayWords(from);
  return Date.parse(to) - Date.parse(from) === 6 * 86_400_000 ? `Week of ${dayWords(from)}` : `${dayWords(from)} to ${Number(to.slice(8))}`;
}

const DAY_WORDS: Record<Follow, string> = { out: 'Spent on', in: 'Came in on', left: 'In and out on' };

function onlyWords(only: Only): string {
  switch (only.by) {
    case 'in': return 'Money in';
    case 'out': return 'Money out';
    case 'day': return `${DAY_WORDS[only.follow ?? 'out']} ${dayWords(only.day)}`;
    case 'step': return [only.isMonth ? monthWords(monthOf(only.from)) : weekWords(only.from, only.to), only.side && (only.side === 'in' ? 'money in' : 'money out')].filter(Boolean).join(', ');
    case 'merchant': return `${only.name} in ${only.year}`;
    case 'bar':
    case 'inside':
    case 'source':
    case 'rows': return only.name;
  }
}

/** The heading above the list: what it shows right now. */
export function shownWords({ find, account, category, only }: Shown, accounts: readonly Account[]): string {
  const from = accounts.find(({ id }) => id === account);
  const words = [
    only && onlyWords(only),
    category === NO_CATEGORY ? 'No category' : category,
    from && accountWords(from),
    find.trim() && `“${find.trim()}”`
  ].filter(Boolean);
  return words.length ? words.join(', ') : 'All lines';
}

/** What stays when another month or length of time is chosen. A day or a merchant belongs to what was open before. */
export const forNewStretch = (shown: Shown): Shown =>
  shown.only && shown.only.by !== 'in' && shown.only.by !== 'out' ? { ...shown, only: null } : shown;

/** The old name, until the page uses the new one. */
export const forNewMonth = forNewStretch;

/** A place without the names that 'Everything else' leaves out: they can change while its lines are open. */
const placeWords = (only: Only): string => JSON.stringify(only, function (this: { but?: boolean }, key: string, value: unknown) {
  return this.but && (key === 'categories' || key === 'keys') ? undefined : value;
});

/** True when both lead to the same place, so that a chart can mark the part whose lines are shown. */
export const isLedFrom = (only: Only | null, other: Only | null): boolean => only !== null && other !== null && placeWords(only) === placeWords(other);
