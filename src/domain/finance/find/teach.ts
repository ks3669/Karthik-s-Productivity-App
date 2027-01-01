import type { Category, FinanceData, Guess, OwnRule, SeriesMark, Transaction } from '../types';
import { keyOf, kindOfKey, merchantKey } from './merchant';

/** What a person can say about a line. An empty company means: it is none of those that were offered. */
export interface Taught { company?: string; category?: Category }

const sameKey = (row: Transaction): string => merchantKey(row.description);

/** A line gets what a rule says, but never over something the person chose for this very line. */
function byRule(row: Transaction, rule: OwnRule): Transaction {
  const next = { ...row };
  if (rule.company && row.companyBy !== 'you') [next.company, next.companyBy] = [rule.company, 'rule'];
  if (rule.category && row.categoryBy !== 'you') [next.category, next.categoryBy] = [rule.category, 'rule'];
  return next.company === row.company && next.category === row.category && next.companyBy === row.companyBy
    && next.categoryBy === row.categoryBy ? row : next;
}

/** The mark of a series moves along when its lines get another company, or a reminder would be offered a second time. */
function movedMarks(before: readonly Transaction[], after: readonly Transaction[], marks: SeriesMark[]): SeriesMark[] {
  if (!marks.length) return marks;
  const moved = new Map<string, string>();
  after.forEach((row, index) => {
    const old = before[index];
    if (old && old !== row && old.company !== row.company) moved.set(keyOf(old), keyOf(row));
  });
  if (!moved.size) return marks;
  const held = new Set(marks.map(mark => mark.key));
  return marks.map(mark => {
    // a second series of the same company has its amount behind the key
    const [, key = mark.key, amount = ''] = /^(.*?)( \d+)?$/.exec(mark.key) ?? [];
    const to = moved.get(mark.key) ?? (moved.has(key) ? moved.get(key)! + amount : undefined);
    return to && !held.has(to) ? { ...mark, key: to } : mark;
  });
}

/**
 * The person says what a line is. The line gets it, a rule keeps it for the merchant, and every other line of the merchant
 * follows, except where the person chose something else. `now` is the time in milliseconds.
 */
export function teach(data: FinanceData, rowId: string, patch: Taught, now: number): FinanceData {
  const row = data.rows.find(one => one.id === rowId);
  if (!row || (patch.company === undefined && patch.category === undefined)) return data;
  const company = patch.company?.trim();
  const taught: Transaction = { ...row };
  if (company !== undefined) {
    taught.companyBy = 'you';
    if (company) taught.company = company;
    else delete taught.company;
  }
  if (patch.category) [taught.category, taught.categoryBy] = [patch.category, 'you'];

  const key = sameKey(row);
  const says = { ...(company ? { company } : {}), ...(patch.category ? { category: patch.category } : {}) };
  // a check or 'DEPOSIT' names nobody: what one of them was says nothing about the next one
  const spreads = kindOfKey(key) !== 'nobody' && Object.keys(says).length > 0;
  const old = data.rules.find(rule => rule.key === key);
  const rule: OwnRule = { ...old, ...says, key, at: now };
  const rows = data.rows.map(one => (one === row ? taught : spreads && sameKey(one) === key ? byRule(one, rule) : one));
  const rules = !spreads ? data.rules : old ? data.rules.map(one => (one === old ? rule : one)) : [...data.rules, rule];
  return { ...data, rows, rules, series: movedMarks(data.rows, rows, data.series) };
}

function withGuess(row: Transaction, guess: Guess | undefined): Transaction {
  if (!guess) return row;
  const next = { ...row };
  if (guess.company && row.companyBy !== 'you') [next.company, next.companyBy] = [guess.company, guess.companyBy ?? 'model'];
  if (guess.category && row.categoryBy !== 'you') [next.category, next.categoryBy] = [guess.category, guess.categoryBy ?? 'model'];
  return next;
}

/** Puts what the list and the models said onto the lines, one guess for each id, and the rules of the person on top. */
export function applyGuesses(data: FinanceData, guesses: ReadonlyMap<string, Guess>): FinanceData {
  const rules = new Map(data.rules.map(rule => [rule.key, rule]));
  const rows = data.rows.map(row => {
    const guessed = withGuess(row, guesses.get(row.id));
    const rule = rules.size ? rules.get(sameKey(row)) : undefined;
    return rule ? byRule(guessed, rule) : guessed;
  });
  return { ...data, rows, series: movedMarks(data.rows, rows, data.series) };
}

/** The person looked at these lines, and they are fine. Nothing asks about them again. */
export function markFine(data: FinanceData, rowIds: readonly string[], what: 'duplicate' | 'unusual'): FinanceData {
  const ids = new Set(rowIds);
  const rows = data.rows.map(row => (ids.has(row.id) && !row.fine?.includes(what) ? { ...row, fine: [...(row.fine ?? []), what] } : row));
  return { ...data, rows };
}

/** Remembers the reminder that was made for a series, or that it should not be offered again. */
export function markSeries(data: FinanceData, key: string, mark: Omit<SeriesMark, 'key'>): FinanceData {
  const old = data.series.find(one => one.key === key);
  const next: SeriesMark = { ...old, ...mark, key };
  return { ...data, series: old ? data.series.map(one => (one === old ? next : one)) : [...data.series, next] };
}
