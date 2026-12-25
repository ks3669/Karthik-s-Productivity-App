import { Mark, markInputRule, markPasteRule, type Editor } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import StarterKit from '@tiptap/starter-kit';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import Underline from '@tiptap/extension-underline';
import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import { LiveMatchHighlight } from './liveMatchExtension';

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

/**
 * Words between two stars are slanted, and bold between two pairs of them. The same with underscores. The
 * signs have to touch the words. The library does not ask for that, so it took "5 * 3 * 2 = 30" for a
 * slanted " 3 ", and the stars were gone.
 */
const SIGNS: Record<string, RegExp[]> = {
  italic: [/(?:^|\s)\*([^\s*](?:[^*]*[^\s*])?)\*/, /(?:^|\s)_([^\s_](?:[^_]*[^\s_])?)_/],
  bold: [/(?:^|\s)\*\*([^\s*](?:[^*]*[^\s*])?)\*\*/, /(?:^|\s)__([^\s_](?:[^_]*[^\s_])?)__/]
};

/** The library's own set, only with these signs instead of its own. */
const Starter = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((part) => {
      const signs = SIGNS[part.name];
      if (!signs || !(part instanceof Mark)) return part;
      return part.extend({
        addInputRules() {
          return signs.map((sign) => markInputRule({ find: new RegExp(sign.source + '$'), type: this.type }));
        },
        addPasteRules() {
          return signs.map((sign) => markPasteRule({ find: new RegExp(sign, 'g'), type: this.type }));
        }
      });
    });
  }
});

/** `hint` stands in an empty note while somebody writes. */
export function createNoteTipTapExtensions(hint = '') {
  return [
    Starter.configure({
      underline: false, // Registered explicitly below.
      // The sanitizer drops these, so one made while typing would vanish again.
      link: false,
      strike: false,
      horizontalRule: false,
      heading: { levels: [1, 2] },
      bulletList: { keepMarks: true },
      orderedList: { keepMarks: true }
    }),
    Underline,
    TaskList,
    // Without this answer the library puts a box that is ticked while reading back at once.
    TaskItem.configure({ nested: true, onReadOnlyChecked: () => true }),
    LiveMatchHighlight,
    Placeholder.configure({ placeholder: hint })
  ];
}

/** A note's text as it is stored. The empty line the editor keeps at the end is not part of it. */
export function storedHtml(editor: Editor): string {
  return editor.isEmpty ? '' : editor.getHTML().replace(/(?:<p><\/p>)+$/, '');
}

/** Whether a list has steps inside its steps. */
export function hasNestedOutline(html: string): boolean {
  if (!/<(?:ol|ul)[\s>]/i.test(html)) return false;
  return new DOMParser().parseFromString(html, 'text/html').querySelector('li ul, li ol') !== null;
}
