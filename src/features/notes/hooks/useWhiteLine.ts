import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getActiveUserScopeId, onAccountLeft } from '../../../core/storage/scope';
import { uid } from '../../../core/utils/uid';
import { titleFrom } from '../../../domain/notes/title';

/** The words in the white line, until they are a note. */
interface Line {
  id: string;
  account: string | undefined;
  words: string;
  /** Who typed them. */
  by: string | null;
  isTaken: boolean;
}

const emptyLine = (account: string | undefined): Line => ({ id: uid(), account, words: '', by: null, isTaken: false });

/** The note that was begun in the white line when somebody left. It waits until they are back, however long that takes. */
let begunId: string | null = null;
// What waits for one person is nothing for the next one.
onAccountLeft(() => {
  begunId = null;
});

/** That note, once, as soon as `isThere` says that it is in the list. */
export function takeBegunNote(isThere: (id: string) => boolean): string | null {
  const id = begunId;
  if (!id || !isThere(id)) return null;
  begunId = null;
  return id;
}

/**
 * What is typed in the white line. Leaving counts like Enter: the words are a note when somebody goes to another
 * page of the app, when this page is hidden or closed, and when the vault locks. Whoever only loses the keyboard
 * or presses Escape finds them in the line. Nothing here throws words away.
 *
 * `keep` saves a note with this title and gives back its id. It has to do that at once, because a phone may stop
 * the page right after it was hidden.
 */
export function useWhiteLine(account: string | undefined, keep: (title: string) => string) {
  const [line, setLine] = useState(() => emptyLine(account));
  if (line.account !== account) setLine(emptyLine(account));

  /**
   * Gives the words away, once, because Enter and leaving can come in the same moment. The second one gets null.
   * So does everybody after the one who typed them: after signing out they belong to nobody here any more.
   */
  const take = (): string | null => {
    const { words, by, isTaken } = line;
    line.isTaken = true;
    setLine(emptyLine(account));
    return isTaken || (words && by !== getActiveUserScopeId()) ? null : words;
  };

  const leave = (isPageGone: boolean) => {
    if (!line.words.trim()) return;
    const words = take();
    if (words === null) return;
    // After a space the next word begins, so it stays where it is.
    const id = keep(titleFrom(words) + (/\s$/.test(words) ? ' ' : ''));
    // A window in front keeps the keyboard. An open note behind it would take it away.
    if (isPageGone || !document.querySelector('[aria-modal="true"], dialog[open]')) begunId = id;
  };

  const latest = useRef(leave);
  useLayoutEffect(() => {
    latest.current = leave;
  });
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') latest.current(false);
    };
    const onClosed = () => latest.current(false);
    const onGone = () => latest.current(true);
    // Before the storage sends what is new, which it does in these moments as well.
    document.addEventListener('visibilitychange', onHidden, true);
    window.addEventListener('pagehide', onClosed, true);
    window.addEventListener('playground:before-vault-lock', onGone);
    return () => {
      document.removeEventListener('visibilitychange', onHidden, true);
      window.removeEventListener('pagehide', onClosed, true);
      window.removeEventListener('playground:before-vault-lock', onGone);
      onGone();
    };
  }, []);

  return {
    /** Another one after the words were used. Give it to the field as its key. */
    id: line.id,
    words: line.words,
    write: (words: string) => {
      line.words = words;
      line.by = getActiveUserScopeId();
    },
    take
  };
}
