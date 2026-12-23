import { useContext } from 'react';
import { groupCopies, names } from '../../../core/contributions/api';
import { SharedAvatars, type useSharedLibrary } from '../../../core/contributions/sharedLibrary';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { FileText, FileUp, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { m } from 'motion/react';
import { HighlightedText } from '../../../core/search/HighlightedText';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import type { LibraryRow } from '../utils/libraryRows';
import {
  formatMmDdYyyy,
  formatNoteUpdatedLabel,
  getNoteWordCount,
  summarizeNoteOneSentence
} from '../utils/noteSummary';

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
  onNewBlankNote: () => void;
  onOpenImport: () => void;
  onOpenNote: (id: string) => void;
  onCombine?: (id: string) => void;
  onTogglePin: (id: string) => void;
  onRequestDeleteNote: (id: string) => void;
}

export function NotesLibrary({
  rows, sharing, sharedOnly, onFilter,
  searchHitsById = {},
  searchQuery,
  highlightedNoteId = null,
  onStopHighlight,
  onSearchChange,
  onNewBlankNote,
  onOpenImport,
  onOpenNote,
  onCombine,
  onTogglePin,
  onRequestDeleteNote
}: NotesLibraryProps) {
  const workspace = useContext(SharedWorkspace);
  return (
    <m.div
      key="notes-library"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="notes-library"
    >
      {/* Search sits clearly on top above New Blank Note */}
      <div className="notes-library-controls">
        <div className="notes-library-search-wrap">
          <Search size={16} className="notes-library-search-icon" aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search notes by title or content..."
            aria-label="Search notes"
            className="notes-search notes-library-search"
          />
          {searchQuery.trim() && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearchChange('')}
              className="notes-library-search-clear"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenImport}
            className="new-note-btn notes-library-import-btn"
            title="Import .pdf, .docx, .md, .txt"
          >
            <FileUp size={16} aria-hidden="true" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onNewBlankNote}
            className="new-note-btn notes-library-new-btn"
          >
            <Plus size={16} aria-hidden="true" />
            <span>New Blank Note</span>
          </button>
        </div>
      </div>

      <div className="library-filter" role="group" aria-label="Filter notes">
        <button type="button" aria-pressed={!sharedOnly} onClick={() => onFilter(false)}>All</button>
        <button type="button" aria-pressed={sharedOnly} onClick={() => onFilter(true)}>Shared</button>
      </div>
      {sharing.failed && (
        <button type="button" onClick={sharing.retry}>Couldn’t load shared notes. Retry</button>
      )}
      <div className="notes-library-list" role="list" aria-label="Saved notes">
        {rows.length === 0 ? (
          sharing.loading ? <p role="status">Loading notes…</p> :
          sharing.failed && sharedOnly ? null :
          searchQuery.trim() ? (
            <div className="notes-library-empty">
              <FileText size={26} className="opacity-65 mb-2" aria-hidden="true" />
              <p className="text-[0.94rem] font-semibold">No notes match “{searchQuery.trim()}”</p>
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="notes-library-clear-btn"
              >
                Clear search
              </button>
            </div>
          ) : sharedOnly ? (
            <div className="notes-library-empty">No shared notes yet. Accepted invitations appear here.</div>
          ) : (
            <div className="notes-library-empty">
              <FileText size={26} className="opacity-65 mb-2" aria-hidden="true" />
              <p className="text-[0.94rem] font-semibold">No active notes yet</p>
              <p className="text-[0.82rem] opacity-75 mt-1">
                Click &ldquo;New Blank Note&rdquo; above or check your Recycle Bin below.
              </p>
            </div>
          )
        ) : (
          rows.map(({ note, shares, found }) => {
            const avatars = shares.length > 0 && sharing.library && (
              <SharedAvatars items={shares} library={sharing.library} mine={sharing.mine} />
            );
            if (!note) {
              const item = shares[0];
              return (
                <div role="listitem" key={'share:' + item.id}>
                  <button type="button" className="note-library-card w-full text-left"
                    onClick={() => workspace?.openNote(item)}>
                    <span className="note-library-title block">{item.title}</span>
                    {found?.hit.excerpt && (
                      <span className="note-library-summary block">
                        <HighlightedText text={found.hit.excerpt} terms={found.hit.matchedTerms} />
                      </span>
                    )}
                    <span className="note-library-meta">
                      {avatars}
                      <span>Shared with <bdi>{names(shares)}</bdi> · {item.owner ? 'Owner' : item.access === 'write' ? 'Editor' : 'Viewer'}</span>
                    </span>
                  </button>
                </div>
              );
            }
            const copies = groupCopies(shares);
            const open = () => {
              if (found) {
                if (found.share) workspace?.openNote(found.share);
                else onOpenNote(note.id);
              } else if (copies.length === 1) workspace?.openNote(shares[0]);
              else onOpenNote(note.id);
            };
            const titleText = note.title.trim() || 'Untitled Note';
            const aiSummary = summarizeNoteOneSentence(note);
            const wordCount = getNoteWordCount(note.html);
            const updatedLabel = formatNoteUpdatedLabel(note.updatedAt);
            const createdLabel = formatMmDdYyyy(note.createdAt ?? note.updatedAt);
            const searchHit = found?.hit ?? searchHitsById[note.id];
            const isHighlighted = highlightedNoteId === note.id;

            return (
              <div
                key={note.id}
                role="listitem"
                data-note-id={note.id}
                onMouseMove={() => {
                  if (isHighlighted) onStopHighlight?.();
                }}
                onClick={open}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    open();
                  }
                }}
                tabIndex={0}
                className={`note-library-card group${isHighlighted ? ' rainbow-highlight' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      {note.pinned && (
                        <Pin size={13} className="note-library-pin-badge shrink-0" aria-label="Pinned" />
                      )}
                      <h2 className="note-library-title">
                        <HighlightedText text={titleText} terms={searchHit?.matchedTerms} />
                      </h2>
                    </div>

                    {searchHit && searchHit.excerpt ? (
                      <p className="note-library-summary">
                        <HighlightedText text={searchHit.excerpt} terms={searchHit.matchedTerms} />
                      </p>
                    ) : (
                      <p className="note-library-summary">{aiSummary}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <button
                      type="button"
                      aria-label={note.pinned ? `Unpin note: ${titleText}` : `Pin note: ${titleText}`}
                      aria-pressed={Boolean(note.pinned)}
                      title={note.pinned ? 'Unpin' : 'Pin to top'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin(note.id);
                      }}
                      className={`note-library-icon-btn${note.pinned ? ' is-pinned' : ''}`}
                    >
                      <Pin size={14} aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label={shares.length ? `Delete private original: ${titleText}` : `Delete note: ${titleText}`}
                      title={shares.length ? 'Move private original to Recycle Bin' : 'Move to Recycle Bin'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRequestDeleteNote(note.id);
                      }}
                      className="note-library-icon-btn note-library-delete-btn"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="note-library-meta">
                  <span>Created {createdLabel}</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>Updated {updatedLabel}</span>
                  <span aria-hidden="true">&middot;</span>
                  <span title={shares.length ? 'Word count of your private original' : undefined}>
                    {wordCount} {wordCount === 1 ? 'word' : 'words'}
                  </span>
                  {avatars}
                  {found && !found.share && <strong>Found in your private original</strong>}
                  {copies.length === 1 && (
                    <button className="library-version" type="button" onClick={(e) => {
                      e.stopPropagation();
                      onOpenNote(note.id);
                    }}>Private original</button>
                  )}
                  {copies.length > 1 && copies.map((group, index) => (
                    <button key={group[0].id} type="button" className="library-version" onClick={(e) => {
                      e.stopPropagation();
                      workspace?.openNote(group[0]);
                    }}>Open {names(group)} · {index + 1}</button>
                  ))}
                  {copies.length > 1 && onCombine && shares.every((share) => share.doc) && (
                    <button type="button" className="library-version" onClick={(e) => {
                      e.stopPropagation();
                      onCombine(note.id);
                    }}>Combine copies</button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </m.div>
  );
}
