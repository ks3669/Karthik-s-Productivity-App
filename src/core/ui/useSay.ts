import { useCallback, useEffect, useRef } from 'react';
import { onAccountLeft } from '../storage/scope';

export interface SayOptions {
  /** Takes the change back. Shown as "Undo". */
  undo?: () => void;
  /** One more thing the person may want now, for example "Show it". */
  also?: { label: string; run: () => void };
}

export interface Word extends SayOptions {
  id: number;
  words: string;
  /** Who said it. Its buttons only work as long as that part of the page is there. */
  by: object;
  /** The line it stands in: the one of the page, or the one of the window that was open. */
  line?: object;
}

// One line for the whole app, so it lives next to React and not inside of it: windows and alerts are
// drawn outside of the frame, and they can say something too.
let word: Word | null = null;
let count = 0;
const listeners = new Set<() => void>();
/** The lines that are there. The page has one, and each open window one of its own. The last one is on top. */
const lines: object[] = [];
/** A window with words in it has closed in this very moment. */
let justClosed = false;

const tell = (next: Word | null) => {
  word = next;
  listeners.forEach((listener) => listener());
};

export const theWord = {
  now: () => word,
  clear: () => tell(null),
  listen(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) word = null;
    };
  },
  /**
   * Adds a line. When it goes, what it says goes on in the one below, so a closing window takes no Undo along.
   * Only a window that comes up in its place takes the words along, or they would lie behind it: that is how
   * a quick sprint goes from one task to the next.
   */
  addLine(line: object, inWindow: boolean) {
    // The one of the page is the lowest, also when a window was there before it.
    lines.splice(inWindow ? lines.length : 0, 0, line);
    if (word && inWindow && justClosed) tell({ ...word, line });
    findLine();
    return () => {
      lines.splice(lines.indexOf(line), 1);
      if (inWindow && word?.line === line) {
        justClosed = true;
        // React takes the old window away and puts the new one up in one go, before this runs.
        queueMicrotask(() => {
          justClosed = false;
        });
      }
      findLine();
    };
  }
};

/** What was said stays in its line as long as that is there. */
function findLine() {
  if (word && !(word.line && lines.includes(word.line))) tell({ ...word, line: lines.at(-1) });
}

// The words of one account must not stay for the next, and nothing of theirs may be taken back.
onAccountLeft(theWord.clear);

/**
 * Says what just happened in the quiet line at the bottom, with the way back:
 * `say('Moved to tomorrow', { undo })`.
 *
 * Call it in the page that holds the data, not in a row that may be gone a moment later. When that
 * page closes, the words may stay but the buttons go. An undo that runs without its page would write
 * an old list over a newer one.
 */
export function useSay() {
  const by = useRef({}).current;
  useEffect(
    () => () => {
      if (word?.by === by && (word.undo || word.also)) tell({ ...word, undo: undefined, also: undefined });
    },
    [by]
  );
  return useCallback(
    (words: string, { undo, also }: SayOptions = {}) => tell({ id: ++count, words, undo, also, by, line: lines.at(-1) }),
    [by]
  );
}
