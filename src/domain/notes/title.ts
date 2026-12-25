/**
 * Typed words as the title of a new note. The first letter becomes a capital one, but only in a plain
 * word: "iPhone" and a link stay as they are.
 */
export function titleFrom(words: string): string {
  const title = words.replace(/\s+/g, ' ').trim();
  const capital = title.charAt(0).toUpperCase();
  // Some letters out of a printed page would become two, "ﬁ" for example.
  const isPlain = capital.length === 1 && /^\p{Ll}[\p{Ll}'’-]*[,.:;!?]?( |$)/u.test(title);
  return isPlain ? capital + title.slice(1) : title;
}

/** The first letters of some words. An emoji counts as two, and half of one at the end goes: it shows as "�". */
export const beginningOf = (words: string, letters: number): string =>
  words.slice(0, letters).replace(/[\uD800-\uDBFF]$/, '');

/** A title that is longer than this would be cut in a shared note. */
const LONGEST_TITLE = 160;

/**
 * The title of a note that is started with these words, and whether they need more room than that. Then
 * their beginning is the title, and all of them stand in the note.
 */
export function noteTitleFrom(words: string): { title: string; isLonger: boolean } {
  const title = titleFrom(words);
  if (title.length <= LONGEST_TITLE) return { title, isLonger: false };
  const start = beginningOf(title, 80);
  // Not in the middle of a word, unless it is one very long one, a link for example.
  const end = start.lastIndexOf(' ');
  return { title: `${start.slice(0, end > 40 ? end : 80).replace(/[\s,;:.–—-]+$/, '')}…`, isLonger: true };
}
