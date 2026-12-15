import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { createReminderFromText } from '../../core/bridge/playgroundBridge';
import { ExportMenu } from '../../core/export/ExportMenu';
import { syncRecycleBinOnOpen } from '../../core/storage/trashSync';
import { BackButton } from '../../core/ui/BackButton';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { ThemeToggle } from '../../core/theme/ThemeToggle';
import { DocEditor } from './components/DocEditor';
import { NoteDeleteConfirmModal } from './components/NoteDeleteConfirmModal';
import { NoteReader } from './components/NoteReader';
import { NotesLibrary } from './components/NotesLibrary';
import { NotesRecycleBinPanel } from './components/NotesRecycleBinPanel';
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
    openedFromBridge,
    setActiveNoteId,
    searchQuery,
    setSearchQuery,
    savedLabel,
    isDraftActive,
    updateNote,
    createBlankNote,
    importCreatedNote,
    discardDraft,
    togglePinNote,
    moveNoteToTrash,
    restoreNoteFromTrash,
    deleteNotePermanently
  } = useNotes();

  const [viewMode, setViewMode] = useState<NotesViewMode>(() =>
    openedFromBridge ? 'read' : 'list'
  );
  const [binOpen, setBinOpen] = useState(false);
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
    document.title = binOpen ? "Recycle Bin · Notes" : "Notes · Karthik's Playground";
  }, [binOpen]);

  const pendingDeleteNote = pendingDeleteId
    ? notes.find((n) => n.id === pendingDeleteId) ?? null
    : null;

  const handleOpenNote = (id: string) => {
    discardDraft();
    setActiveNoteId(id);
    setViewMode('read');
  };

  const handleNewBlankNote = () => {
    createBlankNote();
    setViewMode('edit');
    setFocusTitleToken((t) => t + 1);
  };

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
          <NotesRecycleBinPanel
            key="notes-recycle-bin"
            items={trashedNotes}
            pendingIds={pendingTrashIds}
            notice={trashNotice}
            onDismissNotice={dismissTrashNotice}
            onRestore={(id) => void restoreNoteFromTrash(id)}
            onDeletePermanently={(id, forcePurge) => void deleteNotePermanently(id, forcePurge)}
            onBackToNotes={() => {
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
                    {notes.length} {notes.length === 1 ? 'note' : 'notes'}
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
                  notes={filteredNotes}
                  searchHitsById={searchHitsById}
                  searchQuery={searchQuery}
                  highlightedNoteId={highlightedNoteId}
                  onStopHighlight={clearHighlight}
                  onSearchChange={setSearchQuery}
                  onNewBlankNote={handleNewBlankNote}
                  onOpenImport={() => setImportOpen(true)}
                  onOpenNote={handleOpenNote}
                  onTogglePin={togglePinNote}
                  onRequestDeleteNote={(id) => setPendingDeleteId(id)}
                />
              )}

              {viewMode === 'read' && activeNote && (
                <NoteReader
                  note={activeNote}
                  isHighlighted={false}
                  onStopHighlight={clearHighlight}
                  onBackToList={() => setViewMode('list')}
                  onStartEdit={() => {
                    setViewMode('edit');
                    setFocusTitleToken((t) => t + 1);
                  }}
                  onTogglePin={togglePinNote}
                  onRequestDeleteNote={(id) => setPendingDeleteId(id)}
                />
              )}

              {viewMode === 'edit' && activeNote && (
                <DocEditor
                  note={activeNote}
                  focusTitleToken={focusTitleToken}
                  savedLabel={savedLabel}
                  searchIndex={notesSearchIndex}
                  isHighlighted={false}
                  onStopHighlight={clearHighlight}
                  onUpdate={updateNote}
                  onOpenRelatedNote={handleOpenNote}
                  onCreateReminder={async (text) => {
                    const ok = await createReminderFromText(text);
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

      {!binOpen &&
        createPortal(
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
          </div>,
          document.body
        )}

      <AnimatePresence>
        {pendingDeleteNote && (
          <NoteDeleteConfirmModal
            note={pendingDeleteNote}
            onCancel={() => setPendingDeleteId(null)}
            onConfirm={() => {
              const targetId = pendingDeleteNote.id;
              moveNoteToTrash(targetId);
              setPendingDeleteId(null);
              if (viewMode !== 'list') {
                setViewMode('list');
              }
            }}
          />
        )}
      </AnimatePresence>

      {importOpen && (
        <Suspense fallback={null}>
          <ImportNoteModal
            open={importOpen}
            onClose={() => setImportOpen(false)}
            onImported={({ noteTitle, noteHtml, remindersAdded }) => {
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
