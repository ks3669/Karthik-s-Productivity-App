import { isTooLong } from './title';

/** More reminders at once than this are asked about first. A list that somebody wrote down is shorter. */
export const MANY = 20;

/** What stands in front of a line in a list: "- ", "• ", "3. ", "[ ] ", "- [x] ". */
const IN_FRONT = /^(?:[-*+•◦▪‣·–—]\s+|\d{1,4}[.)]\s+|\[[ xX]?\]\s*|[☐☑☒✓✔□■]\s*)+/;

/** Whether typed or pasted words are more than one line. */
export const isSeveral = (words: string): boolean => /\S[^\S\n]*[\r\n]\s*\S/.test(words);

/** What each line says, without the sign in front of it. Empty lines and dividers say nothing. */
export const linesOf = (words: string): string[] =>
  words
    .split(/\r\n?|\n/)
    .map((line) => line.trim().replace(IN_FRONT, '').replace(/\s+/g, ' ').trim())
    .filter((line) => /[\p{L}\p{N}]/u.test(line));

/** The reminders that pasted lines can become. None when one of them has no room for it: then it is a text, and no list. */
export function tasksIn(words: string): string[] {
  const lines = linesOf(words);
  return lines.length > 1 && !lines.some(isTooLong) ? lines : [];
}
