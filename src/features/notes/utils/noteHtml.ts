import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';

// What can be done with the text of a note without the editor, which is a large file and comes later.

/**
 * Converts legacy `.note-check-row` DOM markup into native TipTap TaskList HTML
 * and sanitizes HTML so older or synced notes render safely, read or written.
 */
export function normalizeLegacyNoteHtml(html: string): string {
  if (!html || !html.trim()) return '';
  if (!html.includes('note-check-row')) return sanitizeRichHtml(html);

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  doc.body.querySelectorAll('.note-check-row').forEach((row) => {
    const cb = row.querySelector('input[type="checkbox"]');
    const checked = cb?.hasAttribute('checked') ? 'true' : 'false';
    const text = (row.querySelector('.note-check-text')?.textContent || '').trim();
    const ul = doc.createElement('ul');
    ul.setAttribute('data-type', 'taskList');
    const li = doc.createElement('li');
    li.setAttribute('data-type', 'taskItem');
    li.setAttribute('data-checked', checked);
    const p = doc.createElement('p');
    p.textContent = text;
    li.appendChild(p);
    ul.appendChild(li);
    row.replaceWith(ul);
  });
  return sanitizeRichHtml(doc.body.innerHTML);
}

/** Whether a list has steps inside its steps. */
export function hasNestedOutline(html: string): boolean {
  if (!/<(?:ol|ul)[\s>]/i.test(html)) return false;
  return new DOMParser().parseFromString(html, 'text/html').querySelector('li ul, li ol') !== null;
}

/**
 * The text of a note to read, drawn without the editor but looking the same: the boxes of a checklist are only made
 * by the editor, an empty line needs something in it to be as high as the others, and behind a list or a heading the
 * editor keeps an empty line.
 */
export function htmlToRead(html: string): string {
  const { body } = new DOMParser().parseFromString(normalizeLegacyNoteHtml(html), 'text/html');
  if (body.lastElementChild && body.lastElementChild.nodeName !== 'P') body.append(document.createElement('p'));
  for (const line of body.querySelectorAll('p, h1, h2, h3')) {
    // The page shows every space here, as the editor does. That one takes several in a row for one.
    const words = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let part = words.nextNode(); part; part = words.nextNode()) {
      const one = part.textContent?.replace(/[ \t\r\n]+/g, ' ') ?? '';
      part.textContent = part === line.firstChild ? one.trimStart() : one;
    }
  }
  for (const line of body.querySelectorAll('p:empty')) line.append(document.createElement('br'));
  for (const item of body.querySelectorAll('li[data-checked]')) {
    const words = document.createElement('div');
    words.append(...[...item.childNodes].filter((part) => part.nodeName !== 'LABEL'));
    const only = words.firstElementChild;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.toggleAttribute('checked', item.getAttribute('data-checked') === 'true');
    const label = document.createElement('label');
    label.append(box, document.createElement('span'));
    item.replaceChildren(label, only?.nodeName === 'DIV' && words.childNodes.length === 1 ? only : words);
  }
  return body.innerHTML;
}

/**
 * The words of a note that has nothing but plain lines, one for each line, and null for every other note. Only such a
 * text can be written in a simple field without losing anything of it.
 */
export function plainWords(html: string): string | null {
  const parts = [...new DOMParser().parseFromString(html, 'text/html').body.childNodes];
  const lines: string[] = [];
  for (const part of parts) {
    const words = part.textContent ?? '';
    if (part.nodeType === Node.TEXT_NODE && !words.trim()) continue;
    if (!(part instanceof Element) || part.nodeName !== 'P' || part.attributes.length || words.includes('\n')) return null;
    const isEmpty = part.childNodes.length === 1 && part.firstChild?.nodeName === 'BR';
    if (part.childElementCount && !isEmpty) return null;
    lines.push(words);
  }
  return lines.join('\n');
}

/** The other way round, written the way the editor writes it. */
export function htmlFromWords(words: string): string {
  return words.split('\n').map((line) => {
    const part = document.createElement('p');
    part.textContent = line;
    return part.outerHTML;
  }).join('');
}

/** A text as it is stored. The empty lines at its end are not part of it. */
export const withoutLinesAtEnd = (html: string): string => html.replace(/(?:<p><\/p>)+$/, '');
