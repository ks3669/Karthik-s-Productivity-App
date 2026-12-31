import { useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../../../core/auth/AuthContext';
import { useSavedReminders } from '../../../core/bridge/useSavedReminders';
import { inviteEvent, type Invitation } from '../../../core/contributions/api';
import { sharedText } from '../../../core/contributions/sharedText';
import type { NotesSearchIndex, RelatedNoteHit } from '../../../core/search/searchEngine';
import { PageHeader } from '../../../core/ui/PageHeader';
import { ScrollPlace } from '../../../core/ui/ScrollPlace';
import type { NoteItem } from '../../../domain/notes/types';
import { useAboveKeyboard } from '../hooks/useAboveKeyboard';
import { useBeginWriting } from '../hooks/useBeginWriting';
import { useEditorFile } from '../hooks/useEditorFile';
import { useLineOffers } from '../hooks/useLineOffers';
import { hasNestedOutline, normalizeLegacyNoteHtml, plainWords } from '../utils/noteHtml';
import { changedLabel, createdLabel, getNoteWordCount, noteExcerpt, noteName, wordsLabel } from '../utils/noteSummary';
import type { Bin } from './BinItem';
import { LinkedReminders } from './LinkedReminders';
import type { Paper } from './NoteEditing';
import { NoteMenu } from './NoteMenu';
import { ToReminder } from './ToReminder';
import { NoteText } from './NoteText';
import { RelatedNotesPanel } from './RelatedNotesPanel';
import { SmartAdd } from './SmartAdd';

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

/**
 * One note, to read and to write. Both are the same sheet, so pressing "Edit" moves no word. On weak wifi it is there
 * before the editor (`NoteEditing`), and the field with the title stays the same when that comes.
 */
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
  const after = useRef<HTMLDivElement>(null);
  const [isFolded, setFolded] = useState(false);
  const [hasRoom, setRoom] = useState(false);
  const [related, setRelated] = useState<RelatedNoteHit[]>([]);
  const reminders = useSavedReminders();
  const smart = useLineOffers(note, reminders, isWriting);
  const change: typeof onChange = (patch) => {
    smart.typed(patch);
    onChange(patch);
  };
  const title = noteName(note);
  const noteTitle = note.title || 'Untitled Note';
  const html = note.html || '';

  const { isLost } = useEditorFile();
  const [paper, setPaper] = useState<Paper | null>(null);
  const [toolsPlace, setToolsPlace] = useState<HTMLElement | null>(null);
  // A new note starts with its title. In one that has a whole title, the text is what changes.
  const begin = useBeginWriting(isWriting, !note.title.trim() || Boolean(isBegun), paper);
  useAboveKeyboard(isWriting, () => paper?.keepCursorInSight());

  // Counting and looking through a long note may come a moment after the letter that was typed.
  const text = useDeferredValue(html);
  const words = useMemo(() => getNoteWordCount(text), [text]);
  const canFold = useMemo(() => hasNestedOutline(text), [text]);

  useEffect(() => {
    if (!paper) return;
    const timer = window.setTimeout(
      () => setRelated(searchIndex.findRelated(note.id, note.title, paper.words(), 3)),
      250
    );
    return () => window.clearTimeout(timer);
  }, [paper, text, note.id, note.title, searchIndex]);

  // Paper that was empty while somebody writes keeps its room. What is found a moment later comes below it.
  useLayoutEffect(() => {
    const isEmpty = !after.current?.childElementCount;
    setRoom((had) => isWriting && (had || isEmpty));
  }, [isWriting, related, reminders, text, smart.offers]);

  // Pointing at a related note marks the words it shares. A finger cannot point, so without a mouse the words of
  // all of them are marked while somebody writes. Like every mark here, they are only drawn and never saved.
  const cannotPoint = window.matchMedia?.('(hover: none)').matches;
  const always = cannotPoint && isWriting ? related.flatMap((hit) => hit.matchedTerms) : [];
  const applyMarks = useEffectEvent(() => paper?.mark(always));
  const markedTerms = always.join();
  useEffect(() => {
    if (cannotPoint) applyMarks();
  }, [paper, cannotPoint, markedTerms]);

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

  // Lists and headings need the editor. Plain lines can be written without it.
  const canWrite = useMemo(() => Boolean(paper) || plainWords(html) !== null, [paper, html]);
  const saidAbove = canWrite ? savedLabel : isLost ? '' : 'Loading the editor…';

  function header() {
    return (
      <PageHeader back={{ label: 'Notes', onClick: onBack }}>
        <span ref={setToolsPlace} className="note-tools" />
        {isWriting && saidAbove && <span className="note-saved">{saidAbove}</span>}
        {!isWriting && status === 'authenticated' && user?.provider === 'supabase' && (
          <button type="button" className="btn btn-ghost" onClick={invite}>
            <UserPlus size={16} aria-hidden="true" />
            Invite
          </button>
        )}
        {!isWriting && <ToReminder noteId={note.id} reminders={reminders} />}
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
              ref={begin.title}
              rows={1}
              value={note.title}
              onChange={(event) => change({ title: event.target.value.replace(/\s*\n\s*/g, ' ') })}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                begin.goToText();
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
        <NoteText
          note={note}
          noteTitle={noteTitle}
          isWriting={isWriting}
          hasWords={words > 0}
          canWrite={canWrite}
          isFolded={isFolded}
          reminders={reminders}
          toolsPlace={toolsPlace}
          field={begin.field}
          paper={paper}
          onReady={setPaper}
          onChange={(html) => change({ html })}
          onOpenReminders={onOpenReminders}
        />
      </article>

      <div ref={after} className="note-after fade-in">
        <SmartAdd
          offers={smart.offers}
          readAgain={smart.readAgain}
          onAnswer={smart.answer}
          noteId={note.id}
          noteTitle={noteTitle}
          reminders={reminders ?? []}
          isWriting={isWriting}
          onOpenReminders={onOpenReminders}
        />
        <LinkedReminders
          noteId={note.id}
          noteTitle={noteTitle}
          noteHtml={text}
          reminders={reminders}
          offered={smart.offers.map(({ read }) => read.title)}
        />
        {related.length > 0 && (
          <RelatedNotesPanel
            hits={related}
            onOpenNote={onOpenNote}
            onPoint={(terms) => paper?.mark(terms.length > 0 ? terms : always)}
          />
        )}
      </div>
    </div>
  );
}
