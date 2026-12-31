import type { FileProblem } from '../types';

/** No statement of a person is as long as this, so nothing that is longer gets read. */
const LONGEST = 30_000_000;

const INSTEAD = 'Download the statement as CSV or QFX from your bank\'s site instead.';

/** How files begin that are often taken for a statement, and what to say about them. */
const BEGINNINGS: ReadonlyArray<[RegExp, string]> = [
  [/^%PDF/, `This is a PDF. ${INSTEAD}`],
  [/^PK[\x03\x05]/, `This is an Excel or zip file. Open it and save it as CSV, or download the statement as CSV or QFX from your bank's site.`],
  // the first bytes of an old Excel file, as they look when they are read as text
  [/^(?:\uFFFD{2}\x11|\xD0\xCF\x11\xE0)/, 'This is an Excel file. Open it and save it as CSV, or download the statement as CSV or QFX from your bank\'s site.'],
  [/^(?:\uFFFD|\x89)PNG|^(?:\uFFFD{3}|\xFF\xD8\xFF)|^GIF8|^RIFF|^.{4}ftyp/s, `This is a picture. ${INSTEAD}`],
  [/^\s*(?:<!doctype html|<html|<head|<body|<table)/i, `This is a web page and not a statement. Sign in at your bank again, then download the statement as CSV or QFX.`],
  [/^\s*!(?:type|account|option):/i, `This is a QIF file. ${INSTEAD}`],
  [/^\s*\{\\rtf/, `This is a text document. ${INSTEAD}`],
  [/^\s*\{\s*"/, 'This is a backup or a data file and not a statement of a bank. If it is a backup of Finance, bring it back as a backup.']
];

/** Signs that no table has. A few can happen, many mean that this is no text. */
const strange = (text: string) => (text.match(/[\x00-\x08\x0E-\x1F\uFFFD]/g) ?? []).length;

/**
 * The text of a file, ready to be read, or a problem when it is no text of a statement at all. A file that was saved
 * with two bytes for each letter has an empty sign between all of them. Those are taken out.
 */
export function openText(raw: string): string | FileProblem {
  if (raw.length > LONGEST) return { problem: 'This file is too big for a statement. Download a shorter time from your bank.' };
  for (const [beginning, problem] of BEGINNINGS) if (beginning.test(raw.slice(0, 400))) return { problem };
  let text = raw;
  const start = raw.slice(0, 4_000);
  const empty = start.split('\0').length - 1;
  if (empty > start.length * 0.4) text = raw.replaceAll('\0', '').replace(/^\uFFFD{1,2}/, '');
  text = text.replace(/^(?:\uFEFF|\xEF\xBB\xBF)/, '');
  if (!text.trim()) return { problem: 'This file is empty. Download the statement from your bank\'s site again.' };
  const look = text.slice(0, 4_000);
  if (strange(look) > look.length * 0.02) return { problem: `This file is no text, so it cannot be a CSV or QFX file. ${INSTEAD}` };
  return text;
}
