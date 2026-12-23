import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { createReminderFromText } from '../../core/bridge/playgroundBridge';
import { inviteEvent, type Invitation, type Share } from '../../core/contributions/api';
import { SharedNote } from '../../core/contributions/SharedNote';
import { useSharedLibrary } from '../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../core/contributions/workspace';
import { ExportChoices } from '../../core/export/ExportChoices';
import { useSharedTextHits } from '../../core/search/useSharedTextHits';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { DeleteConfirmModal } from '../../core/ui/DeleteConfirmModal';
import { Overlay } from '../../core/ui/Dialog';
import { MoreMenu } from '../../core/ui/MoreMenu';
import { PageHeader } from '../../core/ui/PageHeader';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { ScrollPlace } from '../../core/ui/ScrollPlace';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { createOriginalFinder } from '../../domain/notes/shareLinks';
import { DocEditor } from './components/DocEditor';
import { NoteReader } from './components/NoteReader';
import { NotesLibrary } from './components/NotesLibrary';
import { NoteTrashPreview } from './components/NoteTrashPreview';
import { useNotes } from './hooks/useNotes';
import { libraryRows, visibleRows } from './utils/libraryRows';
import './notes.css';

const ImportNoteModal = lazy(() =>
  import('./components/ImportNoteModal').then((m) => ({ default: m.ImportNoteModal }))
);

export function NotesPage({ onOpenReminders }: { onOpenReminders: () => void }) {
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
    moveNoteToTrash,
    restoreNoteFromTrash,
    deleteNotePermanently
  } = useNotes();

  const workspace = useContext(SharedWorkspace);
  const [viewMode, setViewMode] = useState<'list' | 'read' | 'edit'>('list');
  // The open note can go away while it is open: deleted in another tab, or another account.
  const view = activeNote ? viewMode : 'list';
  const [binOpen, setBinOpen] = useState(false);
  const [onlyShared, setSharedOnly] = useState(false);
  // A guest has no shared notes, and no button to leave them.
  const sharedOnly = onlyShared && Boolean(workspace);
  const [importOpen, setImportOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const sharing = useSharedLibrary(!workspace?.page && !binOpen && view === 'list');
  const library = useMemo(
    () => libraryRows(notes, sharing.library?.items ?? [], trashedNotes),
    [notes, sharing.library, trashedNotes]
  );
  const rows = visibleRows(
    library, filteredNotes, searchQuery, sharedOnly, searchHitsById, useSharedTextHits(searchQuery)
  );

  const { highlightedId: highlightedNoteId, clearHighlight } = useScrollAndHighlight(
    'notes',
    (id) => (id ? `[data-note-id="${id}"]` : '.note-library-card'),
    notes.length
  );

  useEffect(() => {
    if (binOpen) void syncRecycleBinOnOpen();
  }, [binOpen]);

  useEffect(() => {
    if (!highlightedNoteId) return;
    setSharedOnly(false);
    setBinOpen(false);
    setViewMode('list');
  }, [highlightedNoteId]);

  useEffect(() => {
    document.title = binOpen ? 'Recycle Bin · Notes' : 'Notes · Productivity Hub';
  }, [binOpen]);

  const backToList = () => {
    discardDraft();
    setViewMode('list');
  };
  const openNote = (id: string) => {
    discardDraft();
    setActiveNoteId(id);
    setViewMode('read');
  };
  const newNote = () => {
    setSharedOnly(false);
    createBlankNote();
    setViewMode('edit');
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
  const pendingDeleteNote = notes.find((n) => n.id === pendingDeleteId);

  return (
    <m.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="page"
      aria-label="Notes"
    >
      <AnimatePresence mode="wait">
        {binOpen ? (
          <RecycleBinPanel
            service="notes"
            renderPreview={(item, deletedAt) => <NoteTrashPreview item={item} deletedAt={deletedAt} />}
            key="bin"
            items={trashedNotes}
            pendingIds={pendingTrashIds}
            notice={trashNotice}
            onDismissNotice={dismissTrashNotice}
            onRestore={(id) => void restoreNoteFromTrash(id)}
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
            onRequestDeleteNote={setPendingDeleteId}
            onOpenReminders={onOpenReminders}
          />
        ) : (
          <m.div
            key="list"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="notes"
          >
            <ScrollPlace name="list" />
            <PageHeader title="Notes">
              <button type="button" className="btn btn-primary" aria-label="New note" onClick={newNote}>
                <Plus size={16} aria-hidden="true" />
                <span className="note-new-label">New note</span>
              </button>
              <MoreMenu label="More">
                {(close) => (
                  <>
                    <button
                      type="button"
                      className="menu-item notes-library-import-btn"
                      onClick={() => {
                        close();
                        setImportOpen(true);
                      }}
                    >
                      <Upload size={16} aria-hidden="true" />
                      <span>Import a document</span>
                    </button>
                    {notes.length > 0 && (
                      <>
                        <div className="menu-line" />
                        <ExportChoices label="Download all notes" scope="notes-all" onDone={close} />
                      </>
                    )}
                  </>
                )}
              </MoreMenu>
            </PageHeader>

            <NotesLibrary
              rows={rows}
              sharing={sharing}
              sharedOnly={sharedOnly}
              onFilter={setSharedOnly}
              searchHitsById={searchHitsById}
              searchQuery={searchQuery}
              highlightedNoteId={highlightedNoteId}
              onStopHighlight={clearHighlight}
              onSearchChange={setSearchQuery}
              onNewNote={newNote}
              onOpenImport={() => setImportOpen(true)}
              onOpenNote={openNote}
              onCombine={combineCopies}
              onTogglePin={togglePinNote}
              onRequestDeleteNote={setPendingDeleteId}
            />

            <button type="button" onClick={() => setBinOpen(true)} className="btn btn-ghost bin-open-btn">
              <Trash2 size={15} aria-hidden="true" />
              Recycle Bin
              {trashedNotes.length > 0 && <span className="count">{trashedNotes.length}</span>}
            </button>
          </m.div>
        )}
      </AnimatePresence>

      <Overlay>
        <AnimatePresence>
          {pendingDeleteNote && (
            <DeleteConfirmModal
              key="delete"
              kind="note"
              onCancel={() => setPendingDeleteId(null)}
              onConfirm={() => {
                moveNoteToTrash(pendingDeleteNote.id);
                setPendingDeleteId(null);
                setViewMode('list');
              }}
            >
              <NoteTrashPreview item={pendingDeleteNote} />
            </DeleteConfirmModal>
          )}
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
    </m.section>
  );
}
