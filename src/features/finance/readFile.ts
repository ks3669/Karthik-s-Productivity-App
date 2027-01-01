import type { Page } from '../../domain/finance/read';
import type { FileProblem } from '../../domain/finance/types';
import { isPdf, readPdf } from './readPdf';

const MB = 1024 * 1024;
/** Larger than any statement of a person. A bigger file would hold up the page. */
export const MOST_BYTES = 10 * MB;
/** Our own backup has all statements of many years in it, and each line with all that was written about it. */
export const MOST_BACKUP_BYTES = 100 * MB;
/** A backup is known by the end of its name. */
export const isBackup = ({ name }: Pick<File, 'name'>): boolean => /\.json$/i.test(name);
/** What the file chooser offers. */
export const KINDS = '.csv,.qfx,.ofx,.qbo,.pdf,.txt,.json';

/**
 * The words of a file. Most files are written as UTF-8. Older programs of banks write Windows-1252, and read as
 * UTF-8 those have letters that do not exist. Excel can also save as UTF-16, which begins with a mark of its own.
 */
export function textOf(bytes: Uint8Array): string {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Reads a file in the page: its text, or the pages of a PDF. It never leaves the device. */
export async function readFile(file: File): Promise<string | Page[] | FileProblem> {
  if (isBackup(file)) {
    if (file.size > MOST_BACKUP_BYTES) return { problem: 'This backup is larger than 100 MB. That is too large to open here.' };
  } else if (file.size > MOST_BYTES) {
    return { problem: 'This file is larger than 10 MB. Download a shorter time from your bank and try again.' };
  }
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isPdf(bytes)) return await readPdf(bytes);
    const text = textOf(bytes);
    return text.trim() ? text : { problem: 'This file is empty.' };
  } catch {
    // It was moved or deleted after it was chosen, or a folder was dropped here.
    return { problem: 'This file could not be opened.' };
  }
}
