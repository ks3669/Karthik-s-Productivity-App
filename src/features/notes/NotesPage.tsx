import { inviteEvent, type Invitation, type Share } from '../../core/contributions/api';
import { SharedWorkspace } from '../../core/contributions/workspace';
import { SharedNote } from '../../core/contributions/SharedNote';
import { useSharedLibrary } from '../../core/contributions/sharedLibrary';
import { libraryRows, visibleRows } from './utils/libraryRows';
import { useMemo, useContext, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createOriginalFinder } from '../../domain/notes/shareLinks';
import { useSharedTextHits } from '../../core/search/useSharedTextHits';
import { Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { createReminderFromText } from '../../core/bridge/playgroundBridge';
import { ExportMenu } from '../../core/export/ExportMenu';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { BackButton } from '../../core/ui/BackButton';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { ThemeToggle } from '../../core/theme/ThemeToggle';
import { DocEditor } from './components/DocEditor';
import { DeleteConfirmModal } from '../../core/ui/DeleteConfirmModal';
import { NoteReader } from './components/NoteReader';
import { NotesLibrary } from './components/NotesLibrary';
import { RecycleBinPanel } from '../../core/ui/RecycleBinPanel';
import { NoteTrashPreview } from './components/NoteTrashPreview';
import { useNotes } from './hooks/useNotes';

const ImportNoteModal = lazy(() =>
  import('./components/ImportNoteModal').then((m) => ({ default: m.ImportNoteModal }))
);

type NotesViewMode = 'list' | 'read' | 'edit';

export function NotesPage({
  onBackHome,
  onOpenReminders
}: {
  onBackHome: () => void;
  onOpenReminders: () => void;
}) {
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
  const [viewMode, setViewMode] = useState<NotesViewMode>('list');
  const [binOpen, setBinOpen] = useState(false);
  const [sharedOnly, setSharedOnly] = useState(false);
  const sharing = useSharedLibrary(!workspace?.page && !binOpen && viewMode === 'list');
  const library = useMemo(
    () => libraryRows(notes, sharing.library?.items ?? [], trashedNotes),
    [notes, sharing.library, trashedNotes]
  );
  const rows = visibleRows(
    library, filteredNotes, searchQuery, sharedOnly, searchHitsById, useSharedTextHits(searchQuery)
  );
  const [importOpen, setImportOpen] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [focusTitleToken, setFocusTitleToken] = useState(0);
  const [reminderStatus, setReminderStatus] = useState<'idle' | 'added' | 'empty'>('idle');
  const [importedReminderCount, setImportedReminderCount] = useState<number>(0);

  const { highlightedId: highlightedNoteId, clearHighlight } = useScrollAndHighlight(
    'notes',
    (id) => (id ? `[data-note-id="${id}"]` : '.note-library-card'),
    notes.length
  );

  useEffect(() => {
    if (binOpen) {
      void syncRecycleBinOnOpen();
    }
  }, [binOpen]);

  useEffect(() => {
    if (highlightedNoteId) {
      setSharedOnly(false);
      setBinOpen(false);
      setViewMode('list');
    }
  }, [highlightedNoteId]);

  useEffect(() => {
    if (reminderStatus === 'idle') return;
    const id = window.setTimeout(() => setReminderStatus('idle'), 5000);
    return () => window.clearTimeout(id);
  }, [reminderStatus]);

  useEffect(() => {
    document.title = binOpen ? 'Recycle Bin · Notes' : 'Notes · Productivity Hub';
  }, [binOpen]);

  const pendingDeleteNote = pendingDeleteId
    ? notes.find((n) => n.id === pendingDeleteId) ?? null
    : null;

  const handleOpenNote = (id: string) => {
    discardDraft();
    setActiveNoteId(id);
    setViewMode('read');
  };

  // Wait for the note itself: opening an unknown id would show a different note.
  const request = workspace?.original;
  const opened = useRef<typeof request>(undefined);
  useEffect(() => {
    if (!request || opened.current === request || !notes.some((n) => n.id === request.id)) return;
    opened.current = request;
    setBinOpen(false);
    handleOpenNote(request.id);
  }, [request, notes]);

  const handleNewBlankNote = () => {
    setSharedOnly(false);
    createBlankNote();
    setViewMode('edit');
    setFocusTitleToken((t) => t + 1);
  };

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
  const total = sharedOnly || searchQuery.trim() ? rows.length : notes.length + library.separate.length;
  const isEditorExpanded = !binOpen && viewMode === 'edit';

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="Notes"
    >
      <AnimatePresence mode="wait">
        {binOpen ? (
          <RecycleBinPanel
            service="notes"
            renderPreview={(item, deletedAt) => <NoteTrashPreview item={item} deletedAt={deletedAt} />}
            key="notes-recycle-bin"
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
        ) : (
          <m.div
            key="notes-main-island"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
            className={`service-shell notes-shell ${
              isEditorExpanded ? 'is-editor-expanded' : 'max-w-[820px]'
            }`}
          >
            <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
              <div className="flex items-center gap-3">
                <BackButton label="Home" onClick={onBackHome} />
                <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight">
                  Notes
                </h1>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap">
                {reminderStatus === 'added' ? (
                  <button
                    type="button"
                    onClick={onOpenReminders}
                    className="service-stat-pill cursor-pointer hover:brightness-110"
                  >
                    {importedReminderCount > 0
                      ? `Added ${importedReminderCount} ${importedReminderCount === 1 ? 'reminder' : 'reminders'} · Open →`
                      : 'Added to Reminders · Open →'}
                  </button>
                ) : reminderStatus === 'empty' ? (
                  <span className="service-stat-pill">
                    Select text or place cursor on a line first
                  </span>
                ) : (
                  <span className="service-stat-pill">
                    {total} {total === 1 ? 'note' : 'notes'}
                  </span>
                )}
                <ExportMenu
                  mode="notes"
                  activeNoteId={viewMode !== 'list' && !isDraftActive ? activeNote?.id : undefined}
                  activeNoteTitle={viewMode !== 'list' && !isDraftActive ? activeNote?.title : undefined}
                  themeScope="notes"
                />
                <ThemeToggle service="notes" />
              </div>
            </div>

            <AnimatePresence mode="wait">
              {viewMode === 'list' && (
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
                  onNewBlankNote={handleNewBlankNote}
                  onOpenImport={() => setImportOpen(true)}
                  onOpenNote={handleOpenNote}
                  onCombine={combineCopies}
                  onTogglePin={togglePinNote}
                  onRequestDeleteNote={(id) => setPendingDeleteId(id)}
                />
              )}

              {viewMode === 'read' && activeNote && (
                <NoteReader
                  onShared={(id) => linkShare(activeNote.id, id)}
                  copiesOf={sharesOf(activeNote.id)}
                  note={activeNote}
                  onBackToList={() => setViewMode('list')}
                  onStartEdit={() => {
                    setViewMode('edit');
                    setFocusTitleToken((t) => t + 1);
                  }}
                  onTogglePin={togglePinNote}
                  onRequestDeleteNote={(id) => setPendingDeleteId(id)}
                  onOpenReminders={onOpenReminders}
                />
              )}

              {viewMode === 'edit' && activeNote && (
                <DocEditor
                  note={activeNote}
                  focusTitleToken={focusTitleToken}
                  savedLabel={savedLabel}
                  searchIndex={notesSearchIndex}
                  onUpdate={updateNote}
                  onOpenRelatedNote={handleOpenNote}
                  onOpenReminders={onOpenReminders}
                  onCreateReminder={async (text) => {
                    const ok = await createReminderFromText(text, {
                      noteId: activeNote.id,
                      noteTitle: activeNote.title || 'Untitled Note'
                    });
                    setReminderStatus(ok ? 'added' : 'empty');
                  }}
                  onBackToList={() => {
                    discardDraft();
                    setViewMode('list');
                  }}
                  onSaveDone={() => {
                    discardDraft();
                    setViewMode('list');
                  }}
                />
              )}
            </AnimatePresence>
          </m.div>
        )}
      </AnimatePresence>

      {!binOpen && (
        <div className="recycle-bottom-bar">
          <button
            type="button"
            onClick={() => {
              if (isDraftActive) {
                discardDraft();
                setViewMode('list');
              }
              setBinOpen(true);
            }}
            className="recycle-red-btn"
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>
              Recycle Bin{trashedNotes.length > 0 ? ` (${trashedNotes.length})` : ''}
            </span>
          </button>
        </div>
      )}

      <AnimatePresence>
        {pendingDeleteNote && (
          <DeleteConfirmModal
            kind="note"
            onCancel={() => setPendingDeleteId(null)}
            onConfirm={() => {
              const targetId = pendingDeleteNote.id;
              moveNoteToTrash(targetId);
              setPendingDeleteId(null);
              if (viewMode !== 'list') {
                setViewMode('list');
              }
            }}
          >
            <NoteTrashPreview item={pendingDeleteNote} />
          </DeleteConfirmModal>
        )}
      </AnimatePresence>

      {importOpen && (
        <Suspense fallback={null}>
          <ImportNoteModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            onImported={({ noteTitle, noteHtml, remindersAdded }) => {
              setSharedOnly(false);
              const id = importCreatedNote({ title: noteTitle, html: noteHtml });
              setActiveNoteId(id);
              setViewMode('read');
              if (remindersAdded > 0) {
                setImportedReminderCount(remindersAdded);
                setReminderStatus('added');
              }
            }}
          />
        </Suspense>
      )}
    </m.section>
  );
}
