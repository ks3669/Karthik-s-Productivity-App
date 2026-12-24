import { HighlightedText } from '../../../core/search/HighlightedText';
import type { RelatedNoteHit } from '../../../core/search/searchEngine';
import { Ai } from '../../../core/ui/Ai';

interface RelatedNotesPanelProps {
  hits: RelatedNoteHit[];
  onOpenNote: (id: string) => void;
  /** The words a note shares with this one, while the mouse or the keyboard is on it. */
  onPoint: (words: string[]) => void;
}

/** Other notes about the same thing. Pointing at one shows in the text why it is here. */
export function RelatedNotesPanel({ hits, onOpenNote, onPoint }: RelatedNotesPanelProps) {
  return (
    <aside className="note-after-part ai-near fade-in" aria-label="Related notes">
      <h2 className="section-label">
        <Ai>Related notes</Ai>
      </h2>
      {hits.map((hit) => (
        <button
          key={hit.id}
          type="button"
          className="related-note hover-row"
          title={`Created ${hit.createdAtLabel}`}
          onClick={() => onOpenNote(hit.id)}
          onPointerEnter={() => onPoint(hit.matchedTerms)}
          onPointerLeave={() => onPoint([])}
          onFocus={() => onPoint(hit.matchedTerms)}
          onBlur={() => onPoint([])}
        >
          <span className="related-note-title">
            <HighlightedText text={hit.title} terms={hit.matchedTerms} />
          </span>
          {hit.excerpt && (
            <span className="related-note-excerpt">
              <HighlightedText text={hit.excerpt} terms={hit.matchedTerms} />
            </span>
          )}
        </button>
      ))}
    </aside>
  );
}
