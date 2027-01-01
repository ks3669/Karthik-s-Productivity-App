/** One row of a table. `row` counts like a spreadsheet does, from 1 and with the empty ones. */
export interface Row {
  row: number;
  cells: string[];
}

/** How to take the quotation marks of a file. */
interface Marks {
  /** No cell is longer. A mark that is still open after that was never meant to open anything. */
  longest: number;
  /** After so many marks that lead nowhere, the marks of this file mean nothing. */
  loose: number;
  /** Whether spaces at the ends within the marks belong to the text. */
  exact: boolean;
}

/** Banks fill cells up with spaces and forget to close marks. */
export const MARKS_OF_BANKS: Marks = { longest: 5_000, loose: 1_000, exact: false };
/** Our own export writes every mark right, and a note in it can be long. */
export const OUR_MARKS: Marks = { longest: 200_000, loose: 10, exact: true };

const [NEW_LINE, RETURN, SPACE, MARK] = [10, 13, 32, 34];

/** Whether a cell ends here: at a separator, the end of the line or of the text. */
function endsAt(text: string, at: number, separator: number): boolean {
  const code = text.charCodeAt(at);
  return at >= text.length || code === separator || code === NEW_LINE || code === RETURN;
}

/** Where a cell without quotation marks ends. */
function cellEnd(text: string, from: number, separator: number): number {
  let at = from;
  while (!endsAt(text, at, separator)) at += 1;
  return at;
}

/** The mark that closes the one at `open`, or -1. Two marks in a row stand for one, and one within the words is a word. */
function closingMark(text: string, open: number, separator: number, longest: number): number {
  let at = open + 1;
  while (at - open < longest) {
    at = text.indexOf('"', at);
    if (at < 0) return -1;
    if (text.charCodeAt(at + 1) === MARK) {
      at += 2;
      continue;
    }
    let behind = at + 1;
    while (text.charCodeAt(behind) === SPACE) behind += 1;
    if (endsAt(text, behind, separator)) return at;
    at += 1;
  }
  return -1;
}

/**
 * Cuts a text into rows and cells. Every letter is looked at a fixed number of times at most, so a file that was
 * made to be slow is not slow. Stops after `most` rows that hold something.
 */
export function splitRows(text: string, separator: string, most: number, { longest, loose, exact } = MARKS_OF_BANKS): Row[] {
  const rows: Row[] = [];
  const cut = separator.charCodeAt(0);
  let cells: string[] = [];
  let row = 1;
  let looseMarks = 0;
  let at = 0;
  while (at <= text.length && rows.length < most) {
    let open = at;
    while (text.charCodeAt(open) === SPACE) open += 1;
    let close = -1;
    if (text.charCodeAt(open) === MARK && looseMarks < loose) {
      close = closingMark(text, open, cut, longest);
      if (close < 0) looseMarks += 1;
    }
    const end = cellEnd(text, close < 0 ? at : close + 1, cut);
    const cell = close < 0 ? text.slice(at, end) : text.slice(open + 1, close).replaceAll('""', '"');
    cells.push(exact && close >= 0 ? cell : cell.trim());
    at = end + 1;
    if (text.charCodeAt(end) === cut) continue;
    if (text.charCodeAt(end) === RETURN && text.charCodeAt(at) === NEW_LINE) at += 1;
    if (cells.some(Boolean)) rows.push({ row, cells });
    cells = [];
    row += 1;
  }
  return rows;
}
