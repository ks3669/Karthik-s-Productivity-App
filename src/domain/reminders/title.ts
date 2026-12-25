import { beginningOf } from '../notes/title';

/**
 * How long the title of a reminder can be, in every place that makes one. Nothing that keeps, syncs,
 * exports or shows a reminder needs a shorter one, and the device cuts its alerts by itself.
 */
export const LONGEST_TITLE = 500;

/** Typed words that are longer are never cut. They belong into a note, which takes everything. */
export const isTooLong = (words: string): boolean => words.trim().length > LONGEST_TITLE;

/**
 * Only for a line that stands somewhere else too, in a note for example, or that somebody sees before
 * it is added. It ends with "…", to show that there is more of it.
 */
export const fitTitle = (words: string): string =>
  words.length <= LONGEST_TITLE ? words : `${beginningOf(words, LONGEST_TITLE - 1).trimEnd()}…`;
