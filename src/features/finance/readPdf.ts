import type { FileProblem } from '../../domain/finance/types';
import { lettersOf, MOST_LETTERS, type Page, type Piece } from '../../domain/finance/read';

/** No statement has more pages, and each one takes its time. */
const MOST_PAGES = 200;

const INSTEAD = 'Download the statement as CSV or QFX from your bank\'s site';

/** What the reader of PDFs calls the two things that can go wrong before the first page. */
function problemOf(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'PasswordException') return `This PDF is locked with a password. ${INSTEAD}, or save the PDF once more without its password.`;
  if (name === 'InvalidPDFException') return 'This PDF is damaged. Download it from your bank\'s site again.';
  return `This PDF could not be opened. ${INSTEAD} instead.`;
}

/** A PDF begins with its own name. Some programs put a few other letters in front of it. */
export const isPdf = (bytes: Uint8Array): boolean => new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-');

/**
 * The program that opens PDFs. It is large, so it comes only with the first PDF. This is its build for older browsers: the
 * other one counts on functions that many phones do not have yet.
 */
async function loadReader() {
  try {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs;
  } catch {
    return undefined;
  }
}

/** The words of a PDF with their places, page by page. It is read in the page and never leaves the device. */
export async function readPdf(bytes: Uint8Array): Promise<Page[] | FileProblem> {
  let task: import('pdfjs-dist').PDFDocumentLoadingTask | undefined;
  const pdfjs = await loadReader();
  if (!pdfjs) return { problem: 'The part of the app that opens PDFs could not be loaded. Check if this device is online and try again.' };
  try {
    // the letters are only read, so no font of the file gets into the page, and nothing about the file into the console
    task = pdfjs.getDocument({ data: bytes, disableFontFace: true, verbosity: pdfjs.VerbosityLevel.ERRORS });
    const paper = await task.promise;
    if (paper.numPages > MOST_PAGES) return { problem: `This PDF has more than ${MOST_PAGES} pages. Download a shorter time from your bank and try again.` };
    const pages: Page[] = [];
    let letters = 0;
    for (let number = 1; number <= paper.numPages; number += 1) {
      const page = await paper.getPage(number);
      const { width, height, transform } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const pieces = items.flatMap((item): Piece[] => {
        if (!('str' in item) || !item.str.trim()) return [];
        // where the text begins, which way it runs and how tall it is, seen from the top left corner of the page
        const [a, b, , d, x, y] = pdfjs.Util.transform(transform, item.transform) as [number, number, number, number, number, number];
        // what is printed along the edge of the paper belongs to no row
        return a > 0 && Math.abs(b) < a * 0.1 ? [{ text: item.str, x, right: x + item.width, y, height: Math.abs(d) }] : [];
      });
      const read = { width, height, pieces };
      pages.push(read);
      page.cleanup();
      // the rest is not needed any more: this is no statement, and whoever reads the pages says so
      letters += lettersOf(read);
      if (letters > MOST_LETTERS) break;
    }
    return pages;
  } catch (error) {
    return { problem: problemOf(error) };
  } finally {
    await task?.destroy();
  }
}
