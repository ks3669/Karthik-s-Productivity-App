import { useContext } from 'react';
import type { useSharedLibrary } from '../../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import { Notice } from '../../../core/ui/Notice';
import { titleFrom } from '../../../domain/notes/title';
import { useKeptRow } from '../hooks/useKeptRow';
import type { LibraryRow } from '../utils/libraryRows';
import { OwnRow, SharedRow } from './NoteRow';

interface NotesLibraryProps {
  rows: LibraryRow[];
  sharing: ReturnType<typeof useSharedLibrary>;
  sharedOnly: boolean;
  onFilter: (shared: boolean) => void;
  searchHitsById?: Record<string, NoteSearchHit>;
  searchQuery: string;
  highlightedNoteId?: string | null;
  onStopHighlight?: () => void;
  onNewNote: (title?: string) => void;
  onOpenImport: () => void;
  onOpenNote: (id: string) => void;
  onCombine?: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDeleteNote: (id: string) => void;
}

const keyOf = ({ note, shares }: LibraryRow) => note?.id ?? `share:${shares[0].id}`;

/** The notes as quiet lines, one's own and the shared ones, or what there is to say when there are none. */
export function NotesLibrary({
  rows,
  sharing,
  sharedOnly,
  onFilter,
  searchHitsById = {},
  searchQuery,
  highlightedNoteId = null,
  onStopHighlight,
  onNewNote,
  onOpenImport,
  onOpenNote,
  onCombine,
  onTogglePin,
  onDeleteNote
}: NotesLibraryProps) {
  const workspace = useContext(SharedWorkspace);
  const list = useKeptRow(rows.map(keyOf).join());
  const searching = searchQuery.trim();

  const nothing = () => {
    if (sharing.loading) return <p className="empty" role="status">Loading notes…</p>;
    if (sharing.failed && sharedOnly) return null;
    if (searching) {
      return (
        <div className="empty note-none">
          <p>
            No {sharedOnly && 'shared '}note with “{searching}” yet.
          </p>
          {sharedOnly ? (
            <button type="button" className="btn" onClick={() => onFilter(false)}>
              Look in all notes
            </button>
          ) : (
            <button type="button" className="btn" onClick={() => onNewNote(titleFrom(searching))}>
              Write it
            </button>
          )}
        </div>
      );
    }
    if (sharedOnly) return <p className="empty">No shared notes yet. Invitations you accept appear here.</p>;
    return (
      <p className="empty">
        No notes yet.{' '}
        <button type="button" className="link-btn" onClick={() => onNewNote()}>
          Write the first one
        </button>{' '}
        or{' '}
        <button type="button" className="link-btn" onClick={onOpenImport}>
          import a document
        </button>
        .
      </p>
    );
  };

  return (
    <>
      {/* Only an account can share notes. */}
      {workspace && (
        <div className="library-filter" role="group" aria-label="Filter notes">
          <button type="button" className="chip" aria-pressed={!sharedOnly} onClick={() => onFilter(false)}>
            All
          </button>
          <button type="button" className="chip" aria-pressed={sharedOnly} onClick={() => onFilter(true)}>
            Shared
          </button>
        </div>
      )}

      {sharing.failed && (
        <Notice
          className="library-failed"
          actions={
            <button type="button" className="btn" onClick={sharing.retry}>
              Retry
            </button>
          }
        >
          Couldn’t load shared notes.
        </Notice>
      )}

      {rows.length === 0 ? (
        nothing()
      ) : (
        <div ref={list} className="rows notes-list" role="list" aria-label="Saved notes">
          {rows.map((row) =>
            row.note ? (
              <OwnRow
                key={keyOf(row)}
                note={row.note}
                row={row}
                sharing={sharing}
                hit={searchHitsById[row.note.id]}
                isFound={highlightedNoteId === row.note.id}
                onStopFound={onStopHighlight}
                onOpen={onOpenNote}
                onCombine={onCombine}
                onTogglePin={onTogglePin}
                onDelete={onDeleteNote}
              />
            ) : (
              <SharedRow key={keyOf(row)} row={row} sharing={sharing} />
            )
          )}
        </div>
      )}
    </>
  );
}
