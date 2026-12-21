import type { Editor } from '@tiptap/react';
import { DOMParser, Slice, type Node } from '@tiptap/pm/model';
import { sanitizeRichHtml } from '../../../core/security/sanitizeHtml';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { prettifyNoteWithCache } from './noteImporter';

// ProseMirror documents are immutable. Retaining a reference lets us check the
// exact rich-text revision and undo without serializing the whole note on each edit.
export async function prepareTidy(editor: Editor, title: string) {
  const account = getActiveUserScopeId();
  const { doc, selection } = editor.state;
  const selected = !selection.empty;
  const from = selected ? selection.from : 0;
  const to = selected ? selection.to : doc.content.size;
  const original = doc.textBetween(from, to, '\n\n', '\n');
  const result = await prettifyNoteWithCache(title, original);
  const container = document.createElement('div');
  container.innerHTML = sanitizeRichHtml(result.html);
  const proposed = DOMParser.fromSchema(doc.type.schema).parse(container);
  if (!proposed.textContent.trim()) throw new Error('No usable suggestion. Your note is unchanged.');

  function current(revision: Node) {
    return !editor.isDestroyed && account === getActiveUserScopeId() && editor.state.doc === revision;
  }

  return {
    original, selected, result,
    current: () => current(doc),
    apply() {
      if (!current(doc)) return null;
      const tr = editor.state.tr.replaceRange(from, to, new Slice(proposed.content, 0, 0));
      if (!tr.docChanged) return null;
      editor.view.dispatch(tr);
      const applied = editor.state.doc;
      return () => {
        if (!current(applied)) return false;
        editor.view.dispatch(editor.state.tr.replaceWith(0, applied.content.size, doc.content));
        return true;
      };
    }
  };
}

export type TidyDraft = Awaited<ReturnType<typeof prepareTidy>>;
