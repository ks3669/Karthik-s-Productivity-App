import { useRef, useState } from 'react';
import { explain } from './api';

/** One change somebody said yes to. */
export interface Change {
  /** The row it is about. */
  at: string;
  /** The words of its button. If it does not work, they say which one it was. */
  name?: string;
  send: () => Promise<unknown>;
}

/** What did not work. `words` goes on after the name. */
export interface Failure extends Pick<Change, 'at' | 'name'> {
  words: string;
}

/** One sentence for each reason, with the names of all it is about. */
export const inSentences = (failed: Failure[]) =>
  [...new Set(failed.map(({ words }) => words))].map((words) => {
    const names = failed.flatMap((one) => (one.words === words && one.name ? `“${one.name}”` : []));
    return `${names.join(', ')} ${words}`.trim();
  }).join(' ');

/**
 * Sends one change after another, in the order of the presses. A yes is never dropped because another one
 * is still on its way. When one does not work, the others go on, but not what waits for the same row: who
 * presses "Save" and then "Delete" wants nothing deleted that was not saved.
 *
 * `look` loads the list as it is after them. All of this goes on when the window is gone. It is never
 * sent for another account: `rpc` refuses that, because the account was fixed with the press.
 */
export function useInOrder(look: () => Promise<unknown>, onFail: (news: Failure[]) => void) {
  const changes = useRef<(Change & { isSent?: boolean; isThrough?: boolean; isOld?: boolean })[]>([]);
  const leaving = useRef<() => void>(undefined);
  const [onTheirWay, show] = useState<Change[]>([]);
  const [failed, setFailed] = useState<Failure[]>([]);
  const next = () => changes.current.find((one) => !one.isThrough);
  const keep = (which: typeof changes.current) => {
    changes.current = which;
    show(which);
  };

  async function add(change: Change) {
    const isSame = ({ at, name }: Pick<Change, 'at' | 'name'>) => at === change.at && name === change.name;
    // The same press again is no second wish while the first one waits, or while the list is the one from
    // before that was sent. On a newer list it counts: it may have been changed back, here or somewhere else.
    const last = changes.current.filter(({ at }) => at === change.at).at(-1);
    if (last && isSame(last) && !last.isOld) return;
    setFailed((all) => all.filter((one) => !isSame(one)));
    keep([...changes.current, { ...change }]);
    if (changes.current.length > 1) return;

    // Closing the browser would lose what still waits, so it asks first.
    const hold = (event: BeforeUnloadEvent) => {
      if (!next()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', hold);
    while (changes.current.length) {
      for (let one = next(); one; one = next()) {
        const { at, name, send } = one;
        one.isSent = true;
        try {
          await send();
          one.isThrough = true;
        } catch (error) {
          // Whoever wanted to leave stays and reads this.
          leaving.current = undefined;
          const behind = changes.current.filter((other) => other.at === at && other !== one && !other.isThrough);
          const news = [
            { at, name, words: `${name ? 'did not work. ' : ''}${explain(error)}` },
            ...behind.map((other) => ({ at, name: other.name, words: `did not happen, because “${name}” did not work.` }))
          ];
          keep(changes.current.filter((other) => other !== one && !behind.includes(other)));
          setFailed((all) => [...all, ...news]);
          onFail(news);
        }
      }
      leaving.current?.();
      leaving.current = undefined;
      const seen = changes.current;
      if (seen.length) await look();
      keep(changes.current.filter((one) => !seen.includes(one)));
    }
    window.removeEventListener('beforeunload', hold);
  }

  return {
    add,
    /** A new list is on the screen. What was sent before is no reason any more to ignore the same press. */
    newListCame: () => changes.current.forEach((one) => { one.isOld = one.isSent; }),
    onTheirWay,
    failed,
    forgetFailed: () => setFailed([]),
    /** Whoever wants to leave while something is on its way leaves when it is through, and stays if it is not. */
    leave(how: () => void) {
      if (next()) leaving.current = how;
      else how();
    },
    stay() {
      leaving.current = undefined;
    }
  };
}
