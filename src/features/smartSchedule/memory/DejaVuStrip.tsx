import { Ai } from '../../../core/ui/Ai';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useDejaVuMatches } from './useDejaVuMatches';

interface DejaVuStripProps {
  query: string;
  reminders: ReminderItem[];
  linkedNoteId?: string | null;
  onOpenNote?: (noteId: string) => void;
  onLinkNote?: (note: { noteId: string; noteTitle: string }) => void;
  onAddAsSubtask?: (parentId: string, parentTitle: string) => void;
}

/**
 * Says, while a reminder is being typed, that something like it is already there. Only shown when
 * the model on this device finds a note or reminder that is really similar.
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
    <div className="notice dejavu" role="status" aria-label="Related items">
      {matches.map((match) => {
        const isNote = match.kind === 'note';
        const alreadyLinked = isNote && linkedNoteId === match.itemId;
        const snoozed = !isNote ? match.meta?.postponeCount ?? 0 : 0;
        const hint = isNote
          ? 'Related note'
          : snoozed >= 2
            ? `Similar task, snoozed ${snoozed}×`
            : match.meta?.completed
              ? 'Done before'
              : 'Similar task';

        return (
          <div key={`${match.kind}:${match.itemId}`} className="notice-line">
            <span className="notice-text">
              <Ai>{hint}:</Ai>{' '}
              {match.title}
            </span>
            <div className="notice-actions">
              {alreadyLinked && <span className="count">Linked</span>}
              {isNote && onLinkNote && !alreadyLinked && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => onLinkNote({ noteId: match.itemId, noteTitle: match.title })}
                >
                  Link
                </button>
              )}
              {isNote && onOpenNote && (
                <button type="button" className="btn btn-ghost" onClick={() => onOpenNote(match.itemId)}>
                  Open
                </button>
              )}
              {!isNote && !match.meta?.completed && canSuggestSubtask && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => onAddAsSubtask?.(match.itemId, match.title)}
                >
                  Add as sub-task
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
