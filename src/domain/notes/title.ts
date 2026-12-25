/**
 * Typed words as the title of a new note. The first letter becomes a capital one, but only in a plain
 * word: "iPhone" and a link stay as they are.
 */
export function titleFrom(words: string): string {
  const title = words.replace(/\s+/g, ' ').trim();
  return /^\p{Ll}[\p{Ll}'’-]*[,.:;!?]?( |$)/u.test(title) ? title.charAt(0).toUpperCase() + title.slice(1) : title;
}
