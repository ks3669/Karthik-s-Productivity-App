import { lazy, Suspense, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  consumeNoteToOpen,
  onNoteAsked,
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
import { Shore } from '../../core/ui/Shore';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { createOriginalFinder } from '../../domain/notes/shareLinks';
import { titleFrom } from '../../domain/notes/title';
import { EditorLost } from './components/EditorLost';
import { NotesHeader } from './components/NotesHeader';
import { NotesLibrary } from './components/NotesLibrary';
import { NoteTrashPreview } from './components/NoteTrashPreview';
import { OpenNote } from './components/OpenNote';
import { WriteNote } from './components/WriteNote';
import { useLoadEditor } from './hooks/useEditorFile';
import { useNoteChanges } from './hooks/useNoteChanges';
import { useNotes } from './hooks/useNotes';
import { useTitleTravel } from './hooks/useTitleTravel';
import { useUnfolded } from './hooks/useUnfolded';
import { takeBegunNote, useWhiteLine } from './hooks/useWhiteLine';
import { foldOlder } from './utils/foldOlder';
import { libraryRows, visibleRows } from './utils/libraryRows';
import './lineBells.css';
import './notes.css';
import './smartAdd.css';

const ImportNoteModal = lazy(() =>
  import('./components/ImportNoteModal').then((m) => ({ default: m.ImportNoteModal }))
);

function useLibrary(saved: ReturnType<typeof useNotes>, listOpen: boolean, sharedOnly: boolean) {
  const { notes, trashedNotes, filteredNotes, searchQuery, searchHitsById } = saved;
  const sharing = useSharedLibrary(listOpen);
  const library = useMemo(
    () => libraryRows(notes, sharing.library?.items ?? [], trashedNotes),
    [notes, sharing.library, trashedNotes]
  );
  const rows = visibleRows(
    library, filteredNotes, searchQuery, sharedOnly, searchHitsById, useSharedTextHits(searchQuery)
  );

  // What the list shows now. Notes that others shared are counted too.
  const count = sharedOnly || searchQuery.trim() ? rows.length : notes.length + library.separate.length;
  // Whoever has a long list never has room for the picture, also not for the moment of a search.
  const isLong = useMemo(() => foldOlder([...library.rows.values(), ...library.separate]).folds.length > 0, [library]);
  return { sharing, rows, count, isLong };
}

/** Asks for it the same way as a search does, so it is scrolled to and lit. */
const showInList = (id: string) => setPendingHighlightTarget('notes', id);

export function NotesPage({ onOpenReminders }: { onOpenReminders: () => void }) {
  useLoadEditor();
  const saved = useNotes();
  const {
    notes,
    trashedNotes,
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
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
    addNote,
    createBlankNote,
    importCreatedNote,
    discardDraft,
    togglePinNote,
    deleteNotePermanently
  } = saved;

  const workspace = useContext(SharedWorkspace);
  const [opened, setOpened] = useState<{ id: string; isWriting: boolean; isBegun?: boolean } | null>(null);
  // A note can go away while it is open: deleted in another tab, or another account. Then the list
  // comes back, and never another note.
  const current = opened && activeNote?.id === opened.id ? activeNote : null;
  const travel = useTitleTravel(current?.id);
  const [binOpen, setBinOpen] = useState(false);
  const [onlyShared, setSharedOnly] = useState(false);
  // A guest has no shared notes, and no button to leave them.
  const sharedOnly = onlyShared && Boolean(workspace);
  const [importOpen, setImportOpen] = useState(false);
  const { unfolded, toggle, unfoldFor } = useUnfolded(notes);
  // What is typed in the white line stays while a note is read, but never for the next account.
  const line = useWhiteLine(workspace?.uid, addNote);

  const listOpen = !workspace?.page && !binOpen && !current;
  const changes = useNoteChanges(saved, { isOpen: listOpen, show: showInList });
  const { sharing, rows, count, isLong } = useLibrary(saved, listOpen, sharedOnly);
  const closeNote = () => {
    discardDraft();
    setOpened(null);
  };
  const backToList = () => {
    travel.leave();
    closeNote();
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
    // Not lit for the note that was open: this one is about to be.
    closeNote();
    if (!rows.some(({ note }) => note?.id === id)) showAll();
    unfoldFor(id);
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

  const show = (id: string, isWriting = false, isBegun = false) => {
    discardDraft();
    setActiveNoteId(id);
    setOpened({ id, isWriting, isBegun });
  };
  const openNote = (id: string) => {
    travel.leave(id);
    show(id);
  };
  const newNote = (title = '') => {
    showAll();
    const id = createBlankNote();
    if (title) updateNote(id, { title });
    setOpened({ id, isWriting: true });
  };
  const removeNote = (id: string) => {
    const note = notes.find((one) => one.id === id);
    if (!note) return;
    changes.remove(note);
    setOpened(null);
  };

  // A note that was asked for on Home, or started there, opens before the list is seen. The one that was begun
  // here before somebody left does too, but it does not take the place of something else.
  const checkRequests = useEffectEvent(() => {
    const isThere = (id: string) => notes.some((note) => note.id === id);
    const [asked, begun] = [consumeNoteToOpen(isThere), takeBegunNote(isThere)];
    if (asked) {
      if (workspace?.page) workspace.openNote();
      setBinOpen(false);
      travel.comeIn();
      unfoldFor(asked.id);
      show(asked.id, asked.isWriting, asked.id === begun);
    } else if (begun && listOpen) {
      showAll();
      travel.comeIn();
      show(begun, true, true);
    }
  });
  useLayoutEffect(() => {
    checkRequests();
  }, [notes]);
  useEffect(() => onNoteAsked(() => checkRequests()), []);

  // Wait for the note itself: opening an unknown id would show nothing.
  const request = workspace?.original;
  const answered = useRef<typeof request>(undefined);
  const showOriginal = useEffectEvent((id: string) => openNote(id));
  useEffect(() => {
    if (!request || answered.current === request || !notes.some((n) => n.id === request.id)) return;
    answered.current = request;
    setBinOpen(false);
    showOriginal(request.id);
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
          setOpened(null);
          workspace.endSharing?.(notes.some((n) => n.id === originalId) ? originalId : undefined);
        }}
        back={() => {
          workspace.openNote();
          setBinOpen(false);
          setOpened(null);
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
  const bin = { count: trashedNotes.length, open: () => setBinOpen(true) };

  function libraryView() {
    return (
      <>
        <ScrollPlace name="list" />
        <NotesHeader
          count={count}
          canSearch={Boolean(searchQuery) || count > 0 || sharedOnly}
          query={searchQuery}
          onQuery={setSearchQuery}
          canDownload={notes.length > 0}
          onImport={() => setImportOpen(true)}
          bin={bin}
        />
        <WriteNote
          key={line.id}
          typed={line.words}
          onType={line.write}
          onStart={() => {
            const words = line.take();
            if (words !== null) newNote(titleFrom(words));
          }}
        />
        <EditorLost>You can read your notes and write new ones, only without the tools.</EditorLost>
        <NotesLibrary
          rows={rows}
          sharing={sharing}
          sharedOnly={sharedOnly}
          unfolded={unfolded}
          onFold={toggle}
          onFilter={setSharedOnly}
          searchHitsById={searchHitsById}
          searchQuery={searchQuery}
          highlightedNoteId={highlightedNoteId ?? travel.litId}
          onStopHighlight={() => {
            clearHighlight();
            travel.stopLight();
          }}
          onNewNote={newNote}
          onOpenImport={() => setImportOpen(true)}
          onOpenNote={openNote}
          onCombine={combineCopies}
          onTogglePin={togglePinNote}
          onDeleteNote={removeNote}
        />
        <Shore isEmpty={isLong} />
      </>
    );
  }

  return (
    <section className={listOpen ? 'page fills' : 'page'} aria-label="Notes">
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
      ) : current && opened ? (
        <OpenNote
          key={current.id}
          note={current}
          isWriting={opened.isWriting}
          isBegun={opened.isBegun}
          isDraft={isDraftActive}
          savedLabel={savedLabel}
          searchIndex={notesSearchIndex}
          copiesOf={sharesOf(current.id)}
          onShared={(id) => linkShare(current.id, id)}
          onChange={(patch) => updateNote(current.id, patch)}
          onWrite={() => setOpened({ id: current.id, isWriting: true })}
          // There is nothing to read in an empty note.
          onDone={isDraftActive ? backToList : () => setOpened({ id: current.id, isWriting: false })}
          onBack={backToList}
          onPin={() => changes.pin(current)}
          onDelete={() => removeNote(current.id)}
          bin={bin}
          onOpenNote={openNote}
          onOpenReminders={onOpenReminders}
        />
      ) : libraryView()}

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
