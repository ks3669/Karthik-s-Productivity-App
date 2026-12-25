import type { ExportBundle } from './types';

/** The PDF has the Western European letters. A few other signs are written with what comes closest, the rest is left out. */
export function toPdfSafeText(input: string): string {
  return String(input ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '|')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/** Whole signs, as somebody sees them: a letter with its marks, a small picture made of several. */
const signsOf = (text: string) =>
  typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment) : [...text];

/** Spaces of any kind, and what only says how the sign before it is drawn. Nobody misses them. */
const UNSEEN = /^[\p{C}\p{Z}\uFE0E\uFE0F]$/u;

/** The first signs in these words that a PDF leaves out, each one once. Empty when it shows them all. */
export function missingInPdf(words: Iterable<string>, most = 2): string[] {
  const missing = new Set<string>();
  for (const text of words) {
    // Each sign that stays is as long as before, so most lines are done with one look.
    if (!text || toPdfSafeText(text).length === text.length) continue;
    for (const sign of signsOf(text)) {
      if ([...sign].some((part) => !UNSEEN.test(part) && !toPdfSafeText(part))) missing.add(sign);
      if (missing.size === most) return [...missing];
    }
  }
  return [...missing];
}

/** What people wrote themselves, out of all that goes into the file. */
export function* wordsIn({ reminders = [], notes = [] }: ExportBundle): Generator<string> {
  for (const { title, subReminders } of reminders) {
    yield title;
    for (const step of subReminders) yield step.title;
  }
  for (const { title, lines } of notes) {
    yield title;
    for (const { text } of lines) yield text;
  }
}

/** Said after the download of a PDF that is not complete. */
export const notInPdf = (missing: readonly string[]) =>
  `Downloaded, but a PDF has no signs like ${missing.map((sign) => `“${sign}”`).join(' or ')}. Word and Markdown have it all.`;
