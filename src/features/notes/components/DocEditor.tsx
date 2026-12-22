import { prepareTidy, type TidyDraft } from '../utils/tidyDraft';
import { DiagramDialog } from './DiagramDialog';
import { TidyPreview } from './TidyPreview';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { ArrowLeft, Check } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { createScheduledRemindersBatch } from '../../../core/bridge/playgroundBridge';
import type { NotesSearchIndex, RelatedNoteHit } from '../../../core/search/searchEngine';
import { useSpeechToText } from '../../../core/voice/useSpeechToText';
import { cleanSpokenNoteText } from '../../../core/voice/voiceCleaner';
import type { NoteItem } from '../../../domain/notes/types';
import { LIVE_MATCH_PLUGIN_KEY } from '../utils/liveMatchExtension';
import {
  markdownToTipTapHtml,
  type ExtractedReminderCandidate
} from '../utils/noteImporter';
import { createNoteTipTapExtensions, normalizeLegacyNoteHtml } from '../utils/tiptapConfig';
import { type ActiveFormatMap, type DocCommand, DocToolbar } from './DocToolbar';
import { LinkedRemindersStrip } from './LinkedRemindersStrip';
import { RelatedNotesPanel } from './RelatedNotesPanel';

interface DocEditorProps {
  note: NoteItem;
  focusTitleToken: number;
  savedLabel: string;
  searchIndex?: NotesSearchIndex;
  onUpdate: (id: string, patch: Partial<Pick<NoteItem, 'title' | 'html'>>) => void;
  onOpenRelatedNote?: (id: string) => void;
  onCreateReminder?: (text: string) => void;
  onOpenReminders?: () => void;
  onBackToList: () => void;
  onSaveDone: () => void;
}

function countWordsFromText(text: string): number {
  const cleaned = text.trim();
  return cleaned ? cleaned.split(/\s+/).length : 0;
}

function extractSelectionOrBlockText(editor: Editor): string {
  const { from, to, empty, $from } = editor.state.selection;
  if (!empty) {
    const selected = editor.state.doc.textBetween(from, to, ' ').replace(/\s+/g, ' ').trim();
    if (selected) return selected;
  }
  return ($from.parent.textContent || '').replace(/\s+/g, ' ').trim();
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

export function DocEditor({
  note,
  focusTitleToken,
  savedLabel,
  searchIndex,
  onUpdate,
  onOpenRelatedNote,
  onCreateReminder,
  onOpenReminders,
  onBackToList,
  onSaveDone
}: DocEditorProps) {
  const titleRef = useRef<HTMLInputElement>(null);
  const activeNoteIdRef = useRef(note.id);
  const onUpdateRef = useRef(onUpdate);
  const lastEmittedHtmlRef = useRef<string>(normalizeLegacyNoteHtml(note.html || ''));
  const loadedNoteIdRef = useRef<string>(note.id);
  const editorInstanceRef = useRef<Editor | null>(null);
  const lastLiveTermsSigRef = useRef<string>('');

  const [wordCount, setWordCount] = useState(0);
  const [liveBodyText, setLiveBodyText] = useState('');
  const [relatedNotes, setRelatedNotes] = useState<RelatedNoteHit[]>([]);
  const [activeFormats, setActiveFormats] = useState<ActiveFormatMap>({});
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [isTidying, setIsTidying] = useState(false);
  const [draft, setDraft] = useState<TidyDraft | null>(null);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const request = useRef(0);
  const [tidyNotice, setTidyNotice] = useState<{
    message: string;
    reminders: ExtractedReminderCandidate[];
    addedCount?: number;
    undo?: () => boolean;
  } | null>(null);

  const voice = useSpeechToText({
    continuous: true,
    onFinal: (spoken) => {
      const ed = editorInstanceRef.current;
      if (!ed || ed.isDestroyed) return;
      const cleaned = cleanSpokenNoteText(spoken);
      if (!cleaned) return;

      if (cleaned.includes('\n')) {
        ed.chain().focus().insertContent(markdownToTipTapHtml(cleaned)).run();
        return;
      }

      const { $from } = ed.state.selection;
      const textBefore = $from.parent.textContent.slice(0, $from.parentOffset);
      const needsSpace = textBefore.length > 0 && !/\s$/.test(textBefore);
      ed.chain().focus().insertContent(`${needsSpace ? ' ' : ''}${cleaned}`).run();
    }
  });

  activeNoteIdRef.current = note.id;
  onUpdateRef.current = onUpdate;

  const editor = useEditor({
    extensions: createNoteTipTapExtensions(
      'Write freely... Type "1. " for numbered notes, press Tab for sub-numbering (1.1.), or Check for tasks.',
      { enableLiveMatches: true }
    ),
    content: normalizeLegacyNoteHtml(note.html || ''),
    editorProps: {
      attributes: {
        class: 'note-editor',
        'aria-label': 'Note body'
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Tab' && editorInstanceRef.current) {
          const ed = editorInstanceRef.current;
          if (ed.isActive('taskItem')) {
            event.preventDefault();
            if (event.shiftKey) {
              ed.chain().focus().liftListItem('taskItem').run();
            } else {
              ed.chain().focus().sinkListItem('taskItem').run();
            }
            return true;
          }
          if (ed.isActive('listItem')) {
            event.preventDefault();
            if (event.shiftKey) {
              ed.chain().focus().liftListItem('listItem').run();
            } else {
              ed.chain().focus().sinkListItem('listItem').run();
            }
            return true;
          }
        }
        return false;
      }
    },
    onCreate: ({ editor: ed }) => {
      editorInstanceRef.current = ed;
      const txt = ed.getText();
      setLiveBodyText(txt);
      setWordCount(countWordsFromText(txt));
      setActiveFormats(readActiveFormats(ed));
    },
    onUpdate: ({ editor: ed }) => {
      const nextHtml = ed.isEmpty ? '' : ed.getHTML();
      const txt = ed.getText();
      lastEmittedHtmlRef.current = nextHtml;
      setLiveBodyText(txt);
      setWordCount(countWordsFromText(txt));
      setActiveFormats(readActiveFormats(ed));
      onUpdateRef.current(activeNoteIdRef.current, { html: nextHtml });
    },
    onSelectionUpdate: ({ editor: ed }) => {
      setActiveFormats(readActiveFormats(ed));
    }
  });

  useEffect(() => {
    editorInstanceRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const normalized = normalizeLegacyNoteHtml(note.html || '');
    const noteSwitched = loadedNoteIdRef.current !== note.id;

    if (noteSwitched) {
      loadedNoteIdRef.current = note.id;
      lastEmittedHtmlRef.current = normalized;
      setOutlineCollapsed(false);
      editor.commands.setContent(normalized, { emitUpdate: false });
      const txt = editor.getText();
      setLiveBodyText(txt);
      setWordCount(countWordsFromText(txt));
      setActiveFormats(readActiveFormats(editor));
      return;
    }

    if (normalized !== lastEmittedHtmlRef.current) {
      lastEmittedHtmlRef.current = normalized;
      editor.commands.setContent(normalized, { emitUpdate: false });
      const txt = editor.getText();
      setLiveBodyText(txt);
      setWordCount(countWordsFromText(txt));
      setActiveFormats(readActiveFormats(editor));
    }
  }, [editor, note.id, note.html]);

  // Real-time related notes detection + live word highlighting inside TipTap while writing.
  useEffect(() => {
    if (!searchIndex) {
      setRelatedNotes([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const hits = searchIndex.findRelated(note.id, note.title, liveBodyText, 3);
      setRelatedNotes(hits);

      const ed = editorInstanceRef.current;
      if (ed && !ed.isDestroyed) {
        const allTerms = Array.from(new Set(hits.flatMap((h) => h.matchedTerms)));
        const sig = allTerms.join('|');
        if (sig !== lastLiveTermsSigRef.current) {
          lastLiveTermsSigRef.current = sig;
          ed.view.dispatch(ed.state.tr.setMeta(LIVE_MATCH_PLUGIN_KEY, allTerms));
        }
      }
    }, 120);

    return () => window.clearTimeout(timer);
  }, [liveBodyText, note.id, note.title, searchIndex]);

  useEffect(() => {
    if (focusTitleToken > 0) {
      titleRef.current?.focus();
    }
  }, [focusTitleToken]);

  useEffect(() => {
    voice.stop();
  }, [note.id, voice.stop]);

  useEffect(() => {
    const reset = () => {
      request.current++;
      setIsTidying(false);
      setDraft(null);
      setTidyNotice(null);
    };
    reset();
    window.addEventListener('playground:storage-scope-changed', reset);
    return () => {
      request.current++;
      window.removeEventListener('playground:storage-scope-changed', reset);
    };
  }, [note.id, note.title, editor]);

  const stale = () => setTidyNotice({
    message: 'Your note changed. Nothing was replaced. Run Tidy again to review the latest text.',
    reminders: []
  });

  const handleTidyNote = useCallback(async () => {
    if (!editor || isTidying) return;
    const ticket = ++request.current;
    voice.stop();
    setIsTidying(true);
    setTidyNotice(null);
    try {
      const suggestion = await prepareTidy(editor, note.title);
      if (ticket !== request.current) return;
      if (!suggestion.current()) return stale();
      setDraft(suggestion);
    } catch (error) {
      if (ticket === request.current) setTidyNotice({
        message: error instanceof Error ? error.message : 'Formatting failed. Your note is unchanged.',
        reminders: []
      });
    } finally {
      if (ticket === request.current) setIsTidying(false);
    }
  }, [editor, isTidying, note.title, voice]);

  const applyTidy = () => {
    if (!draft) return;
    setDraft(null);
    const undo = draft.apply();
    if (!undo) return stale();
    setTidyNotice({ message: 'Formatting applied.', reminders: draft.result.reminders, undo });
  };

  const handleCommand = useCallback(
    (cmd: DocCommand) => {
      if (cmd === 'collapseOutline') {
        setOutlineCollapsed((prev) => !prev);
        return;
      }
      if (cmd === 'dictate') {
        voice.toggle();
        return;
      }
      if (cmd === 'tidy') {
        void handleTidyNote();
        return;
      }
      if (cmd === 'diagram') {
        setDiagramOpen(true);
        return;
      }
      if (!editor) return;

      if (cmd === 'remind') {
        const text = extractSelectionOrBlockText(editor);
        onCreateReminder?.(text);
        return;
      }

      switch (cmd) {
        case 'h1':
          editor.chain().focus().toggleHeading({ level: 1 }).run();
          break;
        case 'h2':
          editor.chain().focus().toggleHeading({ level: 2 }).run();
          break;
        case 'bold':
          editor.chain().focus().toggleBold().run();
          break;
        case 'italic':
          editor.chain().focus().toggleItalic().run();
          break;
        case 'underline':
          editor.chain().focus().toggleUnderline().run();
          break;
        case 'ul':
          editor.chain().focus().toggleBulletList().run();
          break;
        case 'ol':
          editor.chain().focus().toggleOrderedList().run();
          break;
        case 'checklist':
          editor.chain().focus().toggleTaskList().run();
          break;
        case 'indent':
          if (editor.isActive('taskItem')) {
            editor.chain().focus().sinkListItem('taskItem').run();
          } else {
            editor.chain().focus().sinkListItem('listItem').run();
          }
          break;
        case 'outdent':
          if (editor.isActive('taskItem')) {
            editor.chain().focus().liftListItem('taskItem').run();
          } else {
            editor.chain().focus().liftListItem('listItem').run();
          }
          break;
      }
    },
    [editor, handleTidyNote, onCreateReminder, voice]
  );

  const handleFlushAndDone = () => {
    if (editor) {
      const nextHtml = editor.isEmpty ? '' : editor.getHTML();
      if (nextHtml !== lastEmittedHtmlRef.current) {
        lastEmittedHtmlRef.current = nextHtml;
        onUpdate(note.id, { html: nextHtml });
      }
    }
    onSaveDone();
  };

  return (
    <m.div
      key={`note-edit-${note.id}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      data-notes-doc-pane="true"
      className="notes-doc-pane flex-1 flex flex-col min-w-0"
    >
      <div className="note-focus-topbar note-editor-topbar">
        <button type="button" onClick={onBackToList} className="note-focus-back-btn">
          <ArrowLeft size={15} aria-hidden="true" />
          <span>All Notes</span>
        </button>

        <div className="flex items-center gap-2.5">
          <span className="note-editor-saved-badge">{savedLabel}</span>
          <button type="button" onClick={handleFlushAndDone} className="note-focus-primary-btn">
            <Check size={14} aria-hidden="true" />
            <span>Save &amp; Done</span>
          </button>
        </div>
      </div>

      <div className="note-editor-title-wrap">
        <input
          ref={titleRef}
          type="text"
          value={note.title}
          onChange={(e) => onUpdate(note.id, { title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              editor?.commands.focus();
            }
          }}
          placeholder="Untitled Note"
          aria-label="Note title"
          className="note-title-input"
        />
      </div>

      <DocToolbar
        wordCount={wordCount}
        activeFormats={activeFormats}
        outlineCollapsed={outlineCollapsed}
        isDictating={voice.listening}
        voiceSupported={voice.supported}
        isTidying={isTidying}
        canTidy={wordCount > 0}
        onCommand={handleCommand}
      />

      {draft && <TidyPreview draft={draft} apply={applyTidy} discard={() => setDraft(null)} />}
      {diagramOpen && (
        <DiagramDialog
          title={note.title}
          html={editor && !editor.isEmpty ? editor.getHTML() : note.html}
          onClose={() => setDiagramOpen(false)}
        />
      )}

      {(voice.listening || voice.error || tidyNotice) && (
        <div
          className={`voice-status-banner is-notes${voice.error ? ' is-error' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span>
            {voice.error
              ? voice.error
              : voice.listening
                ? voice.interimText
                  ? `Hearing: "${voice.interimText}"`
                  : 'Listening... speak naturally (say "new line" or "bullet point" for structure)'
                : tidyNotice?.addedCount
                  ? `Added ${tidyNotice.addedCount} ${tidyNotice.addedCount === 1 ? 'reminder' : 'reminders'} to Reminders.`
                  : tidyNotice?.message}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            {tidyNotice?.undo && (
              <button type="button" className="voice-status-dismiss" onClick={() => {
                if (tidyNotice.undo?.()) setTidyNotice(null);
                else setTidyNotice({ message: 'Later edits were kept. Use editor undo to step back.', reminders: [] });
              }}>Undo formatting</button>
            )}
            {tidyNotice && tidyNotice.reminders.length > 0 && !tidyNotice.addedCount && (
              <button
                type="button"
                className="voice-status-action"
                    onClick={async () => {
                  const count = await createScheduledRemindersBatch(
                    tidyNotice.reminders.map((r) => ({
                      title: r.title,
                      date: r.date,
                      time: r.time,
                      tag: r.tag,
                      sourceNoteId: note.id,
                      sourceNoteTitle: note.title || 'Untitled Note'
                    }))
                  );
                  setTidyNotice({ ...tidyNotice, reminders: [], addedCount: count });
                }}
              >
                Add {tidyNotice.reminders.length}{' '}
                {tidyNotice.reminders.length === 1 ? 'reminder' : 'reminders'}
              </button>
            )}
            {(voice.error || tidyNotice) && (
              <button
                type="button"
                className="voice-status-dismiss"
                onClick={() => {
                  voice.clearError();
                  setTidyNotice(null);
                }}
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      <LinkedRemindersStrip
        noteId={note.id}
        noteTitle={note.title || 'Untitled Note'}
        noteHtml={note.html}
        onOpenReminders={onOpenReminders}
      />

      <div className="notes-doc-layout flex-1 flex min-h-0">
        <div
          className={`note-tiptap-wrap flex-1 flex flex-col min-w-0 min-h-0${
            outlineCollapsed ? ' outline-collapsed' : ''
          }`}
        >
          <EditorContent editor={editor} className="flex-1 flex flex-col min-h-0" />
        </div>

        <AnimatePresence>
          {relatedNotes.length > 0 && onOpenRelatedNote && (
            <RelatedNotesPanel hits={relatedNotes} onOpenNote={onOpenRelatedNote} />
          )}
        </AnimatePresence>
      </div>
    </m.div>
  );
}
