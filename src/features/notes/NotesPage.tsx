import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import {
  createReminderFromText,
  onPendingHighlightTarget,
  setPendingHighlightTarget
} from '../../core/bridge/playgroundBridge';
import { inviteEvent, type Invitation, type Share } from '../../core/contributions/api';
import { SharedNote } from '../../core/contributions/SharedNote';
import { useSharedLibrary } from '../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../core/contributions/workspace';
import { useSharedTextHits } from '../../core/search/useSharedTextHits';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { Overlay } from '../../core/ui/Dialog';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { createOriginalFinder } from '../../domain/notes/shareLinks';
import { DocEditor } from './components/DocEditor';
import { NoteReader } from './components/NoteReader';
import { NotesHeader } from './components/NotesHeader';
import { NotesLibrary } from './components/NotesLibrary';
import { NoteTrashPreview } from './components/NoteTrashPreview';
import { WriteNote } from './components/WriteNote';
import { useNoteChanges } from './hooks/useNoteChanges';
import { useNotes } from './hooks/useNotes';
import { libraryRows, visibleRows } from './utils/libraryRows';
import './notes.css';

const ImportNoteModal = lazy(() =>
  import('./components/ImportNoteModal').then((m) => ({ default: m.ImportNoteModal }))
);

/** Asks for it the same way as a search does, so it is scrolled to and lit. */
const showInList = (id: string) => setPendingHighlightTarget('notes', id);

export function NotesPage({ onOpenReminders }: { onOpenReminders: () => void }) {
  const saved = useNotes();
  const {
    notes,
    trashedNotes,
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    filteredNotes,
    searchHitsById,
    notesSearchIndex,
    activeNote,
    setActiveNoteId,
    searchQuery,
    setSearchQuery,
    savedLabel,
    isDraftActive,
    linkShare,
    updateNote,
    createBlankNote,
    importCreatedNote,
    discardDraft,
    togglePinNote,
    deleteNotePermanently
  } = saved;

  const workspace = useContext(SharedWorkspace);
  const [viewMode, setViewMode] = useState<'list' | 'read' | 'edit'>('list');
  // The open note can go away while it is open: deleted in another tab, or another account.
  const view = activeNote ? viewMode : 'list';
  const [binOpen, setBinOpen] = useState(false);
  const [onlyShared, setSharedOnly] = useState(false);
  // A guest has no shared notes, and no button to leave them.
  const sharedOnly = onlyShared && Boolean(workspace);
  const [importOpen, setImportOpen] = useState(false);
  // What is typed in the white line stays while a note is read, but never for the next account.
  const account = workspace?.uid;
  const typed = useRef({ account, words: '' });
  if (typed.current.account !== account) typed.current = { account, words: '' };

  const listOpen = !workspace?.page && !binOpen && view === 'list';
  const changes = useNoteChanges(saved, { isOpen: listOpen, show: showInList });
  const sharing = useSharedLibrary(listOpen);
  const library = useMemo(
    () => libraryRows(notes, sharing.library?.items ?? [], trashedNotes),
    [notes, sharing.library, trashedNotes]
  );
  const rows = visibleRows(
    library, filteredNotes, searchQuery, sharedOnly, searchHitsById, useSharedTextHits(searchQuery)
  );

  const backToList = () => {
    discardDraft();
    setViewMode('list');
  };
  const showAll = () => {
    setSharedOnly(false);
    setSearchQuery('');
  };
  // A search or a link leads to its note once. Whatever is opened after that stays open.
  const isAsked = useRef(true);
  useEffect(() => onPendingHighlightTarget(() => { isAsked.current = true; }), []);
  /** Makes sure that this note can be seen in the list, whatever is open or chosen now. */
  const reveal = (id: string) => {
    if (!isAsked.current || !notes.some((note) => note.id === id)) return;
    isAsked.current = false;
    if (workspace?.page) workspace.openNote();
    setBinOpen(false);
    backToList();
    if (!rows.some(({ note }) => note?.id === id)) showAll();
  };
  const { highlightedId: highlightedNoteId, clearHighlight } = useScrollAndHighlight(
    'notes',
    (id) => {
      // This is asked right before the note is looked for, and again when notes come in.
      if (id) reveal(id);
      return id ? `[data-note-id="${id}"]` : '.note-library-card';
    },
    notes.length
  );

  useEffect(() => {
    if (binOpen) void syncRecycleBinOnOpen();
  }, [binOpen]);

  useEffect(() => {
    document.title = binOpen ? 'Recycle Bin · Notes' : 'Notes · Productivity Hub';
  }, [binOpen]);

  const openNote = (id: string) => {
    discardDraft();
    setActiveNoteId(id);
    setViewMode('read');
  };
  const newNote = (title = '') => {
    showAll();
    const id = createBlankNote();
    if (title) updateNote(id, { title });
    setViewMode('edit');
  };
  const removeNote = (id: string) => {
    const note = notes.find((one) => one.id === id);
    if (!note) return;
    changes.remove(note);
    setViewMode('list');
  };

  // Wait for the note itself: opening an unknown id would show nothing.
  const request = workspace?.original;
  const opened = useRef<typeof request>(undefined);
  useEffect(() => {
    if (!request || opened.current === request || !notes.some((n) => n.id === request.id)) return;
    opened.current = request;
    setBinOpen(false);
    openNote(request.id);
  }, [request, notes]);

  if (workspace?.page) {
    // Looked up only among this account's own notes, and never for a guest.
    const originalId = createOriginalFinder(notes, trashedNotes)(workspace.page);
    return (
      <SharedNote
        key={workspace.uid + workspace.page.id}
        uid={workspace.uid}
        share={workspace.page}
        original={originalId ? {
          deleted: !notes.some((n) => n.id === originalId),
          open: () => workspace.openOriginal?.(originalId)
        } : undefined}
        onEnded={() => {
          setBinOpen(false);
          setViewMode('list');
          workspace.endSharing?.(notes.some((n) => n.id === originalId) ? originalId : undefined);
        }}
        back={() => {
          workspace.openNote();
          setBinOpen(false);
          setViewMode('list');
        }}
      />
    );
  }

  // The owner's shares that came from one of their own notes.
  const sharesOf = (id: string) => (items: Share[]) => {
    const find = createOriginalFinder(notes, trashedNotes);
    return items.filter((item) => find(item) === id);
  };
  const combineCopies = (id: string) => {
    const detail: Invitation = {
      title: '', summary: '', lines: [], combine: true, source: id,
      copiesOf: sharesOf(id), onSent: (share) => linkShare(id, share)
    };
    window.dispatchEvent(new CustomEvent(inviteEvent, { detail }));
  };
  // What the list shows now. Notes that others shared are counted too.
  const count = sharedOnly || searchQuery.trim() ? rows.length : notes.length + library.separate.length;

  return (
    <section className={listOpen ? 'page notes-page spread' : 'page'} aria-label="Notes">
      {binOpen ? (
        <RecycleBinPanel
          service="notes"
          renderPreview={(item, deletedAt) => <NoteTrashPreview item={item} deletedAt={deletedAt} />}
          key="bin"
          items={trashedNotes}
          pendingIds={pendingTrashIds}
          notice={trashNotice}
          onDismissNotice={dismissTrashNotice}
          onRestore={(id) => {
            const note = trashedNotes.find((one) => one.id === id);
            if (note) void changes.restore(note);
          }}
          onDeletePermanently={(id, forcePurge) => void deleteNotePermanently(id, forcePurge)}
          onBack={() => {
            dismissTrashNotice();
            setBinOpen(false);
          }}
        />
      ) : view === 'edit' && activeNote ? (
        <DocEditor
          key={`edit:${activeNote.id}`}
          note={activeNote}
          savedLabel={savedLabel}
          searchIndex={notesSearchIndex}
          onUpdate={updateNote}
          onOpenRelatedNote={openNote}
          onOpenReminders={onOpenReminders}
          onCreateReminder={(text) =>
            createReminderFromText(text, {
              noteId: activeNote.id,
              noteTitle: activeNote.title || 'Untitled Note'
            })
          }
          onBackToList={backToList}
          // Finished writing: show the note as it reads. There is nothing to read in an empty one.
          onDone={isDraftActive ? backToList : () => setViewMode('read')}
        />
      ) : view === 'read' && activeNote ? (
        <NoteReader
          key={`read:${activeNote.id}`}
          note={activeNote}
          onShared={(id) => linkShare(activeNote.id, id)}
          copiesOf={sharesOf(activeNote.id)}
          onBackToList={() => setViewMode('list')}
          onStartEdit={() => setViewMode('edit')}
          onTick={(html) => updateNote(activeNote.id, { html })}
          onTogglePin={togglePinNote}
          onRequestDeleteNote={removeNote}
          onOpenReminders={onOpenReminders}
        />
      ) : (
        <>
          <ScrollPlace name="list" />
          <NotesHeader
            count={count}
            canSearch={Boolean(searchQuery) || count > 0 || sharedOnly}
            query={searchQuery}
            onQuery={setSearchQuery}
            canDownload={notes.length > 0}
            onImport={() => setImportOpen(true)}
          />
          <WriteNote key={account} typed={typed} onStart={newNote} />
          <NotesLibrary
            rows={rows}
            sharing={sharing}
            sharedOnly={sharedOnly}
            onFilter={setSharedOnly}
            searchHitsById={searchHitsById}
            searchQuery={searchQuery}
            highlightedNoteId={highlightedNoteId}
            onStopHighlight={clearHighlight}
            onNewNote={newNote}
            onOpenImport={() => setImportOpen(true)}
            onOpenNote={openNote}
            onCombine={combineCopies}
            onTogglePin={togglePinNote}
            onDeleteNote={removeNote}
          />
          <div className="drawer">
            <button type="button" onClick={() => setBinOpen(true)} className="btn btn-ghost bin-open-btn">
              <Trash2 size={15} aria-hidden="true" />
              Recycle Bin
              {trashedNotes.length > 0 && <span className="count">{trashedNotes.length}</span>}
            </button>
          </div>
        </>
      )}

      <Overlay>
        <AnimatePresence>
          {importOpen && (
            <Suspense key="import" fallback={null}>
              <ImportNoteModal
                onClose={() => setImportOpen(false)}
                onImported={(imported) => {
                  setSharedOnly(false);
                  openNote(importCreatedNote(imported));
                }}
              />
            </Suspense>
          )}
        </AnimatePresence>
      </Overlay>
    </section>
  );
}
