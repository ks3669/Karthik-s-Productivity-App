import { SharedCards } from '../../../core/contributions/SharedCards';
import { FileText, FileUp, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { m } from 'motion/react';
import { HighlightedText } from '../../../core/search/HighlightedText';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import type { NoteItem } from '../../../domain/notes/types';
import {
  formatMmDdYyyy,
  formatNoteUpdatedLabel,
  getNoteWordCount,
  summarizeNoteOneSentence
} from '../utils/noteSummary';

interface NotesLibraryProps {
  notes: NoteItem[];
  searchHitsById?: Record<string, NoteSearchHit>;
  searchQuery: string;
  highlightedNoteId?: string | null;
  onStopHighlight?: () => void;
  onSearchChange: (q: string) => void;
  onNewBlankNote: () => void;
  onOpenImport: () => void;
  onOpenNote: (id: string) => void;
  onTogglePin: (id: string) => void;
  onRequestDeleteNote: (id: string) => void;
}

export function NotesLibrary({
  notes,
  searchHitsById = {},
  searchQuery,
  highlightedNoteId = null,
  onStopHighlight,
  onSearchChange,
  onNewBlankNote,
  onOpenImport,
  onOpenNote,
  onTogglePin,
  onRequestDeleteNote
}: NotesLibraryProps) {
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
            title="Import .pdf, .docx, .md, .txt or prettify messy notes"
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

      {/* Saved notes fill the rest of the island */}
      <div className="notes-library-list" role="list" aria-label="Saved notes">
        <SharedCards query={searchQuery} />
        {notes.length === 0 ? (
          searchQuery.trim() ? (
            <div className="notes-library-empty">
              <FileText size={26} className="opacity-65 mb-2" aria-hidden="true" />
              <p className="text-[0.94rem] font-semibold">No notes match “{searchQuery.trim()}”</p>
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="notes-library-clear-btn"
              >
                Show all notes
              </button>
            </div>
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
          notes.map((note) => {
            const titleText = note.title.trim() || 'Untitled Note';
            const aiSummary = summarizeNoteOneSentence(note);
            const wordCount = getNoteWordCount(note.html);
            const updatedLabel = formatNoteUpdatedLabel(note.updatedAt);
            const createdLabel = formatMmDdYyyy(note.createdAt ?? note.updatedAt);
            const searchHit = searchHitsById[note.id];
            const isHighlighted = highlightedNoteId === note.id;

            return (
              <div
                key={note.id}
                role="listitem"
                data-note-id={note.id}
                onMouseMove={() => {
                  if (isHighlighted) onStopHighlight?.();
                }}
                onClick={() => onOpenNote(note.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenNote(note.id);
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
                      aria-label={`Delete note: ${titleText}`}
                      title="Move to Recycle Bin"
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
                  <span>
                    {wordCount} {wordCount === 1 ? 'word' : 'words'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </m.div>
  );
}
