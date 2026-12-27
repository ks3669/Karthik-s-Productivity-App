import { useContext } from 'react';
import { ChevronDown } from 'lucide-react';
import type { useSharedLibrary } from '../../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import { Notice } from '../../../core/ui/Notice';
import { SettlingList } from '../../../core/ui/SettlingList';
import { titleFrom } from '../../../domain/notes/title';
import { foldOlder, type Fold } from '../utils/foldOlder';
import type { LibraryRow } from '../utils/libraryRows';
import { noteName } from '../utils/noteSummary';
import { OwnRow, SharedRow } from './NoteRow';

interface NotesLibraryProps {
  rows: LibraryRow[];
  sharing: ReturnType<typeof useSharedLibrary>;
  sharedOnly: boolean;
  /** The months that somebody has opened. */
  unfolded: ReadonlySet<string>;
  onFold: (id: string) => void;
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

const keyOf = (row: LibraryRow) => row.note ? row.note.id : `share:${row.shares[0].id}`;

/** Older notes in one line: the month, how many there are, and the first titles, so nobody has to guess. */
function FoldLine({ fold: { name, rows }, isOpen, onPress }: { fold: Fold; isOpen: boolean; onPress: () => void }) {
  return (
    <div role="listitem" className="note-fold">
      <button
        type="button"
        className="note-fold-line"
        aria-expanded={isOpen}
        aria-label={`${name}, ${rows.length} notes`}
        onClick={onPress}
      >
        <span className="note-fold-name">{name}</span>
        <span className="note-fold-count">{rows.length}</span>
        <span className="note-fold-titles">
          {!isOpen && rows.slice(0, 8).map(({ note, shares }) => (note ? noteName(note) : shares[0]!.title)).join(' · ')}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** The notes as quiet lines, one's own and the shared ones, or what there is to say when there are none. */
export function NotesLibrary({
  rows,
  sharing,
  sharedOnly,
  unfolded,
  onFold,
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

  // A search shows all that it found.
  const { open, folds } = searching ? { open: rows, folds: [] } : foldOlder(rows);
  const lines = [...open, ...folds.flatMap((fold) => (unfolded.has(fold.id) ? [fold, ...fold.rows] : [fold]))];
  const lineKey = (line: LibraryRow | Fold) => ('id' in line ? `fold:${line.id}` : keyOf(line));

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
        <SettlingList order={lines.map(lineKey).join()} className="notes-list" role="list" aria-label="Saved notes">
          {lines.map((row) =>
            'id' in row ? (
              <FoldLine key={lineKey(row)} fold={row} isOpen={unfolded.has(row.id)} onPress={() => onFold(row.id)} />
            ) : row.note ? (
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
        </SettlingList>
      )}
    </>
  );
}
