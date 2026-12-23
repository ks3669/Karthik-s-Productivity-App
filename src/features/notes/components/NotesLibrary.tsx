import { useContext, type ReactNode } from 'react';
import { Pin, PinOff, Search, Trash2, X } from 'lucide-react';
import { m } from 'motion/react';
import { groupCopies, names, roleLabel } from '../../../core/contributions/api';
import { SharedAvatars, type useSharedLibrary } from '../../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { HighlightedText } from '../../../core/search/HighlightedText';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import { Notice } from '../../../core/ui/Notice';
import { RowActions } from '../../../core/ui/RowActions';
import type { LibraryRow } from '../utils/libraryRows';
import { formatNoteUpdatedLabel, noteExcerpt } from '../utils/noteSummary';

interface NotesLibraryProps {
  rows: LibraryRow[];
  sharing: ReturnType<typeof useSharedLibrary>;
  sharedOnly: boolean;
  onFilter: (shared: boolean) => void;
  searchHitsById?: Record<string, NoteSearchHit>;
  searchQuery: string;
  highlightedNoteId?: string | null;
  onStopHighlight?: () => void;
  onSearchChange: (q: string) => void;
  onNewNote: () => void;
  onOpenImport: () => void;
  onOpenNote: (id: string) => void;
  onCombine?: (id: string) => void;
  onTogglePin: (id: string) => void;
  onRequestDeleteNote: (id: string) => void;
}

/** The name of a note. A press anywhere on the row does the same; this is what the keyboard reaches. */
function RowTitle({ open, children }: { open: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="note-library-title"
      onClick={(event) => {
        event.stopPropagation();
        open();
      }}
    >
      {children}
    </button>
  );
}

export function NotesLibrary({
  rows,
  sharing,
  sharedOnly,
  onFilter,
  searchHitsById = {},
  searchQuery,
  highlightedNoteId = null,
  onStopHighlight,
  onSearchChange,
  onNewNote,
  onOpenImport,
  onOpenNote,
  onCombine,
  onTogglePin,
  onRequestDeleteNote
}: NotesLibraryProps) {
  const workspace = useContext(SharedWorkspace);
  const searching = searchQuery.trim();

  const sharedRow = ({ shares, found }: LibraryRow) => {
    const item = shares[0];
    const open = () => workspace?.openNote(item);
    return (
      <div key={`share:${item.id}`} role="listitem" className="note-library-card hover-row" onClick={open}>
        <div className="note-library-words">
          <RowTitle open={open}>
            <HighlightedText text={item.title} terms={found?.hit.matchedTerms} />
          </RowTitle>
          {found?.hit.excerpt && (
            <p className="note-library-summary is-excerpt">
              <HighlightedText text={found.hit.excerpt} terms={found.hit.matchedTerms} />
            </p>
          )}
          <div className="note-library-meta">
            {sharing.library && <SharedAvatars items={shares} library={sharing.library} mine={sharing.mine} />}
            <span>
              Shared with <bdi>{names(shares)}</bdi> · {roleLabel(item.owner ? 'owner' : item.access)}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const ownRow = (note: NonNullable<LibraryRow['note']>, { shares, found }: LibraryRow) => {
    const copies = groupCopies(shares);
    const open = () => {
      if (found) {
        if (found.share) workspace?.openNote(found.share);
        else onOpenNote(note.id);
      } else if (copies.length === 1) workspace?.openNote(shares[0]);
      else onOpenNote(note.id);
    };
    const title = note.title.trim() || 'Untitled Note';
    const hit = found?.hit ?? searchHitsById[note.id];
    const highlighted = highlightedNoteId === note.id;

    return (
      <div
        key={note.id}
        role="listitem"
        data-note-id={note.id}
        className={`note-library-card hover-row${highlighted ? ' just-found' : ''}`}
        onMouseMove={() => {
          if (highlighted) onStopHighlight?.();
        }}
        onClick={open}
      >
        <div className="note-library-words">
          <RowTitle open={open}>
            <HighlightedText text={title} terms={hit?.matchedTerms} />
            {note.pinned && <Pin size={13} className="note-library-pin" aria-label="Pinned" />}
          </RowTitle>
          {hit?.excerpt ? (
            <p className="note-library-summary is-excerpt">
              <HighlightedText text={hit.excerpt} terms={hit.matchedTerms} />
            </p>
          ) : (
            <p className="note-library-summary">{noteExcerpt(note.html)}</p>
          )}

          {shares.length > 0 && (
            // Its own buttons: a press on one of them does not open the row as well.
            <div className="note-library-meta" onClick={(event) => event.stopPropagation()}>
              {sharing.library && <SharedAvatars items={shares} library={sharing.library} mine={sharing.mine} />}
              {found && !found.share && <span>Found in your private original</span>}
              {copies.length === 1 ? (
                <button type="button" className="link-btn library-version" onClick={() => onOpenNote(note.id)}>
                  Private original
                </button>
              ) : (
                copies.map((group, index) => (
                  <button
                    key={group[0].id}
                    type="button"
                    className="link-btn library-version"
                    onClick={() => workspace?.openNote(group[0])}
                  >
                    Open {names(group)} · {index + 1}
                  </button>
                ))
              )}
              {copies.length > 1 && onCombine && shares.every((share) => share.doc) && (
                <button type="button" className="link-btn library-version" onClick={() => onCombine(note.id)}>
                  Combine copies
                </button>
              )}
            </div>
          )}
        </div>
        <span className="note-library-date">
          <span className="sr-only">Changed </span>
          {formatNoteUpdatedLabel(note.updatedAt)}
        </span>
        <RowActions
          label={`More for: ${title}`}
          actions={[
            {
              icon: note.pinned ? PinOff : Pin,
              label: note.pinned ? 'Unpin' : 'Pin to top',
              name: `${note.pinned ? 'Unpin' : 'Pin'} note: ${title}`,
              run: () => onTogglePin(note.id)
            },
            {
              icon: Trash2,
              label: shares.length ? 'Delete private original' : 'Delete',
              name: `Delete ${shares.length ? 'private original' : 'note'}: ${title}`,
              run: () => onRequestDeleteNote(note.id),
              danger: true
            }
          ]}
        />
      </div>
    );
  };

  const nothing = () => {
    if (sharing.loading) return <p className="empty" role="status">Loading notes…</p>;
    if (sharing.failed && sharedOnly) return null;
    if (searching) {
      return (
        <p className="empty">
          No notes match “{searching}”.{' '}
          <button type="button" className="link-btn" onClick={() => onSearchChange('')}>
            Show all notes
          </button>
        </p>
      );
    }
    if (sharedOnly) return <p className="empty">No shared notes yet. Invitations you accept appear here.</p>;
    return (
      <p className="empty">
        No notes yet.{' '}
        <button type="button" className="link-btn" onClick={onNewNote}>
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
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      className="notes"
    >
      <div className="notes-find">
        <div className="field-box">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search notes"
            aria-label="Search notes"
          />
          {searching && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Clear search"
              title="Clear search"
              onClick={() => onSearchChange('')}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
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
      </div>

      {sharing.failed && (
        <Notice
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
        <div className="notes-list" role="list" aria-label="Saved notes">
          {rows.map((row) => (row.note ? ownRow(row.note, row) : sharedRow(row)))}
        </div>
      )}
    </m.div>
  );
}
