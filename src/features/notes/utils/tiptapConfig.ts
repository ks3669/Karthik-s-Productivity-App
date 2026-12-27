import { Mark, markInputRule, markPasteRule, type Editor } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import StarterKit from '@tiptap/starter-kit';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import Underline from '@tiptap/extension-underline';
import { LiveMatchHighlight } from './liveMatchExtension';
import { withoutLinesAtEnd } from './noteHtml';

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
  return editor.isEmpty ? '' : withoutLinesAtEnd(editor.getHTML());
}
