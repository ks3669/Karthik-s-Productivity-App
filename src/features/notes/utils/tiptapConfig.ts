import Placeholder from '@tiptap/extension-placeholder';
import StarterKit from '@tiptap/starter-kit';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import Underline from '@tiptap/extension-underline';
import { LiveMatchHighlight } from './liveMatchExtension';

/**
 * Converts legacy `.note-check-row` DOM markup into native TipTap TaskList HTML
 * so older notes render identically in both Focus Reader and Focus Editor modes.
 */
export function normalizeLegacyNoteHtml(html: string): string {
  if (!html || !html.trim()) return '';
  if (!html.includes('note-check-row')) return html;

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
  return doc.body.innerHTML;
}

export function createNoteTipTapExtensions(
  placeholderText?: string,
  { enableLiveMatches = false }: { enableLiveMatches?: boolean } = {}
) {
  const base = [
    StarterKit.configure({
      heading: { levels: [1, 2] },
      bulletList: { keepMarks: true },
      orderedList: { keepMarks: true }
    }),
    Underline,
    TaskList,
    TaskItem.configure({ nested: true }),
    ...(enableLiveMatches ? [LiveMatchHighlight] : [])
  ];

  if (placeholderText) {
    return [...base, Placeholder.configure({ placeholder: placeholderText })];
  }
  return base;
}

export function hasNestedOutline(html: string): boolean {
  if (!html) return false;
  return /<(ol|ul)[\s>][\s\S]*<(ol|ul)[\s>]/i.test(html);
}
