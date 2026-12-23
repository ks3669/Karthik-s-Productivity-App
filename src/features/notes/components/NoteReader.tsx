import { useEffect, useRef, useState } from 'react';
import type { EditorView } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/react';
import { ChevronsDownUp, ChevronsUpDown, Pin, PinOff, Trash2, UserPlus } from 'lucide-react';
import { m } from 'motion/react';
import { useAuth } from '../../../core/auth/AuthContext';
import { inviteEvent, type Invitation } from '../../../core/contributions/api';
import { sharedText } from '../../../core/contributions/sharedText';
import { ExportChoices } from '../../../core/export/ExportChoices';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { PageHeader } from '../../../core/ui/PageHeader';
import { ScrollPlace } from '../../../core/ui/ScrollPlace';
import type { NoteItem } from '../../../domain/notes/types';
import { changedLabel, formatNoteDate, getNoteWordCount, noteExcerpt } from '../utils/noteSummary';
import { createNoteTipTapExtensions, hasNestedOutline, normalizeLegacyNoteHtml, storedHtml } from '../utils/tiptapConfig';
import { LinkedReminders } from './LinkedReminders';

interface NoteReaderProps {
  note: NoteItem;
  onShared: (shareId: string) => void;
  copiesOf: Invitation['copiesOf'];
  onBackToList: () => void;
  onStartEdit: () => void;
  /** Ticking a box in a checklist is the one change that needs no editing. */
  onTick: (html: string) => void;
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
  onTick,
  onTogglePin,
  onRequestDeleteNote,
  onOpenReminders
}: NoteReaderProps) {
  const { user, status } = useAuth();
  const [folded, setFolded] = useState(false);

  const html = normalizeLegacyNoteHtml(note.html || '');
  const words = getNoteWordCount(html);
  const title = note.title.trim() || 'Untitled Note';

  const editor = useEditor({
    editable: false,
    extensions: createNoteTipTapExtensions(undefined, { tickWhileReading: true }),
    content: html,
    editorProps: {
      attributes: {
        class: 'note-editor',
        'aria-label': 'Note contents'
      },
      handleDOMEvents: { change: (view, event) => tick(view, event) }
    }
  });

  // What is on screen. A box ticked here is on screen already, so drawing it all again would
  // only take the keyboard off that box.
  const shown = useRef(html);
  useEffect(() => {
    if (!editor || shown.current === html) return;
    shown.current = html;
    editor.commands.setContent(html, { emitUpdate: false });
  }, [editor, html]);

  function tick(view: EditorView, event: Event) {
    const box = event.target as HTMLInputElement;
    const row = box.closest('li[data-checked]');
    if (!editor || !row) return;
    const inside = view.state.doc.resolve(view.posAtDOM(row, 0));
    if (inside.parent.type.name !== 'taskItem') return;
    view.dispatch(view.state.tr.setNodeMarkup(inside.before(), undefined, { ...inside.parent.attrs, checked: box.checked }));
    const next = storedHtml(editor);
    shown.current = normalizeLegacyNoteHtml(next);
    onTick(next);
  }

  const invite = () =>
    window.dispatchEvent(
      new CustomEvent(inviteEvent, {
        detail: {
          onSent: onShared,
          source: note.id,
          copiesOf,
          title: title.slice(0, 160),
          summary: noteExcerpt(html),
          lines: sharedText(html)
        }
      })
    );

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
    >
      <ScrollPlace name={note.id} />
      <PageHeader back={{ label: 'Notes', onClick: onBackToList }}>
        {status === 'authenticated' && user?.provider === 'supabase' && (
          <button type="button" className="btn btn-ghost" onClick={invite}>
            <UserPlus size={16} aria-hidden="true" />
            Invite
          </button>
        )}
        <button type="button" className="btn" aria-label="Edit note" onClick={onStartEdit}>
          Edit
        </button>
        <MoreMenu label="More">
          {(close) => (
            <>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  onTogglePin(note.id);
                  close();
                }}
              >
                {note.pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
                <span>{note.pinned ? 'Unpin' : 'Pin to top'}</span>
              </button>
              {hasNestedOutline(html) && (
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    setFolded((on) => !on);
                    close();
                  }}
                >
                  {folded ? <ChevronsUpDown size={16} aria-hidden="true" /> : <ChevronsDownUp size={16} aria-hidden="true" />}
                  <span>{folded ? 'Show all levels' : 'Show first level only'}</span>
                </button>
              )}
              <div className="menu-line" />
              <ExportChoices label="Download this note" scope="note-single" note={{ id: note.id, title }} onDone={close} />
              <div className="menu-line" />
              <button
                type="button"
                className="menu-item is-danger"
                aria-label={`Delete note: ${title}`}
                onClick={() => {
                  close();
                  onRequestDeleteNote(note.id);
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </>
          )}
        </MoreMenu>
      </PageHeader>

      <article className="note-reader-body">
        <h1 className="note-title">{title}</h1>
        <p className="note-meta">
          {changedLabel(note.updatedAt)} · Created {formatNoteDate(note.createdAt ?? note.updatedAt)} · {words}{' '}
          {words === 1 ? 'word' : 'words'}
        </p>

        {html.trim() ? (
          <div className={`note-body${folded ? ' outline-collapsed' : ''}`}>
            <EditorContent editor={editor} />
          </div>
        ) : (
          <p className="note-body note-blank">
            This note is empty.
            <button type="button" className="link-btn" onClick={onStartEdit}>
              Write in this note
            </button>
          </p>
        )}
      </article>

      <div className="note-after">
        <LinkedReminders noteId={note.id} noteTitle={title} noteHtml={html} onOpenReminders={onOpenReminders} />
      </div>
    </m.div>
  );
}
