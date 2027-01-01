import type { FileProblem, StatementFile } from '../types';
import { openText } from './kind';
import { isOfx, readOfx } from './ofx';
import { readTable } from './table';

export { addStatement, removeImport } from './add';
export type { Added } from './add';
export { readBackup } from './backup';
export { guessKind } from './guessKind';
export type { KnownKind } from './guessKind';
export { isBankName, OWN_HEADER } from './layouts';
export { lettersOf, MOST_LETTERS, readPages } from './pdf';
export type { Check, Page, Piece, PrintedFile } from './pdf';
export { span } from './span';

/**
 * Reads the text of a file that a bank lets people download (CSV, QFX or OFX), or of our own export.
 * `fileName` only helps to tell the kind of file. Nothing here touches the browser, so it runs in tests as it is.
 * It never throws: a file that is no statement gives words the person can act on.
 */
export function readStatement(text: string, fileName: string): StatementFile | FileProblem {
  try {
    const opened = openText(text);
    if (typeof opened !== 'string') return opened;
    return isOfx(opened) ? readOfx(opened, fileName) : readTable(opened, fileName);
  } catch {
    return { problem: 'This file could not be read. Download the statement as CSV or QFX from your bank\'s site again.' };
  }
}
