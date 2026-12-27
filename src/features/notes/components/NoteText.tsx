import { useState, type RefObject } from 'react';
import type { NoteItem } from '../../../domain/notes/types';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useEditorFile } from '../hooks/useEditorFile';
import { EarlyText, readTyped } from './EarlyText';
import { EditorLost } from './EditorLost';
import type { Paper } from './NoteEditing';

interface NoteTextProps {
  note: NoteItem;
  noteTitle: string;
  isWriting: boolean;
  hasWords: boolean;
  /** Only plain lines, or the editor is there. Everything else cannot be written yet. */
  canWrite: boolean;
  isFolded: boolean;
  reminders?: ReminderItem[];
  toolsPlace: HTMLElement | null;
  /** The simple field for plain lines. */
  field: RefObject<HTMLTextAreaElement | null>;
  /** The editor, as soon as it has taken over. */
  paper: Paper | null;
  onReady: (paper: Paper | null) => void;
  onChange: (html: string) => void;
  onOpenReminders: () => void;
}

/** The text of a note: at first without the editor if that is still on its way, and then in it. */
export function NoteText({ canWrite, field, paper, ...text }: NoteTextProps) {
  const { file } = useEditorFile();
  /** The note was opened before the editor had arrived. */
  const [isLate] = useState(!file);
  // The editor never comes into the middle of a word that is being put together.
  const [isComposing, setComposing] = useState(false);
  const Editing = paper || !isComposing ? file?.NoteEditing : undefined;
  const { note, isWriting, hasWords, isFolded, onChange } = text;

  return (
    <>
      {!file && (
        <EditorLost>
          {canWrite ? 'You can read and write, only without the tools.' : 'This note can only be read for now.'}
        </EditorLost>
      )}
      {isLate && !paper && (isWriting || hasWords) && (
        <EarlyText
          field={field}
          html={note.html || ''}
          isWriting={isWriting}
          isFolded={isFolded}
          onChange={onChange}
          onCompose={setComposing}
        />
      )}
      {Editing && <Editing {...text} isLate={isLate} takeTyped={() => readTyped(field.current)} />}
    </>
  );
}
