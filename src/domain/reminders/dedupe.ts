import { repeats } from './choosing';
import { comeOnSameDays, keepMonthDay, scheduleOf } from './occurrence';
import { hasActiveSchedule, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule, ReminderTag } from './types';

export type DuplicateResolutionReason =
  | 'same-schedule'
  | 'more-info'
  | 'newer-date'
  | 'keep-existing-richer';

export type DuplicateConflictReason =
  | 'conflicting-time'
  | 'conflicting-future-dates'
  | 'conflicting-repeat';

export type DuplicateDecision =
  | { kind: 'none' }
  | {
      kind: 'auto-replace';
      existing: ReminderItem;
      nextSchedule: ReminderSchedule | null;
      reason: DuplicateResolutionReason;
    }
  | {
      kind: 'conflict';
      existing: ReminderItem;
      reason: DuplicateConflictReason;
    };

const TAG_RANK: Record<ReminderTag, number> = {
  General: 0,
  Today: 1,
  Urgent: 2
};

export function pickHigherTag(a: ReminderTag, b: ReminderTag): ReminderTag {
  return TAG_RANK[b] > TAG_RANK[a] ? b : a;
}

/**
 * Normalizes a reminder title for duplicate detection (case-insensitive,
 * collapses whitespace, strips trailing punctuation).
 */
export function normalizeReminderKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.!?,;:]+$/g, '')
    .trim();
}

function normalizeSchedule(s?: ReminderSchedule | null): ReminderSchedule | null {
  if (!s || !hasActiveSchedule(s)) return null;
  const sortedDays = s.weeklyDays ? [...s.weeklyDays].sort((a, b) => a - b) : undefined;
  return {
    date: s.date || null,
    time: s.time || null,
    repeat: s.repeat || 'none',
    ...(sortedDays?.length ? { weeklyDays: sortedDays } : {}),
    ...(s.repeat === 'custom' && s.customEvery ? { customEvery: s.customEvery } : {}),
    ...(s.repeat === 'custom' && s.customUnit ? { customUnit: s.customUnit } : {})
  };
}

export function schedulesEqual(
  rawA?: ReminderSchedule | null,
  rawB?: ReminderSchedule | null
): boolean {
  const a = normalizeSchedule(rawA);
  const b = normalizeSchedule(rawB);
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.date !== b.date || a.time !== b.time || a.repeat !== b.repeat) return false;
  if (a.customEvery !== b.customEvery || a.customUnit !== b.customUnit) return false;
  const daysA = a.weeklyDays ?? [];
  const daysB = b.weeklyDays ?? [];
  if (daysA.length !== daysB.length) return false;
  return daysA.every((d, i) => d === daysB[i]);
}

function scheduleInfoScore(s: ReminderSchedule): number {
  let score = 0;
  if (s.date) score += 1;
  if (s.time) score += 1;
  if (s.repeat !== 'none') score += 1;
  return score;
}

type PairDecision = Exclude<DuplicateDecision, { kind: 'none' }>;

/**
 * For two of which at least one repeats. The date of a rhythm is only the day on which it began, so
 * it is never compared here, and one from the past is no older version of anything. What counts is
 * whether the two come on the same days from now on. If they do, the rhythm in the list stays as it
 * is and only gets a time that it did not have, because a turn of it may still be open.
 */
function evaluateRhythm(existing: ReminderItem, inc: ReminderSchedule, today: Date): PairDecision {
  const ex = existing.schedule!;
  const keep = (reason: DuplicateResolutionReason, nextSchedule = ex): PairDecision => ({
    kind: 'auto-replace',
    existing,
    nextSchedule,
    reason
  });
  const ask = (reason: DuplicateConflictReason): PairDecision => ({ kind: 'conflict', existing, reason });

  const sameTime = (ex.time || null) === inc.time;
  // "Buy milk at 5 PM" said nothing about the day, so a day and a rhythm take nothing away from it.
  if (!repeats(ex) && !ex.date && inc.date && sameTime) return keep('more-info', inc);
  const isSameKind =
    ex.repeat === inc.repeat &&
    (inc.repeat !== 'custom' ||
      ((ex.customEvery || 1) === (inc.customEvery || 1) && (ex.customUnit || 'days') === (inc.customUnit || 'days')));
  if (!isSameKind) return ask('conflicting-repeat');
  if (!comeOnSameDays(scheduleOf(existing), keepMonthDay(ex, inc), today)) return ask('conflicting-future-dates');
  if (sameTime) return keep('same-schedule');
  if (!inc.time) return keep('keep-existing-richer');
  return ex.time ? ask('conflicting-time') : keep('more-info', { ...ex, time: inc.time });
}

function evaluatePair(
  existing: ReminderItem,
  incomingSchedule: ReminderSchedule | null,
  today: Date
): PairDecision {
  const exSched = normalizeSchedule(existing.schedule);
  const inSched = incomingSchedule;

  // 1) Identical schedules (including both unscheduled) -> merge into one cleanly.
  if (schedulesEqual(exSched, inSched)) {
    return {
      kind: 'auto-replace',
      existing,
      nextSchedule: inSched,
      reason: 'same-schedule'
    };
  }

  // 2) One is unscheduled and the other has a schedule -> richer scheduled version wins.
  if (!exSched && inSched) {
    return {
      kind: 'auto-replace',
      existing,
      nextSchedule: inSched,
      reason: 'more-info'
    };
  }
  if (exSched && !inSched) {
    return {
      kind: 'auto-replace',
      existing,
      nextSchedule: exSched,
      reason: 'keep-existing-richer'
    };
  }

  const ex = exSched!;
  const inc = inSched!;

  // 3) A rhythm has no date that could be compared.
  if (repeats(ex) || repeats(inc)) return evaluateRhythm(existing, inc, today);

  // 4) Date comparison (past vs today/future vs both future).
  const todayIso = toIsoDate(today);
  if (ex.date && inc.date && ex.date !== inc.date) {
    const exPast = ex.date < todayIso;
    const incPast = inc.date < todayIso;
    if (exPast && !incPast) {
      return { kind: 'auto-replace', existing, nextSchedule: inc, reason: 'newer-date' };
    }
    if (!exPast && incPast) {
      return { kind: 'auto-replace', existing, nextSchedule: ex, reason: 'keep-existing-richer' };
    }
    if (exPast && incPast) {
      return inc.date > ex.date
        ? { kind: 'auto-replace', existing, nextSchedule: inc, reason: 'newer-date' }
        : { kind: 'auto-replace', existing, nextSchedule: ex, reason: 'keep-existing-richer' };
    }
    return { kind: 'conflict', existing, reason: 'conflicting-future-dates' };
  }

  // 5) One has a date and the other doesn't -> richer info wins.
  if (!ex.date && inc.date) {
    return { kind: 'auto-replace', existing, nextSchedule: inc, reason: 'more-info' };
  }
  if (ex.date && !inc.date) {
    return { kind: 'auto-replace', existing, nextSchedule: ex, reason: 'keep-existing-richer' };
  }

  // 6) Same date: compare times.
  if (ex.time !== inc.time) {
    if (!ex.time && inc.time) {
      return { kind: 'auto-replace', existing, nextSchedule: inc, reason: 'more-info' };
    }
    if (ex.time && !inc.time) {
      return { kind: 'auto-replace', existing, nextSchedule: ex, reason: 'keep-existing-richer' };
    }
    return { kind: 'conflict', existing, reason: 'conflicting-time' };
  }

  if (scheduleInfoScore(inc) >= scheduleInfoScore(ex)) {
    return { kind: 'conflict', existing, reason: 'conflicting-repeat' };
  }
  return { kind: 'auto-replace', existing, nextSchedule: ex, reason: 'keep-existing-richer' };
}

/**
 * Evaluates an incoming reminder against ALL active (non-completed) reminders
 * with the same normalized title. Completed ("striked off") reminders are untouched.
 *
 * Priority across multiple duplicates (e.g. after "Keep both"):
 *   1) Exact schedule match on ANY existing reminder -> merge into that exact card.
 *   2) Safe automatic upgrade/merge (more-info, newer-date, keep-existing-richer).
 *   3) Genuine conflict only if NO existing card can match or safely absorb it.
 */
export function evaluateDuplicateReminder(
  reminders: readonly ReminderItem[],
  incoming: { title: string; schedule?: ReminderSchedule | null },
  refDate = new Date()
): DuplicateDecision {
  const key = normalizeReminderKey(incoming.title);
  if (!key) return { kind: 'none' };

  const matches = reminders.filter(
    (rem) => !rem.completed && normalizeReminderKey(rem.title) === key
  );
  if (matches.length === 0) return { kind: 'none' };

  const inSched = normalizeSchedule(incoming.schedule);
  const decisions = matches.map((existing) => evaluatePair(existing, inSched, refDate));

  // Pass 1: exact same schedule anywhere in the list always wins (never duplicate!).
  const exact = decisions.find(
    (d) => d.kind === 'auto-replace' && d.reason === 'same-schedule'
  );
  if (exact) return exact;

  // Pass 2: safe automatic resolution (prefer richer/newer upgrades before falling back).
  const autoOrder: DuplicateResolutionReason[] = ['more-info', 'newer-date', 'keep-existing-richer'];
  for (const reason of autoOrder) {
    const found = decisions.find((d) => d.kind === 'auto-replace' && d.reason === reason);
    if (found) return found;
  }

  // Pass 3: every matching card genuinely conflicts -> ask the user once, about the one that is most
  // like it. A rhythm and its missed turn have the same name (`moveOpenTurn`).
  return decisions.find(({ existing }) => repeats(existing.schedule) === repeats(inSched)) ?? decisions[0];
}
