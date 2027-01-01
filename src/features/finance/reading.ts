import { useEffect, useState, useSyncExternalStore } from 'react';
import { getActiveUserScopeId, onAccountLeft } from '../../core/storage/scope';
import { applyGuesses } from '../../domain/finance/find';
import type { FinanceData, Guess, ImportRecord, SaidBy, Transaction } from '../../domain/finance/types';
import { forgetGuesser, guesserState, guessLines, onGuesserState } from './guess';
import { GUESSER_VERSION } from './guess/version';
import { saved } from './change';

/**
 * After lines were taken in, the list and the models say for each which company and what kind of spending it is. That can
 * take a while, so it goes on next to the page and also when somebody leaves it. An import whose lines were read has a
 * mark. One without it is read the next time Finance is open, for example when the tab was closed in the middle.
 *
 * When the app gets a better guesser, every import is read once more, and nobody is told: the page already has an answer
 * for each line, and only what a model said can change. If that fails, the old answers stay until Finance is opened anew.
 */

/** Why the companies of an import are missing: no internet for the first time the models come, no room to save, or something else. */
export type NotRead = 'offline' | 'unsaved' | 'failed';

/** `isBusy` while anything is read, `many` is how many new lines that are, and `why` the last ones that failed could not be read. */
let now: { isBusy: boolean; many: number; why: NotRead | null } = { isBusy: false, many: 0, why: null };
/** Pages of Finance that are open in this tab. */
let pages = 0;
/** What could not be read. It is not tried again and again, only when somebody asks or Finance is opened anew. */
const failed = new Set<string>();
/** What was read once more, or could not be, since Finance was opened. Never twice, whatever happens. */
const again = new Set<string>();
const listeners = new Set<() => void>();

const tell = (next: Partial<typeof now>) => {
  now = { ...now, ...next };
  listeners.forEach((listener) => listener());
};
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

// Another person comes: the models go, and what they were still reading is thrown away below.
onAccountLeft(() => {
  failed.clear();
  again.clear();
  tell({ why: null });
  forgetGuesser();
});

export const nextToRead = ({ imports }: FinanceData): ImportRecord | undefined =>
  imports.find(({ id, read }) => !read && !failed.has(id));

/** An import that an older guesser has read. */
const nextToReadAgain = ({ imports }: FinanceData): ImportRecord | undefined =>
  imports.find(({ id, read, readBy = 0 }) => read && readBy < GUESSER_VERSION && !again.has(id));

const linesOf = ({ rows }: FinanceData, { id }: ImportRecord): Transaction[] => rows.filter(({ importId }) => importId === id);

/** Gives the guesses for lines of an import, or null when somebody else is here by now. */
async function guessesFor(rows: Transaction[]): Promise<Map<string, Guess> | null> {
  const who = getActiveUserScopeId();
  const said = rows.length ? await guessLines(rows.map(({ description, amount }) => ({ description, amount }))) : [];
  return who === getActiveUserScopeId() ? new Map(rows.flatMap(({ id }, at) => (said[at] ? [[id, said[at]]] : []))) : null;
}

/** Puts the guesses onto the newest data and marks the import. */
const withAnswers = (newest: FinanceData, guesses: ReadonlyMap<string, Guess>, { id }: ImportRecord, mark: Partial<ImportRecord>): FinanceData => {
  const next = applyGuesses(newest, guesses);
  return { ...next, imports: next.imports.map((one) => (one.id === id ? { ...one, ...mark } : one)) };
};

/** Gives why it could not be read, or nothing. */
async function readOne(data: FinanceData, taken: ImportRecord): Promise<NotRead | null> {
  const rows = linesOf(data, taken);
  try {
    tell({ many: rows.length });
    const guesses = await guessesFor(rows);
    if (!guesses) return null;
    // Without the models only the bank's own lines have an answer. They are kept, and the import waits for another try.
    const state = guesserState();
    const isRead = state.is !== 'failed';
    if (!isRead) failed.add(taken.id);
    const isSaved = await saved((newest) => withAnswers(newest, guesses, taken, isRead ? { read: true, readBy: GUESSER_VERSION } : { read: false }));
    if (!isSaved) {
      failed.add(taken.id);
      return 'unsaved';
    }
    if (state.is === 'failed' && state.offline) return 'offline';
    return isRead ? null : 'failed';
  } catch {
    failed.add(taken.id);
    return 'failed';
  }
}

/** What the person chose, and what a rule says, is no guess. */
const isGuess = (by: SaidBy | undefined): boolean => by !== 'you' && by !== 'rule';

/** Only the parts of the guesses that take the place of another guess, or of nothing. */
function onlyGuesses(rows: readonly Transaction[], guesses: ReadonlyMap<string, Guess>): Map<string, Guess> {
  return new Map(rows.flatMap(({ id, companyBy, categoryBy }) => {
    const said = guesses.get(id);
    if (!said) return [];
    const company = isGuess(companyBy) ? { company: said.company, companyBy: said.companyBy } : {};
    const category = isGuess(categoryBy) ? { category: said.category, categoryBy: said.categoryBy } : {};
    return [[id, { ...company, ...category }]];
  }));
}

/** Reads an import once more. A guess can get another one in its place, but it never goes without one. */
async function readAgain(data: FinanceData, taken: ImportRecord): Promise<void> {
  let isDone = false;
  again.add(taken.id);
  try {
    const guesses = await guessesFor(linesOf(data, taken));
    if (!guesses) return;
    // By the newest data, because the person can have chosen something in the meantime.
    isDone = guesserState().is !== 'failed'
      && await saved((newest) => withAnswers(newest, onlyGuesses(newest.rows, guesses), taken, { readBy: GUESSER_VERSION }));
  } catch {
    // The old answers stay.
  }
  // What stopped this one would stop the others too.
  if (!isDone) data.imports.forEach(({ id }) => again.add(id));
}

/** One import after the other. New ones come first, for they have no answers yet. */
async function readNext(data: FinanceData): Promise<void> {
  const fresh = nextToRead(data);
  const old = fresh ? undefined : nextToReadAgain(data);
  if (!fresh && !old) return;
  tell({ isBusy: true });
  const why = fresh ? await readOne(data, fresh) : null;
  if (old) await readAgain(data, old);
  if (!pages) forgetGuesser();
  tell({ isBusy: false, many: 0, why: why ?? now.why });
}

/** True once something has been so for a moment. What is over at once would only flash up. */
function useLasts(is: boolean): boolean {
  const [lasts, setLasts] = useState(false);
  useEffect(() => {
    if (!is) return;
    const timer = setTimeout(() => setLasts(true), 500);
    return () => {
      clearTimeout(timer);
      setLasts(false);
    };
  }, [is]);
  return is && lasts;
}

const isLoading = () => guesserState().is === 'loading';

export interface Reading {
  /** How many lines are being read, or 0. */
  many: number;
  /** The models are still on their way to this device, as with the very first import. */
  isLoading: boolean;
  /** Why companies and categories are missing. It stays until they are there. */
  notRead: NotRead | null;
  tryAgain: () => void;
}

/** Reads what is new, one import after the other, and says how it goes. */
export function useReading(data: FinanceData, loaded: boolean): Reading {
  const { isBusy, many: reading, why } = useSyncExternalStore(listen, () => now);
  const fresh = loaded ? nextToRead(data) : undefined;
  // New lines can wait for old ones that are read again. They are on the page, so it says already what will happen to them.
  const many = reading || (isBusy && fresh ? linesOf(data, fresh).length : 0);
  const loading = useLasts(useSyncExternalStore(onGuesserState, isLoading) && many > 0);
  const next = loaded && !isBusy ? fresh ?? nextToReadAgain(data) : undefined;

  useEffect(() => {
    if (next && !now.isBusy) void readNext(data);
  }, [next, data]);

  useEffect(() => {
    pages += 1;
    return () => {
      pages -= 1;
      failed.clear();
      again.clear();
      // While it still reads, it lets go of the models itself when it is done.
      if (!pages && !now.isBusy) forgetGuesser();
    };
  }, []);

  return {
    many,
    isLoading: loading,
    // An import that was taken out again, or that is read by now, misses nothing.
    notRead: data.imports.some(({ id, read }) => !read && failed.has(id)) ? why : null,
    tryAgain: () => {
      failed.clear();
      tell({ why: null });
    }
  };
}
