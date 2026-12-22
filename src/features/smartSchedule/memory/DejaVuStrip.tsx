import { CornerDownRight, FileText, History, Link2, Sparkles } from 'lucide-react';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useDejaVuMatches } from './useDejaVuMatches';
import './dejaVu.css';

interface DejaVuStripProps {
  query: string;
  reminders: ReminderItem[];
  linkedNoteId?: string | null;
  onOpenNote?: (noteId: string) => void;
  onLinkNote?: (note: { noteId: string; noteTitle: string }) => void;
  onAddAsSubtask?: (parentId: string, parentTitle: string) => void;
}

/**
 * Calm, private on-device "Déjà Vu" chip shown only when the local BGE-small
 * model finds genuinely similar past notes or reminders (zero cloud cost).
 */
export function DejaVuStrip({
  query,
  reminders,
  linkedNoteId,
  onOpenNote,
  onLinkNote,
  onAddAsSubtask
}: DejaVuStripProps) {
  const matches = useDejaVuMatches(query, reminders, true);
  if (matches.length === 0) return null;
  const canSuggestSubtask = Boolean(onAddAsSubtask && query.trim().length > 0);

  return (
    <div className="dejavu-strip" role="status" aria-live="polite" aria-label="Related items">
      <span className="dejavu-label">
        <Sparkles size={11} aria-hidden="true" />
        <span>Déjà vu</span>
      </span>

      <div className="dejavu-items">
        {matches.map((match) => {
          const isNote = match.kind === 'note';
          const alreadyLinked = isNote && linkedNoteId === match.itemId;
          const snoozed = !isNote ? match.meta?.postponeCount ?? 0 : 0;
          const hint = isNote
            ? 'Related note'
            : snoozed >= 2
              ? `Similar task · snoozed ${snoozed}×`
              : match.meta?.completed
                ? 'Done before'
                : 'Similar task';

          return (
            <div key={`${match.kind}:${match.itemId}`} className="dejavu-chip">
              {isNote ? (
                <FileText size={11} className="dejavu-icon" aria-hidden="true" />
              ) : (
                <History size={11} className="dejavu-icon" aria-hidden="true" />
              )}
              <span className="dejavu-hint">{hint}:</span>
              <span className="dejavu-title">{match.title}</span>

              {isNote && onLinkNote && !alreadyLinked && (
                <button
                  type="button"
                  className="dejavu-action-btn"
                  onClick={() => onLinkNote({ noteId: match.itemId, noteTitle: match.title })}
                >
                  <Link2 size={10} aria-hidden="true" />
                  <span>Link</span>
                </button>
              )}
              {isNote && alreadyLinked && (
                <span className="dejavu-linked-badge">Linked</span>
              )}
              {isNote && onOpenNote && (
                <button
                  type="button"
                  className="dejavu-action-btn is-subtle"
                  onClick={() => onOpenNote(match.itemId)}
                >
                  Open
                </button>
              )}
              {!isNote && !match.meta?.completed && canSuggestSubtask && (
                <button
                  type="button"
                  className="dejavu-action-btn"
                  onClick={() => onAddAsSubtask?.(match.itemId, match.title)}
                >
                  <CornerDownRight size={10} aria-hidden="true" />
                  <span>Add as sub-task</span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
