import { useLayoutEffect, useRef, useState } from 'react';
import type { EditorView } from '@tiptap/pm/view';
import { useEditor, type Editor } from '@tiptap/react';
import type { TypedText } from '../components/EarlyText';
import { LinePlaces } from '../utils/linePlaces';
import { endOfWords, moveInList, placeInLines, showText } from '../utils/noteEditor';
import { htmlFromWords, normalizeLegacyNoteHtml } from '../utils/noteHtml';
import { createNoteTipTapExtensions, storedHtml } from '../utils/tiptapConfig';

/** Ticking a box is the one change that needs no writing. While somebody writes, the box does it by itself. */
function tick(view: EditorView, event: Event) {
  const box = event.target as HTMLInputElement;
  const row = box.closest('li[data-checked]');
  if (view.editable || !row) return;
  const inside = view.state.doc.resolve(view.posAtDOM(row, 0));
  if (inside.parent.type.name !== 'taskItem') return;
  view.dispatch(
    view.state.tr.setNodeMarkup(inside.before(), undefined, { ...inside.parent.attrs, checked: box.checked })
  );
}

interface NoteText {
  /** The text as it is saved. */
  html: string;
  /** What was typed before the editor came, with its cursor. The spaces and empty lines at its end are still in it. */
  typed: TypedText | null;
  isWriting: boolean;
  onChange: (html: string) => void;
}

/**
 * The text of one open note. Reading and writing are the same editor, only that it takes no letters
 * while somebody reads. So pressing "Edit" moves no word, and nothing has to be drawn again.
 */
export function useNoteEditor({ html, typed, isWriting, onChange }: NoteText): Editor | null {
  // The text on the screen: what was given, or what was saved last.
  const known = useRef(html);
  // The same the way the editor writes it. It differs in small ways, and that is not a change.
  // Null until the editor has taken its own first step.
  const written = useRef<string | null>(null);
  const writing = useRef(isWriting);
  writing.current = isWriting;

  // Given to the editor once. It takes every new object for a change, and would look at the whole text again.
  const [settings] = useState(() => ({
    content: typed ? htmlFromWords(typed.words) : normalizeLegacyNoteHtml(html),
    // Without this, the space behind the last word would be gone, and the next word would stick to it.
    parseOptions: typed ? { preserveWhitespace: 'full' as const } : {},
    extensions: [...createNoteTipTapExtensions('Write something…'), LinePlaces],
    editorProps: {
      attributes: () => ({ class: 'note-editor has-bells', 'aria-label': writing.current ? 'Note body' : 'Note contents' }),
      handleKeyDown: (view: EditorView, event: KeyboardEvent) => {
        const { editor } = view.dom as HTMLElement & { editor?: Editor };
        if (event.key !== 'Tab' || !editor || !moveInList(editor, !event.shiftKey)) return false;
        event.preventDefault();
        return true;
      },
      handleDOMEvents: { change: tick }
    }
  }));

  const editor = useEditor({
    ...settings,
    editable: isWriting,
    onUpdate: ({ editor: changed }) => {
      const now = storedHtml(changed);
      if (written.current === null || now === written.current) return;
      written.current = now;
      known.current = now;
      onChange(now);
    }
  });

  // The cursor waits behind the last word, until somebody presses elsewhere. This has to be the first step
  // the editor takes: after a list it adds an empty last line along with it. On iPhones and Android that
  // would else come in the middle of `focus`, and the app would stop with an error.
  useLayoutEffect(() => {
    if (!editor) return;
    const { doc, tr } = editor.state;
    editor.view.dispatch(tr.setSelection(typed?.hasKeyboard ? placeInLines(doc, typed.from, typed.to) : endOfWords(doc)));
    // Whatever changes from here on, the person wrote. The editor's own "create" comes a moment too late
    // for that: words typed before it would be seen in the note, but never saved.
    written.current = storedHtml(editor);
    if (!typed?.hasKeyboard) return;
    editor.view.focus();
    editor.commands.scrollIntoView();
  }, [editor, typed]);

  useLayoutEffect(() => {
    if (!editor || editor.isEditable === isWriting) return;
    editor.setEditable(isWriting, false);
    // Closes the keyboard of a phone, too.
    if (!isWriting) editor.commands.blur();
  }, [editor, isWriting]);

  // The note was changed somewhere else. This must not run for what was just typed here, or every
  // letter would be put in twice and move the cursor. So it looks right when the page changes: a moment
  // later the next letter can be there already, and the text that was saved before it would take it away.
  useLayoutEffect(() => {
    if (!editor || html === known.current) return;
    known.current = html;
    showText(editor, normalizeLegacyNoteHtml(html));
    written.current = storedHtml(editor);
  }, [editor, html]);

  return editor;
}
