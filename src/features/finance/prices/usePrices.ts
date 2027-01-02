import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveUserScopeId, onAccountLeft } from '../../../core/storage/scope';
import { ignoreSecond } from '../../../core/ui/pressed';
import { askForPrices } from './ask';
import type { Answer, Ask } from './types';

/** Where a look at the pages of one company stands. */
export type Look = { state: 'before' } | { state: 'looking' } | { state: 'failed' } | Answer;

/**
 * The answers of this visit, by the name of the company, with what was asked for. They are only in memory. A site that
 * somebody says is not theirs is the same as none: nobody asks for that name again.
 */
const answers = new Map<string, { ask: Ask; answer: Answer }>();
onAccountLeft(() => answers.clear());

interface Prices {
  look: Look;
  /** Asks for the company by its name, or for the site that somebody typed. */
  ask: (ask: Ask) => void;
  /** Asks for the same once more. */
  again: () => void;
  notTheirs: () => void;
}

/** One look at the pages of one company. Give the component another key for another company. */
export function usePrices(name: string): Prices {
  const [look, setLook] = useState<Look>(() => answers.get(name)?.answer ?? { state: 'before' });
  const running = useRef<AbortController | null>(null);
  const asked = useRef<Ask>(answers.get(name)?.ask ?? { name });
  // Whoever leaves the lines of this company does not wait for its answer any more.
  useEffect(() => () => running.current?.abort(), []);

  const ask = useCallback((next: Ask) => {
    // Something else comes up under the finger. A double tap was not meant for that.
    ignoreSecond();
    running.current?.abort();
    asked.current = next;
    const mine = running.current = new AbortController();
    const who = getActiveUserScopeId();
    setLook({ state: 'looking' });
    void askForPrices(next, mine.signal).then((answer) => {
      if (mine.signal.aborted || who !== getActiveUserScopeId()) return;
      // Too many checks says nothing about the company, so the next visit to its lines begins anew.
      if (answer && answer.state !== 'later') answers.set(name, { ask: next, answer });
      setLook(answer ?? { state: 'failed' });
    });
  }, [name]);

  return {
    look,
    ask,
    again: () => ask(asked.current),
    notTheirs: () => {
      ignoreSecond();
      const answer: Answer = { state: 'no-site' };
      answers.set(name, { ask: { name }, answer });
      setLook(answer);
    }
  };
}
