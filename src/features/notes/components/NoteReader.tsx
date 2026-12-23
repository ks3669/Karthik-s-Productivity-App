import { useAuth } from '../../../core/auth/AuthContext';
import { inviteEvent, type Invitation } from '../../../core/contributions/api';
import { sharedText } from '../../../core/contributions/sharedText';
import { useEffect, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { ArrowLeft, ChevronsUpDown, Pencil, Pin, Trash2, UserPlus } from 'lucide-react';
import { m } from 'motion/react';
import type { NoteItem } from '../../../domain/notes/types';
import { formatMmDdYyyy, formatNoteUpdatedLabel, getNoteWordCount, summarizeNoteOneSentence } from '../utils/noteSummary';
import { createNoteTipTapExtensions, hasNestedOutline, normalizeLegacyNoteHtml } from '../utils/tiptapConfig';
import { LinkedRemindersStrip } from './LinkedRemindersStrip';

interface NoteReaderProps {
  note: NoteItem;
  onShared: (shareId: string) => void;
  copiesOf: Invitation['copiesOf'];
  onBackToList: () => void;
  onStartEdit: () => void;
  onTogglePin: (id: string) => void;
  onRequestDeleteNote: (id: string) => void;
  onOpenReminders?: () => void;
}

export function NoteReader({
  note,
  onShared,
  copiesOf,
  onBackToList,
  onStartEdit,
  onTogglePin,
  onRequestDeleteNote,
  onOpenReminders
}: NoteReaderProps) {
  const { user, status } = useAuth();
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);

  const normalizedHtml = normalizeLegacyNoteHtml(note.html || '');
  const hasNested = hasNestedOutline(normalizedHtml);
  const wordCount = getNoteWordCount(normalizedHtml);
  const updatedLabel = formatNoteUpdatedLabel(note.updatedAt);

  const editor = useEditor({
    editable: false,
    extensions: createNoteTipTapExtensions(),
    content: normalizedHtml,
    editorProps: {
      attributes: {
        class: 'note-editor note-reader-prosemirror',
        'aria-label': 'Note contents'
      }
    }
  });

  useEffect(() => {
    if (!editor) return;
    setOutlineCollapsed(false);
    editor.commands.setContent(normalizedHtml, { emitUpdate: false });
  }, [editor, note.id, normalizedHtml]);

  const titleText = note.title.trim() || 'Untitled Note';
  const isBlank = !normalizedHtml.trim();

  return (
    <m.div
      key={`note-read-${note.id}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      data-notes-doc-pane="true"
      className="note-reader-pane"
    >
      <div className="note-focus-topbar">
        <button type="button" onClick={onBackToList} className="note-focus-back-btn">
          <ArrowLeft size={15} aria-hidden="true" />
          <span>All Notes</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          {status === 'authenticated' && user?.provider === 'supabase' && (
            <button type="button" className="note-focus-icon-pill" onClick={() =>
              window.dispatchEvent(new CustomEvent(inviteEvent, {
                detail: { onSent: onShared, source: note.id, copiesOf, title: titleText.slice(0, 160), summary: summarizeNoteOneSentence({ title: titleText, html: normalizedHtml }), lines: sharedText(normalizedHtml) }
              }))}>
              <UserPlus size={14} /> Invite
            </button>
          )}
          {hasNested && (
            <button
              type="button"
              onClick={() => setOutlineCollapsed((v) => !v)}
              aria-pressed={outlineCollapsed}
              className={`note-focus-icon-pill${outlineCollapsed ? ' is-active' : ''}`}
            >
              <ChevronsUpDown size={14} aria-hidden="true" />
              <span>{outlineCollapsed ? 'Unfold' : 'Fold'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onTogglePin(note.id)}
            aria-pressed={Boolean(note.pinned)}
            title={note.pinned ? 'Unpin' : 'Pin to top'}
            className={`note-focus-icon-pill${note.pinned ? ' is-active' : ''}`}
          >
            <Pin size={14} aria-hidden="true" />
            <span>{note.pinned ? 'Pinned' : 'Pin'}</span>
          </button>

          <button
            type="button"
            onClick={() => onRequestDeleteNote(note.id)}
            title="Move to Recycle Bin"
            aria-label={`Delete note: ${titleText}`}
            className="note-focus-icon-pill note-focus-danger-pill"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>

          <button type="button" onClick={onStartEdit} className="note-focus-primary-btn">
            <Pencil size={14} aria-hidden="true" />
            <span>Edit Note</span>
          </button>
        </div>
      </div>

      <article className={`note-reader-body${outlineCollapsed ? ' outline-collapsed' : ''}`}>
        <header className="note-reader-header">
          <h2 className="note-reader-title">{titleText}</h2>
          <p className="note-reader-submeta">
            Created {formatMmDdYyyy(note.createdAt ?? note.updatedAt)} &middot; Updated{' '}
            {updatedLabel} &middot; {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </p>
        </header>

        <LinkedRemindersStrip
          noteId={note.id}
          noteTitle={titleText}
          noteHtml={normalizedHtml}
          onOpenReminders={onOpenReminders}
        />

        {isBlank ? (
          <div className="note-reader-empty">
            <p>This note has no body content yet.</p>
            <button type="button" onClick={onStartEdit} className="note-reader-empty-cta">
              <Pencil size={14} aria-hidden="true" />
              <span>Write in this note</span>
            </button>
          </div>
        ) : (
          <div className={`note-tiptap-wrap note-reader-wrap${outlineCollapsed ? ' outline-collapsed' : ''}`}>
            <EditorContent editor={editor} />
          </div>
        )}
      </article>
    </m.div>
  );
}
