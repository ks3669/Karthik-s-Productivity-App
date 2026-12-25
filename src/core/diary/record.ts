import { cleanDiaryDetails, cleanDiaryId, type DiaryAction, type DiaryDetails } from '../../domain/diary/actions';
import { getActiveUserScopeId } from '../storage/scope';
import type { DiaryEntry } from './pack';
import { justNow } from './where';

/** A line before it has its place in the visit. */
export type DiaryLine = Omit<DiaryEntry, 'n'>;
/** `early`: the line was written before the keeper was there. */
interface Keeper { take: (uid: string, line: DiaryLine, early?: boolean) => void; settle: () => Promise<void> }

const MOST_WAITING = 500;
let keeper: Keeper | null = null;
let waiting: { uid: string; line: DiaryLine }[] = [];

/**
 * Everything that writes in the diary goes through this. When it fails, a line is missing, and nothing
 * else happens. The diary must never get in the way of what people do.
 */
export const safely = <Args extends unknown[]>(write: (...args: Args) => void) => (...args: Args): void => {
  try {
    write(...args);
  } catch {
    // See above.
  }
};

/** What is true for all lines that are written right now. */
interface Around { details: DiaryDetails; muted?: boolean }
const NOTHING: Around = { details: {} };
let around = NOTHING;
/** The same for the press before, for screens that only see a moment later what it changed. */
let lastAround = { details: NOTHING.details, at: 0 };

function runIn<T>(next: Around, run: () => T): T {
  const outer = around;
  around = next;
  try {
    return run();
  } finally {
    around = outer;
  }
}

/** Every line that is written while this runs gets these details as well, such as from where it was pressed. */
export function withDetails<T>(details: DiaryDetails, run: () => T): T {
  const all = { ...around.details, ...details };
  lastAround = { details: all, at: Date.now() };
  return runIn({ ...around, details: all }, run);
}
/** For a line that is written later but belongs to this press. */
export function keepDetails(run: () => void): () => void {
  const now = around;
  return () => runIn(now, run);
}
/** What `withDetails` was given a moment ago. */
export const detailsJustNow = (): DiaryDetails => (justNow(lastAround.at) ? lastAround.details : {});
/** Runs something that would write lines, when the press has a line of its own already. */
export const withoutLines = <T>(run: () => T): T => runIn({ ...around, muted: true }, run);

/**
 * Writes one line in the action diary. Call it where the person acts, never where the app acts by
 * itself. It is instant. Guests have no diary.
 */
export const record = safely((action: DiaryAction, item?: string | null, details?: DiaryDetails) => {
  const uid = getActiveUserScopeId();
  if (!uid || around.muted) return;
  if (quietAt === null) writeQuiet();
  const now = new Date(quietAt ?? Date.now());
  const line: DiaryLine = { at: now.getTime(), zone: -now.getTimezoneOffset(), action };
  const id = cleanDiaryId(item);
  if (id) line.item = id;
  const kept = cleanDiaryDetails({ ...details, ...around.details });
  if (Object.keys(kept).length) line.details = kept;
  if (keeper) keeper.take(uid, line);
  else if (waiting.length < MOST_WAITING) waiting.push({ uid, line });
});

interface QuietLine { uid: string; at: number; write: () => void; timer: ReturnType<typeof setTimeout> }
const quiet = new Map<string, QuietLine>();
/** While a quiet line is written: when the last small step of it was. */
let quietAt: number | null = null;
function writeQuiet(until?: string) {
  for (const [key, { uid, at, write, timer }] of [...quiet]) {
    clearTimeout(timer);
    quiet.delete(key);
    quietAt = at;
    // It has nothing to do with what is going on now.
    if (uid === getActiveUserScopeId()) runIn(NOTHING, () => safely(write)());
    quietAt = null;
    if (key === until) return;
  }
}

/**
 * For what comes in many small steps, such as typing. `write` runs once, when nothing more came for a
 * moment, or right before the next line, so that the order stays right. The line gets the time of the
 * last step.
 */
export function recordWhenQuiet(key: string, write: () => void, afterMs = 1200): void {
  // At the end, so that the order in here is the order in time.
  forgetQuiet(key);
  const uid = getActiveUserScopeId();
  if (uid) quiet.set(key, { uid, at: Date.now(), write, timer: setTimeout(() => writeQuiet(key), afterMs) });
}
export function forgetQuiet(key: string): void {
  clearTimeout(quiet.get(key)?.timer);
  quiet.delete(key);
}

/** `hide`: another tab or app is in front. `leave`: another screen opens. `close`: this is the end. */
export type DiaryBreak = 'hide' | 'leave' | 'close';
const unfinished = new Set<(why: DiaryBreak) => void>();

/** For what takes a while and is one line when it ends. `finish` is called when it has to end now. */
export function onDiaryBreak(finish: (why: DiaryBreak) => void): () => void {
  unfinished.add(finish);
  return () => { unfinished.delete(finish); };
}
export function finishOpenLines(why: DiaryBreak): void {
  writeQuiet();
  unfinished.forEach((finish) => safely(finish)(why));
}

/** The part that saves lines loads a moment later. It gets what was written until then. */
export function setDiaryKeeper(next: Keeper | null): void {
  keeper = next;
  const early = waiting;
  waiting = [];
  if (next) early.forEach(({ uid, line }) => next.take(uid, line, true));
}

/** Before signing out or locking: saves what is not saved yet. It never holds anyone up for long. */
export async function settleDiary(): Promise<void> {
  safely(finishOpenLines)('close');
  if (!keeper) return;
  await Promise.race([keeper.settle().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 2000))]);
}
