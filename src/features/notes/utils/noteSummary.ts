const tidy = (text: string | null) => (text || '').replace(/\s+/g, ' ').trim();

function directItemText(el: Element): string {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('ol, ul').forEach((sub) => sub.remove());
  return tidy(clone.textContent);
}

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

export function getNoteWordCount(html: string): number {
  if (!html || !html.trim()) return 0;
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.body.querySelectorAll('p, div, li, ol, ul, h1, h2, h3, br').forEach((el) => {
    el.before(' ');
    el.after(' ');
  });
  const txt = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  return txt ? txt.split(/\s+/).length : 0;
}

/**
 * The first words of a note for a list: its own words, not a sentence about them. Headings and
 * finished tasks are left out, because they say least about what is in it.
 */
export function noteExcerpt(html: string): string {
  const { body } = new DOMParser().parseFromString(html || '', 'text/html');
  const lines = [...body.querySelectorAll('p, li, pre, .note-check-row')]
    // A list item holds its words in a paragraph of its own.
    .filter((block) => !(block.localName === 'p' && block.closest('li')))
    .map((block) => ({
      text: block.localName === 'li' ? directItemText(block) : tidy(block.textContent),
      done: block.getAttribute('data-checked') === 'true' || Boolean(block.querySelector(':scope > input[checked]'))
    }))
    .filter((line) => line.text);
  const open = lines.filter((line) => !line.done);
  if (open.length === 0) return lines.length ? 'All done' : tidy(body.textContent) || 'No text yet';
  // Enough for two lines on any screen. The page cuts it where the row ends.
  return open.reduce((all, { text }) => {
    if (all.length > 240) return all;
    return all ? `${all}${/[.!?:;,…]$/.test(all) ? ' ' : ' · '}${text}` : text;
  }, '').slice(0, 320);
}

export function formatNoteDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatNoteUpdatedLabel(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  const sameYear = new Date(ts).getFullYear() === new Date().getFullYear();
  return sameYear ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : formatNoteDate(ts);
}

/** The same, inside a sentence: "Changed 2h ago". */
export function changedLabel(ts: number): string {
  return `Changed ${formatNoteUpdatedLabel(ts).replace('Just', 'just')}`;
}
