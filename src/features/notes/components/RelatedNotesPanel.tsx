import { ArrowUpRight, Calendar, Sparkles } from 'lucide-react';
import { m } from 'motion/react';
import { HighlightedText } from '../../../core/search/HighlightedText';
import type { RelatedNoteHit } from '../../../core/search/searchEngine';

interface RelatedNotesPanelProps {
  hits: RelatedNoteHit[];
  onOpenNote: (id: string) => void;
}

export function RelatedNotesPanel({ hits, onOpenNote }: RelatedNotesPanelProps) {
  if (hits.length === 0) return null;

  return (
    <m.aside
      initial={{ opacity: 0, x: 10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 10 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="notes-related-rail"
      aria-label="Related notes while writing"
    >
      <div className="related-rail-header">
        <span className="inline-flex items-center gap-1.5 font-bold text-[0.76rem] uppercase tracking-[0.06em]">
          <Sparkles size={13} aria-hidden="true" />
          <span>Related Notes</span>
        </span>
        <span className="related-rail-count">{hits.length}</span>
      </div>

      <div className="related-rail-list">
        {hits.map((hit) => (
          <button
            key={hit.id}
            type="button"
            onClick={() => onOpenNote(hit.id)}
            className="related-note-card"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="related-note-title">
                <HighlightedText text={hit.title} terms={hit.matchedTerms} />
              </span>
              <ArrowUpRight size={14} className="shrink-0 opacity-55 mt-0.5" aria-hidden="true" />
            </div>

            <div className="related-note-date">
              <Calendar size={11} aria-hidden="true" />
              <span>Created {hit.createdAtLabel}</span>
            </div>

            {hit.excerpt && (
              <p className="related-note-excerpt">
                <HighlightedText text={hit.excerpt} terms={hit.matchedTerms} />
              </p>
            )}
          </button>
        ))}
      </div>
    </m.aside>
  );
}
