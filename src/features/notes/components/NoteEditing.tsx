import { useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorContent } from '@tiptap/react';
import { createReminderFromText } from '../../../core/bridge/playgroundBridge';
import { Notice } from '../../../core/ui/Notice';
import { useSay } from '../../../core/ui/useSay';
import type { NoteItem } from '../../../domain/notes/types';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useDictation } from '../hooks/useDictation';
import { useNoteEditor } from '../hooks/useNoteEditor';
import { markWords } from '../utils/liveMatchExtension';
import { selectedWordsOrLine, startWriting } from '../utils/noteEditor';
import { storedHtml } from '../utils/tiptapConfig';
import { DiagramDialog } from './DiagramDialog';
import { DocToolbar } from './DocToolbar';
import type { TypedText } from './EarlyText';
import { LineBells } from './LineBells';

/** What the rest of the note may ask the editor for. */
export interface Paper {
  words: () => string;
  /** Puts the cursor where somebody would go on writing. */
  start: () => void;
  /** Puts it in front of the first letter. */
  startAtTop: () => void;
  keepCursorInSight: () => void;
  mark: (terms: string[]) => void;
}

interface NoteEditingProps {
  note: NoteItem;
  noteTitle: string;
  isWriting: boolean;
  hasWords: boolean;
  isFolded: boolean;
  reminders?: ReminderItem[];
  /** Where the tools stand, in the bar at the top. */
  toolsPlace: HTMLElement | null;
  /** The text could be read before the editor came, so it does not come up a second time. */
  isLate: boolean;
  /** What was typed before the editor came. */
  takeTyped: () => TypedText | null;
  onChange: (html: string) => void;
  onReady: (paper: Paper | null) => void;
  onOpenReminders: () => void;
}

function VoiceStatus({ voice }: { voice: ReturnType<typeof useDictation> }) {
  if (!voice.listening && !voice.error) return null;
  return (
    <div className="note-voice">
      <Notice onClose={voice.error ? voice.clearError : undefined}>
        {voice.error ||
          (voice.interimText ? (
            <span className="note-heard">{voice.interimText}</span>
          ) : (
            'Listening… say “new line” or “bullet point” to start one'
          ))}
      </Notice>
    </div>
  );
}

/**
 * The text of an open note with everything that needs the editor: the tools, the bells and dictation. All of it is a
 * file of its own that comes after the list. Whatever is imported here must not be imported by the rest of the page.
 */
export function NoteEditing({
  note,
  noteTitle,
  isWriting,
  hasWords,
  isFolded,
  reminders,
  toolsPlace,
  isLate,
  takeTyped,
  onChange,
  onReady,
  onOpenReminders
}: NoteEditingProps) {
  const say = useSay();
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [typed] = useState(takeTyped);
  const editor = useNoteEditor({ html: note.html || '', typed, isWriting, onChange });
  const voice = useDictation(editor, isWriting);

  const paper = useMemo<Paper | null>(() => editor && {
    words: () => editor.getText(),
    start: () => startWriting(editor),
    startAtTop: () => {
      editor.commands.focus('start');
      // The library waits for the next picture of the screen, and a quick letter would land in the title.
      editor.view.focus();
    },
    keepCursorInSight: () => {
      if (editor.view.hasFocus()) editor.commands.scrollIntoView();
    },
    mark: (terms) => {
      if (!editor.isDestroyed) markWords(editor, terms);
    }
  }, [editor]);
  // The field that was there before stays until this is done, so the keyboard of a phone never has a reason to close.
  useLayoutEffect(() => {
    onReady(paper);
    return () => onReady(null);
  }, [paper, onReady]);

  const remind = async () => {
    if (!editor) return;
    const words = selectedWordsOrLine(editor);
    if (!words) return say('Put the cursor on a line first');
    const from = { noteId: note.id, noteTitle };
    if (await createReminderFromText(words, from).catch(() => undefined)) {
      say('Added to Reminders', { also: { label: 'Open', run: onOpenReminders } });
    } else {
      say('That was not saved. Your words are still here');
    }
  };

  return (
    <>
      {toolsPlace &&
        createPortal(
          <DocToolbar
            editor={editor}
            isOn={isWriting}
            canDiagram={hasWords}
            isDictating={voice.listening}
            canDictate={voice.supported}
            onRemind={() => void remind()}
            onDictate={voice.toggle}
            onDiagram={() => setDiagramOpen(true)}
          />,
          toolsPlace
        )}
      <EditorContent
        editor={editor}
        hidden={!isWriting && !hasWords}
        className={`note-body${isLate ? '' : ' fade-in'}${isFolded ? ' outline-collapsed' : ''}`}
      />
      {editor && reminders && (
        <LineBells
          editor={editor}
          isWriting={isWriting}
          noteId={note.id}
          noteTitle={noteTitle}
          reminders={reminders}
        />
      )}
      <VoiceStatus voice={voice} />
      {diagramOpen && (
        <DiagramDialog
          title={note.title}
          html={editor ? storedHtml(editor) : note.html}
          onClose={() => setDiagramOpen(false)}
        />
      )}
    </>
  );
}
