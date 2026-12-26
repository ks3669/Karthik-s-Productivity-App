import { useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorContent } from '@tiptap/react';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../../../core/auth/AuthContext';
import { createReminderFromText } from '../../../core/bridge/playgroundBridge';
import { useSavedReminders } from '../../../core/bridge/useSavedReminders';
import { inviteEvent, type Invitation } from '../../../core/contributions/api';
import { sharedText } from '../../../core/contributions/sharedText';
import type { NotesSearchIndex, RelatedNoteHit } from '../../../core/search/searchEngine';
import { Notice } from '../../../core/ui/Notice';
import { PageHeader } from '../../../core/ui/PageHeader';
import { ScrollPlace } from '../../../core/ui/ScrollPlace';
import { useSay } from '../../../core/ui/useSay';
import type { NoteItem } from '../../../domain/notes/types';
import { useAboveKeyboard } from '../hooks/useAboveKeyboard';
import { useDictation } from '../hooks/useDictation';
import { useNoteEditor } from '../hooks/useNoteEditor';
import { markWords } from '../utils/liveMatchExtension';
import { selectedWordsOrLine, startWriting } from '../utils/noteEditor';
import { changedLabel, createdLabel, getNoteWordCount, noteExcerpt, noteName, wordsLabel } from '../utils/noteSummary';
import { hasNestedOutline, normalizeLegacyNoteHtml, storedHtml } from '../utils/tiptapConfig';
import type { Bin } from './BinItem';
import { DiagramDialog } from './DiagramDialog';
import { DocToolbar } from './DocToolbar';
import { LineBells } from './LineBells';
import { LinkedReminders } from './LinkedReminders';
import { NoteMenu } from './NoteMenu';
import { RelatedNotesPanel } from './RelatedNotesPanel';

interface OpenNoteProps {
  /** Give it `key={note.id}`: another note is another sheet of paper. */
  note: NoteItem;
  isWriting: boolean;
  /** Its title was begun in the white line, and whoever wrote it goes on there. */
  isBegun?: boolean;
  /** Nothing is written yet, so there is nothing to pin, download or delete. */
  isDraft: boolean;
  savedLabel: string;
  searchIndex: NotesSearchIndex;
  copiesOf: Invitation['copiesOf'];
  onShared: (shareId: string) => void;
  onChange: (patch: Partial<Pick<NoteItem, 'title' | 'html'>>) => void;
  onWrite: () => void;
  onDone: () => void;
  onBack: () => void;
  onPin: () => void;
  onDelete: () => void;
  bin: Bin;
  onOpenNote: (id: string) => void;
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

/** One note, to read and to write. Both are the same sheet, so pressing "Edit" moves no word. */
export function OpenNote({
  note,
  isWriting,
  isBegun,
  isDraft,
  savedLabel,
  searchIndex,
  copiesOf,
  onShared,
  onChange,
  onWrite,
  onDone,
  onBack,
  onPin,
  onDelete,
  bin,
  onOpenNote,
  onOpenReminders
}: OpenNoteProps) {
  const { user, status } = useAuth();
  const say = useSay();
  const titleField = useRef<HTMLTextAreaElement>(null);
  const after = useRef<HTMLDivElement>(null);
  const [isFolded, setFolded] = useState(false);
  const [diagramOpen, setDiagramOpen] = useState(false);
  const [hasRoom, setRoom] = useState(false);
  const [related, setRelated] = useState<RelatedNoteHit[]>([]);
  const reminders = useSavedReminders();
  const title = noteName(note);
  const noteTitle = note.title || 'Untitled Note';
  const html = note.html || '';

  const editor = useNoteEditor({ html, isWriting, onChange: (html) => onChange({ html }) });
  const voice = useDictation(editor, isWriting);
  useAboveKeyboard(isWriting, () => {
    if (editor?.view.hasFocus()) editor.commands.scrollIntoView();
  });

  // Counting and looking through a long note may come a moment after the letter that was typed.
  const text = useDeferredValue(html);
  const words = useMemo(() => getNoteWordCount(text), [text]);
  const canFold = useMemo(() => hasNestedOutline(text), [text]);

  // A new note starts with its title. In one that has a whole title, the text is what changes.
  // Read the latest title on entry, without moving the cursor on every title edit.
  const beginWriting = useEffectEvent((ready: NonNullable<typeof editor>) => {
    if (note.title.trim() && !isBegun) return startWriting(ready);
    const field = titleField.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
  });
  useEffect(() => {
    if (editor && isWriting) beginWriting(editor);
  }, [editor, isWriting]);

  useEffect(() => {
    if (!editor) return;
    const timer = window.setTimeout(
      () => setRelated(searchIndex.findRelated(note.id, note.title, editor.getText(), 3)),
      250
    );
    return () => window.clearTimeout(timer);
  }, [editor, text, note.id, note.title, searchIndex]);

  // Paper that was empty while somebody writes keeps its room. What is found a moment later comes below it.
  useLayoutEffect(() => {
    const isEmpty = !after.current?.childElementCount;
    setRoom((had) => isWriting && (had || isEmpty));
  }, [isWriting, related, reminders, text]);

  const highlight = (terms: string[]) => {
    if (editor && !editor.isDestroyed) markWords(editor, terms);
  };

  // Pointing at a related note marks the words it shares. A finger cannot point, so without a mouse the words of
  // all of them are marked while somebody writes. Like every mark here, they are only drawn and never saved.
  const cannotPoint = window.matchMedia?.('(hover: none)').matches;
  const always = cannotPoint && isWriting ? related.flatMap((hit) => hit.matchedTerms) : [];
  const applyMarks = useEffectEvent(() => highlight(always));
  const markedTerms = always.join();
  useEffect(() => {
    if (cannotPoint) applyMarks();
  }, [editor, cannotPoint, markedTerms]);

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

  const invite = () => {
    const normalized = normalizeLegacyNoteHtml(html);
    const detail: Invitation = {
      onSent: onShared,
      source: note.id,
      copiesOf,
      title: title.slice(0, 160),
      summary: noteExcerpt(normalized),
      lines: sharedText(normalized)
    };
    window.dispatchEvent(new CustomEvent(inviteEvent, { detail }));
  };

  function header() {
    return (
      <PageHeader back={{ label: 'Notes', onClick: onBack }}>
        <DocToolbar
          editor={editor}
          isOn={isWriting}
          canDiagram={words > 0}
          isDictating={voice.listening}
          canDictate={voice.supported}
          onRemind={() => void remind()}
          onDictate={voice.toggle}
          onDiagram={() => setDiagramOpen(true)}
        />
        {isWriting && savedLabel && <span className="note-saved">{savedLabel}</span>}
        {!isWriting && status === 'authenticated' && user?.provider === 'supabase' && (
          <button type="button" className="btn btn-ghost" onClick={invite}>
            <UserPlus size={16} aria-hidden="true" />
            Invite
          </button>
        )}
        <button
          type="button"
          className={`btn note-edit${isWriting ? ' btn-primary' : ''}`}
          aria-label={isWriting ? undefined : 'Edit note'}
          onClick={isWriting ? onDone : onWrite}
        >
          {isWriting ? 'Done' : 'Edit'}
        </button>
        {isDraft ? (
          <span className="icon-btn note-no-menu" />
        ) : (
          <NoteMenu
            note={note}
            canFold={canFold}
            isFolded={isFolded}
            onFold={() => setFolded(!isFolded)}
            onPin={onPin}
            onDelete={onDelete}
            bin={bin}
          />
        )}
      </PageHeader>
    );
  }

  return (
    <div className={hasRoom ? 'note-leaf has-room' : 'note-leaf'}>
      <ScrollPlace name={note.id} />
      {header()}

      <article className={isWriting ? 'note-sheet' : 'note-sheet note-reader-body'}>
        {isWriting ? (
          <div className="note-title note-title-edit" data-title={note.title}>
            <textarea
              ref={titleField}
              rows={1}
              value={note.title}
              onChange={(event) => onChange({ title: event.target.value.replace(/\s*\n\s*/g, ' ') })}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                editor?.commands.focus('start');
                // The library waits for the next picture of the screen, and a quick letter would land in the title.
                editor?.view.focus();
              }}
              placeholder="Title"
              aria-label="Note title"
            />
          </div>
        ) : (
          <h1 className="note-title" tabIndex={-1}>
            {title}
          </h1>
        )}
        <p className="note-meta fade-in">
          {changedLabel(note.updatedAt)} · {createdLabel(note.createdAt ?? note.updatedAt)} · {wordsLabel(words)}
        </p>

        {!isWriting && words === 0 && (
          <p className="note-body note-blank fade-in">
            This note is empty.
            <button type="button" className="link-btn" onClick={onWrite}>
              Write in this note
            </button>
          </p>
        )}
        <EditorContent
          editor={editor}
          hidden={!isWriting && words === 0}
          className={`note-body fade-in${isFolded ? ' outline-collapsed' : ''}`}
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
      </article>

      <div ref={after} className="note-after fade-in">
        <LinkedReminders
          noteId={note.id}
          noteTitle={noteTitle}
          noteHtml={text}
          reminders={reminders}
          onOpenReminders={onOpenReminders}
        />
        {related.length > 0 && (
          <RelatedNotesPanel
            hits={related}
            onOpenNote={onOpenNote}
            onPoint={(terms) => highlight(terms.length > 0 ? terms : always)}
          />
        )}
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
