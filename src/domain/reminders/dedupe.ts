import { hasActiveSchedule } from './schedule';
import type { ReminderItem, ReminderSchedule, ReminderTag } from './types';
import { toIsoDate } from './schedule';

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

function evaluatePair(
  existing: ReminderItem,
  incomingSchedule: ReminderSchedule | null,
  todayIso: string
): Exclude<DuplicateDecision, { kind: 'none' }> {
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

  // 3) Repeat rule mismatch (e.g. Monthly vs Weekly) -> ask the user.
  if (ex.repeat !== inc.repeat) {
    if (!ex.date && inc.date && inc.repeat !== 'none' && ex.repeat === 'none') {
      return { kind: 'auto-replace', existing, nextSchedule: inc, reason: 'more-info' };
    }
    return { kind: 'conflict', existing, reason: 'conflicting-repeat' };
  }

  // 4) Date comparison (past vs today/future vs both future).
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

  // 6) Same date (or both undated repeat): compare times.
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
  const todayIso = toIsoDate(refDate);
  const decisions = matches.map((existing) => evaluatePair(existing, inSched, todayIso));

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

  // Pass 3: every matching card genuinely conflicts -> ask the user once.
  return decisions[0];
}
