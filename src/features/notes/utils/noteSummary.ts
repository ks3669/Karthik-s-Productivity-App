import { gist, tidy } from './noteGist';

export function isNoteEffectivelyEmpty(title: string, html: string): boolean {
  if ((title || '').replace(/\u00a0/g, ' ').trim().length > 0) {
    return false;
  }
  const rawHtml = (html || '').trim();
  if (!rawHtml) return true;

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const text = (doc.body.textContent || '').replace(/\u00a0/g, ' ').trim();
  return text.length === 0;
}

/** All words in one line, with a space where one line ends and the next begins. */
function allWords(body: HTMLElement): string {
  body.querySelectorAll('p, div, li, ol, ul, h1, h2, h3, br').forEach((el) => {
    el.before(' ');
    el.after(' ');
  });
  return tidy(body.textContent);
}

export function getNoteWordCount(html: string): number {
  if (!html || !html.trim()) return 0;
  const words = allWords(new DOMParser().parseFromString(html, 'text/html').body);
  return words ? words.split(' ').length : 0;
}

/** The text of one block, cut where the person began a new line. */
function linesIn(block: Element): string[] {
  const copy = block.cloneNode(true) as Element;
  copy.querySelectorAll('ol, ul').forEach((inner) => inner.remove());
  // Pasted text may have line ends of its own in the middle of a sentence. They count only in code.
  copy.querySelectorAll('br').forEach((end) => end.replaceWith('\u2028'));
  return (copy.textContent ?? '').split(block.localName === 'pre' ? /[\n\u2028]/ : '\u2028').map(tidy).filter(Boolean);
}

/**
 * What a note is about, for a list: its most telling sentence in its own words. Headings and
 * finished tasks are left out, because they say least about what is in it.
 */
export function noteExcerpt(html: string, title = ''): string {
  const { body } = new DOMParser().parseFromString(html || '', 'text/html');
  const lines = [...body.querySelectorAll('p, li, pre, .note-check-row')]
    // A list item holds its words in a paragraph of its own.
    .filter((block) => !(block.localName === 'p' && block.closest('li')))
    .map((block) => ({
      texts: linesIn(block),
      done: block.getAttribute('data-checked') === 'true' || Boolean(block.querySelector(':scope > input[checked]'))
    }))
    .filter((line) => line.texts.length);
  const open = lines.filter((line) => !line.done);
  if (open.length > 0) return gist(title, open.flatMap((line) => line.texts));
  return lines.length ? 'All done' : gist(title, [allWords(body)].filter(Boolean)) || 'No text yet';
}

export function formatNoteDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Dec 3", and with its year when that is not this one. */
function shortDate(ts: number): string {
  if (new Date(ts).getFullYear() !== new Date().getFullYear()) return formatNoteDate(ts);
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatNoteUpdatedLabel(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return diffDay < 7 ? `${diffDay}d ago` : shortDate(ts);
}

/** The same, inside a sentence: "Changed 2h ago". */
export function changedLabel(ts: number): string {
  return `Changed ${formatNoteUpdatedLabel(ts).replace('Just', 'just')}`;
}

export const createdLabel = (ts: number): string => `Created ${shortDate(ts)}`;

/** The number stays with its word at the end of a line. */
export const wordsLabel = (count: number): string => `${count}\u00a0${count === 1 ? 'word' : 'words'}`;

/** What a note is called where its title is needed, also when it has none. */
export const noteName = ({ title }: { title: string }): string => title.trim() || 'Untitled Note';
