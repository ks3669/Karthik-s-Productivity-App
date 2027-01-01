/** A piece of text and where it stands, in points from the top left corner of its page. `y` is the line it stands on. */
export interface Piece {
  text: string;
  x: number;
  right: number;
  y: number;
  height: number;
}

/** One page of a PDF: only its words and their places. */
export interface Page {
  width: number;
  height: number;
  pieces: Piece[];
}

/** One row of words, as somebody reads it on paper. */
export interface PaperRow {
  /** Counted from 1. */
  page: number;
  y: number;
  height: number;
  /** From left to right, none of them with a space inside. */
  words: Piece[];
  /** All words with one space between them. */
  text: string;
  /** True for what stands at the same place on other pages too: the head and the foot of the paper. */
  isRepeated: boolean;
}

type Placed = Piece & { from: number };

/** More than any statement has: each of 200 pages full of small print. A file that was made to hold more would hold up the page. */
export const MOST_LETTERS = 1_000_000;
/** 250 on each of these pages. */
const MOST_ROWS = 50_000;
/** No row on paper is as long as this, and none has as many cells side by side. */
const LONGEST_ROW = 3_000;
const MOST_CELLS = 100;

export const lettersOf = ({ pieces }: Page): number => pieces.reduce((sum, { text }) => sum + text.length, 0);

/** Dots that lead the eye from a name to its amount. */
const DOTS = /\.{3,}|\u2026+|(?<=^|\s)\.(?=\s|$)/g;

/** The words of one piece. Where each begins is counted by its letters, which is exact for the letters of a typewriter. */
function wordsOf({ text, x, right, y, height }: Piece, from: number): Placed[] {
  const wide = (right - x) / Math.max(1, text.length);
  return [...text.replace(DOTS, (dots) => ' '.repeat(dots.length)).matchAll(/\S+/g)].map(({ 0: word, index }) => (
    { text: word.replace(/[\u2010\u2011\u2212]/g, '-'), x: x + index * wide, right: x + (index + word.length) * wide, y, height, from }
  ));
}

/**
 * The words of one row from left to right. Some programs write a number in two halves, which belong together when no gap
 * is between them. Others print a word twice, a hair apart, to make it look bold.
 */
function inOrder(words: readonly Placed[]): Piece[] {
  const row: Placed[] = [];
  const once: Placed[] = [];
  /** Where each word was taken last. All others of the same letters are further to the left, so only this one can be near. */
  const last = new Map<string, number>();
  for (const word of [...words].sort((a, b) => a.x - b.x)) {
    // both copies can be cut into pieces, so they are compared before the pieces are put together
    if (word.x - (last.get(word.text) ?? -Infinity) < word.height * 0.15) continue;
    last.set(word.text, word.x);
    once.push(word);
  }
  for (const word of once) {
    const before = row.at(-1);
    const gap = before ? word.x - before.right : Infinity;
    if (before && before.from !== word.from && Math.abs(gap) < word.height * 0.08) {
      before.text += word.text;
      before.right = word.right;
    } else row.push({ ...word });
  }
  return row.map(({ text, x, right, y, height }) => ({ text, x, right, y, height }));
}

function rowsOnPage({ width, height, pieces }: Page, page: number): PaperRow[] {
  const words = pieces
    .filter(({ x, right, y }) => right > 0 && x < width && y > 0 && y < height + 1)
    .flatMap(wordsOf)
    .sort((a, b) => a.y - b.y);
  const groups: Placed[][] = [];
  for (const word of words) {
    const group = groups.at(-1);
    if (group?.[0] && word.y - group[0].y <= Math.max(1.5, 0.35 * word.height)) group.push(word);
    else groups.push([word]);
  }
  return groups.map((group) => {
    const row = inOrder(group);
    return {
      page, y: group[0]?.y ?? 0, height: row.reduce((most, word) => Math.max(most, word.height), 0), words: row,
      text: row.map(({ text }) => text).join(' '), isRepeated: false
    };
  });
}

/**
 * What a row says apart from its numbers, and about where: 'Page 2 of 5' is the same as 'Page 3 of 5'. The numbers count
 * in a row that begins with a day, because two pages can end with a payment of the same kind.
 */
const placeOf = ({ text, y }: PaperRow) =>
  `${Math.round(y / 3)}|${text.replace(/^\d{1,2}[/-]\d/.test(text) ? /(?<=\bpage )\d+/gi : /\d+/g, '0').toLowerCase()}`;

/** All rows of all pages, from the top of the first to the end of the last. Nothing when it is more than a statement holds. */
export function rowsOf(pages: readonly Page[]): PaperRow[] | undefined {
  if (pages.reduce((sum, page) => sum + lettersOf(page), 0) > MOST_LETTERS) return undefined;
  const rows = pages.flatMap((page, at) => rowsOnPage(page, at + 1));
  if (rows.length > MOST_ROWS || rows.some((row) => row.text.length > LONGEST_ROW || cellsOf(row).length > MOST_CELLS)) return undefined;
  const seen = new Map<string, Set<number>>();
  for (const row of rows) {
    const place = placeOf(row);
    seen.set(place, (seen.get(place) ?? new Set<number>()).add(row.page));
  }
  const isAtEdge = ({ page, y }: PaperRow) => {
    const { height } = pages[page - 1] ?? { height: 0 };
    return y < height * 0.25 || y > height * 0.85;
  };
  return rows.map((row) => ({ ...row, isRepeated: isAtEdge(row) && (seen.get(placeOf(row))?.size ?? 0) > 1 }));
}

/** Words that stand close together, as one cell of a table. */
export interface Cell {
  text: string;
  x: number;
  right: number;
}

export const gapBefore = (words: readonly Piece[], at: number): number => {
  const [before, word] = [words[at - 1], words[at]];
  return before && word ? word.x - before.right : Infinity;
};

/** A gap wider than this is no space between two words but one between two columns. */
export const isWide = (gap: number, height: number) => gap > 0.9 * height;

export function cellsOf({ words }: PaperRow): Cell[] {
  const cells: Cell[] = [];
  words.forEach(({ text, x, right, height }, at) => {
    const cell = cells.at(-1);
    if (!cell || isWide(gapBefore(words, at), height)) cells.push({ text, x, right });
    else {
      cell.text += ` ${text}`;
      cell.right = right;
    }
  });
  return cells;
}
