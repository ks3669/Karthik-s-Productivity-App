import { useEffect, useRef, useState } from 'react';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import type { NotesSearchIndex, RelatedNoteHit } from '../../../core/search/searchEngine';
import { Notice } from '../../../core/ui/Notice';
import { PageHeader } from '../../../core/ui/PageHeader';
import { ScrollPlace } from '../../../core/ui/ScrollPlace';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { cleanSpokenNoteText } from '../../../core/voice/voiceCleaner';
import type { NoteItem } from '../../../domain/notes/types';
import { LIVE_MATCH_PLUGIN_KEY } from '../utils/liveMatchExtension';
import { markdownToTipTapHtml } from '../utils/noteImporter';
import { createNoteTipTapExtensions, hasNestedOutline, normalizeLegacyNoteHtml, storedHtml } from '../utils/tiptapConfig';
import { DiagramDialog } from './DiagramDialog';
import { type ActiveFormatMap, type DocCommand, DocToolbar } from './DocToolbar';
import { LinkedReminders } from './LinkedReminders';
import { RelatedNotesPanel } from './RelatedNotesPanel';

interface DocEditorProps {
  /** Give the editor `key={note.id}`: another note is another editor. */
  note: NoteItem;
  savedLabel: string;
  searchIndex: NotesSearchIndex;
  onUpdate: (id: string, patch: Partial<Pick<NoteItem, 'title' | 'html'>>) => void;
  onOpenRelatedNote: (id: string) => void;
  /** Says whether there was anything to make a reminder of. */
  onCreateReminder: (text: string) => Promise<boolean>;
  onOpenReminders: () => void;
  onBackToList: () => void;
  onDone: () => void;
}

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

function selectedWordsOrLine(editor: Editor): string {
  const { from, to, empty, $from } = editor.state.selection;
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  return (!empty && tidy(editor.state.doc.textBetween(from, to, ' '))) || tidy($from.parent.textContent);
}

function readActiveFormats(editor: Editor): ActiveFormatMap {
  return {
    h1: editor.isActive('heading', { level: 1 }),
    h2: editor.isActive('heading', { level: 2 }),
    bold: editor.isActive('bold'),
    italic: editor.isActive('italic'),
    underline: editor.isActive('underline'),
    ul: editor.isActive('bulletList'),
    ol: editor.isActive('orderedList'),
    checklist: editor.isActive('taskList')
  };
}

/** One step deeper into the list, or back out. False when the cursor is not in a list. */
function moveInList(editor: Editor, deeper: boolean): boolean {
  const item = ['taskItem', 'listItem'].find((name) => editor.isActive(name));
  if (!item) return false;
  const chain = editor.chain().focus();
  (deeper ? chain.sinkListItem(item) : chain.liftListItem(item)).run();
  return true;
}

export function DocEditor({
  note,
  savedLabel,
  searchIndex,
  onUpdate,
  onOpenRelatedNote,
  onCreateReminder,
  onOpenReminders,
  onBackToList,
  onDone
}: DocEditorProps) {
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<Editor | null>(null);
  // The note's text this editor already shows: what it was given, or what it saved last.
  const known = useRef(note.html);
  // That text the way the editor writes it. It differs in small ways, and that is not an edit.
  // Null until the editor is ready: what it changes before that, it did on its own.
  const written = useRef<string | null>(null);

  const [text, setText] = useState('');
  const [formats, setFormats] = useState<ActiveFormatMap>({});
  const [nested, setNested] = useState(false);
  const [folded, setFolded] = useState(false);
  const [related, setRelated] = useState<RelatedNoteHit[]>([]);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [reminded, setReminded] = useState<'added' | 'nothing' | null>(null);
  const words = countWords(text);

  const measure = (ed: Editor) => {
    setText(ed.getText());
    setNested(hasNestedOutline(ed.getHTML()));
    setFormats(readActiveFormats(ed));
  };

  const editor = useEditor({
    extensions: createNoteTipTapExtensions(
      'Start writing. Type “- ” for a list, “[] ” for a checklist or “# ” for a heading.',
      { enableLiveMatches: true }
    ),
    content: normalizeLegacyNoteHtml(note.html || ''),
    editorProps: {
      attributes: {
        class: 'note-editor',
        'aria-label': 'Note body'
      },
      handleKeyDown: (_view, event) => {
        const ed = editorRef.current;
        if (event.key !== 'Tab' || !ed || !moveInList(ed, !event.shiftKey)) return false;
        event.preventDefault();
        return true;
      }
    },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed;
      measure(ed);
    },
    onUpdate: ({ editor: ed }) => {
      measure(ed);
      const html = storedHtml(ed);
      if (written.current === null || html === written.current) return;
      written.current = html;
      known.current = html;
      onUpdate(note.id, { html });
    },
    onSelectionUpdate: ({ editor: ed }) => setFormats(readActiveFormats(ed))
  });

  // The note was changed somewhere else, in another tab or on another device. The cursor stays
  // where it was. This must not run for what was just typed here, or every letter would move it.
  useEffect(() => {
    if (!editor || note.html === known.current) return;
    known.current = note.html;
    const { from, to } = editor.state.selection;
    editor.commands.setContent(normalizeLegacyNoteHtml(note.html || ''), { emitUpdate: false });
    written.current = storedHtml(editor);
    const { doc, tr } = editor.state;
    const place = (at: number) => doc.resolve(Math.min(at, doc.content.size));
    editor.view.dispatch(tr.setSelection(TextSelection.between(place(from), place(to))));
    measure(editor);
  }, [editor, note.html]);

  // A new note starts with its title. In one that has a title, the text is what changes.
  useEffect(() => {
    // After a list the editor adds an empty last line with its first step. On iPhones and Android that step
    // would come in the middle of `focus`, and the app would stop with an error. So it is taken before.
    editor?.view.dispatch(editor.state.tr);
    // Whatever changes from here on, the person wrote. The editor's own "create" comes a moment too late
    // for that: words typed before it would be seen in the note, but never saved.
    if (editor) written.current = storedHtml(editor);
    if (note.title.trim()) editor?.commands.focus('start', { scrollIntoView: false });
    else titleRef.current?.focus();
  }, [editor]);

  useEffect(() => {
    const timer = window.setTimeout(() => setRelated(searchIndex.findRelated(note.id, note.title, text, 3)), 250);
    return () => window.clearTimeout(timer);
  }, [text, note.id, note.title, searchIndex]);

  const highlight = (terms: string[]) => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(LIVE_MATCH_PLUGIN_KEY, terms));
  };

  useEffect(() => {
    if (!reminded) return;
    const timer = window.setTimeout(() => setReminded(null), 5000);
    return () => window.clearTimeout(timer);
  }, [reminded]);

  const voice = useSpeechToText({
    continuous: true,
    onFinal: (spoken) => {
      const cleaned = cleanSpokenNoteText(spoken);
      if (!editor || editor.isDestroyed || !cleaned) return;
      if (cleaned.includes('\n')) {
        editor.chain().focus().insertContent(markdownToTipTapHtml(cleaned)).run();
        return;
      }
      const { $from } = editor.state.selection;
      const before = $from.parent.textContent.slice(0, $from.parentOffset);
      editor.chain().focus().insertContent(`${/\S$/.test(before) ? ' ' : ''}${cleaned}`).run();
    }
  });

  const run = (command: DocCommand) => {
    if (command === 'collapseOutline') return setFolded((on) => !on);
    if (command === 'dictate') return voice.toggle();
    if (command === 'diagram') return setDiagramOpen(true);
    if (!editor) return;
    if (command === 'remind') {
      void onCreateReminder(selectedWordsOrLine(editor)).then((made) => setReminded(made ? 'added' : 'nothing'));
      return;
    }
    if (command === 'indent' || command === 'outdent') {
      moveInList(editor, command === 'indent');
      return;
    }
    const chain = editor.chain().focus();
    const format = {
      h1: () => chain.toggleHeading({ level: 1 }),
      h2: () => chain.toggleHeading({ level: 2 }),
      bold: () => chain.toggleBold(),
      italic: () => chain.toggleItalic(),
      underline: () => chain.toggleUnderline(),
      ul: () => chain.toggleBulletList(),
      ol: () => chain.toggleOrderedList(),
      checklist: () => chain.toggleTaskList()
    };
    format[command]().run();
  };

  return (
    <div className="fade-in">
      <ScrollPlace name={note.id} />
      <PageHeader back={{ label: 'Notes', onClick: onBackToList }}>
        {reminded ? (
          <span className="note-saved" role="status">
            {reminded === 'added' ? (
              <>
                Added to Reminders{' '}
                <button type="button" className="link-btn" onClick={onOpenReminders}>
                  Open
                </button>
              </>
            ) : (
              'Put the cursor on a line first'
            )}
          </span>
        ) : (
          savedLabel && (
            <span className="note-saved">
              <span className="note-word-count">
                {words} {words === 1 ? 'word' : 'words'} ·{' '}
              </span>
              {savedLabel}
            </span>
          )
        )}
        <button type="button" className="btn btn-primary" onClick={onDone}>
          Done
        </button>
      </PageHeader>

      <DocToolbar
        activeFormats={formats}
        outlineCollapsed={folded}
        canFold={nested}
        canDiagram={words > 0}
        isDictating={voice.listening}
        voiceSupported={voice.supported}
        onCommand={run}
      />

      {(voice.listening || voice.error) && (
        <Notice className="note-voice" error={Boolean(voice.error)} onClose={voice.error ? voice.clearError : undefined}>
          {voice.error || voice.interimText || 'Listening… say “new line” or “bullet point” to start one'}
        </Notice>
      )}

      <div className="note-title note-title-edit" data-title={note.title}>
        <textarea
          ref={titleRef}
          rows={1}
          value={note.title}
          onChange={(event) => onUpdate(note.id, { title: event.target.value.replace(/\s*\n\s*/g, ' ') })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            editor?.commands.focus('start');
          }}
          placeholder="Title"
          aria-label="Note title"
        />
      </div>
      <EditorContent editor={editor} className={`note-body${folded ? ' outline-collapsed' : ''}`} />

      <div className="note-after">
        <LinkedReminders
          noteId={note.id}
          noteTitle={note.title || 'Untitled Note'}
          noteHtml={note.html}
          onOpenReminders={onOpenReminders}
        />
        {related.length > 0 && <RelatedNotesPanel hits={related} onOpenNote={onOpenRelatedNote} onPoint={highlight} />}
      </div>

      {diagramOpen && (
        <DiagramDialog
          title={note.title}
          html={editor ? storedHtml(editor) : note.html}
          onClose={() => setDiagramOpen(false)}
        />
      )}
    </div>
  );
}
