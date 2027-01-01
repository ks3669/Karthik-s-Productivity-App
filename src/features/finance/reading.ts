import { useEffect, useState, useSyncExternalStore } from 'react';
import { getActiveUserScopeId, onAccountLeft } from '../../core/storage/scope';
import { applyGuesses } from '../../domain/finance/find';
import type { FinanceData, Guess, ImportRecord } from '../../domain/finance/types';
import { forgetGuesser, guesserState, guessLines, onGuesserState } from './guess';
import { saved } from './change';

/**
 * After lines were taken in, the list and the models say for each which company and what kind of spending it is. That can
 * take a while, so it goes on next to the page and also when somebody leaves it. An import whose lines were read has a
 * mark. One without it is read the next time Finance is open, for example when the tab was closed in the middle.
 */

/** Why the companies of an import are missing: no internet for the first time the models come, no room to save, or something else. */
export type NotRead = 'offline' | 'unsaved' | 'failed';

/** How many lines are being read right now, and why the last ones that failed could not be read. */
let now: { many: number; why: NotRead | null } = { many: 0, why: null };
/** Pages of Finance that are open in this tab. */
let pages = 0;
/** What could not be read. It is not tried again and again, only when somebody asks or Finance is opened anew. */
const failed = new Set<string>();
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
  tell({ why: null });
  forgetGuesser();
});

export const nextToRead = ({ imports }: FinanceData): ImportRecord | undefined =>
  imports.find(({ id, read }) => !read && !failed.has(id));

/** Gives why it could not be read, or nothing. */
async function readOne(data: FinanceData, taken: ImportRecord): Promise<NotRead | null> {
  const who = getActiveUserScopeId();
  const rows = data.rows.filter(({ importId }) => importId === taken.id);
  const guesses = new Map<string, Guess>();
  try {
    tell({ many: rows.length });
    const said = rows.length ? await guessLines(rows.map(({ description, amount }) => ({ description, amount }))) : [];
    rows.forEach(({ id }, at) => {
      const guess = said[at];
      if (guess) guesses.set(id, guess);
    });
    if (who !== getActiveUserScopeId()) return null;
    // Without the models only the bank's own lines have an answer. They are kept, and the import waits for another try.
    const state = guesserState();
    const isRead = state.is !== 'failed';
    if (!isRead) failed.add(taken.id);
    const isSaved = await saved((newest) => {
      const next = applyGuesses(newest, guesses);
      return { ...next, imports: next.imports.map((one) => (one.id === taken.id ? { ...one, read: isRead } : one)) };
    });
    if (!isSaved) {
      failed.add(taken.id);
      return 'unsaved';
    }
    if (state.is === 'failed' && state.offline) return 'offline';
    return isRead ? null : 'failed';
  } catch {
    failed.add(taken.id);
    return 'failed';
  } finally {
    if (!pages) forgetGuesser();
  }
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
  const { many, why } = useSyncExternalStore(listen, () => now);
  const loading = useLasts(useSyncExternalStore(onGuesserState, isLoading) && many > 0);
  const next = loaded && !many ? nextToRead(data) : undefined;

  useEffect(() => {
    if (!next || now.many) return;
    void readOne(data, next).then((reason) => tell({ many: 0, why: reason ?? now.why }));
  }, [next, data]);

  useEffect(() => {
    pages += 1;
    return () => {
      pages -= 1;
      failed.clear();
      // While it still reads, it lets go of the models itself when it is done.
      if (!pages && !now.many) forgetGuesser();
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
