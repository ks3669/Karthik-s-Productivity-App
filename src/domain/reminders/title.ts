/**
 * How long the title of a reminder can be, in every place that makes one. Nothing that keeps, syncs,
 * exports or shows a reminder needs a shorter one, and alerts are cut by the device itself. Whoever has
 * more to say than this writes a note.
 */
export const LONGEST_TITLE = 500;

/** Words that are too long end with "…", so that everybody sees that there was more. */
export const fitTitle = (words: string): string =>
  words.length <= LONGEST_TITLE ? words : `${words.slice(0, LONGEST_TITLE - 1).trimEnd()}…`;
