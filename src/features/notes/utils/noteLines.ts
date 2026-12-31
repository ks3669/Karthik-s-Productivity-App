import type { LineKind } from '../../../domain/reminders/lineOffer';

export interface NoteLine {
  words: string;
  kind: LineKind;
}

/** Headings, quotes, code and tables are no place for something to do. */
const OTHER = 'h1, h2, h3, h4, h5, h6, blockquote, pre, table';
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, pre, li';

function kindOf(block: Element): LineKind {
  if (block.closest(OTHER)) return 'other';
  const item = block.closest('li');
  if (!item) return 'plain';
  if (item.getAttribute('data-type') === 'taskItem') return item.getAttribute('data-checked') === 'true' ? 'other' : 'box';
  return item.parentElement?.nodeName === 'OL' ? 'number' : 'bullet';
}

/** What stands in one block, without the lists below it. Shift and Enter begin a new line inside of it. */
function linesOf(block: Element): string[] {
  const lines = [''];
  const read = (part: Node) => {
    if (part.nodeName === 'BR') lines.push('');
    else if (part.nodeType === Node.TEXT_NODE) lines[lines.length - 1] += part.textContent ?? '';
    else if (!/^(?:UL|OL|LABEL|P)$/.test(part.nodeName)) part.childNodes.forEach(read);
  };
  block.childNodes.forEach(read);
  return lines;
}

/** The lines of a note as somebody reads them, each with where it stands. */
export function noteLines(html: string): NoteLine[] {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  return [...body.querySelectorAll(BLOCKS)].flatMap((block) => {
    const kind = kindOf(block);
    return linesOf(block).map((line) => ({ words: line.replace(/\s+/g, ' ').trim(), kind }));
  }).filter(({ words }) => words);
}
