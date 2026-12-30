import { ArrowUpRight } from 'lucide-react';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import type { ReminderItem } from '../../../domain/reminders/types';

/** The arrow at the top of a note, to the reminder that came from it. Several of them stand in a small list. */
export function ToReminder({ noteId, reminders }: { noteId: string; reminders?: ReminderItem[] }) {
  const linked = reminders?.filter((one) => one.sourceNoteId === noteId && !one.completed) ?? [];
  const [only, other] = linked;
  if (!only) return null;
  const arrow = <ArrowUpRight size={19} aria-hidden="true" />;
  if (!other) {
    return (
      <button
        type="button"
        className="icon-btn"
        aria-label={`Open the reminder: ${only.title}`}
        title={`Open the reminder: ${only.title}`}
        data-opens={leafKey('reminder', only.id)}
        onClick={({ currentTarget }) => openLeaf('reminder', only.id, currentTarget)}
      >
        {arrow}
      </button>
    );
  }
  return (
    <MoreMenu label="Open a reminder from this note" icon={arrow}>
      {(close) =>
        linked.map(({ id, title, category, tag }) => (
          <button
            key={id}
            type="button"
            className="menu-item"
            onClick={() => {
              // It is on the button again by then, so what opens comes from there and goes back to it.
              close();
              openLeaf('reminder', id, document.activeElement as HTMLElement);
            }}
          >
            <i className="dot" data-kind={category ?? tag} aria-hidden="true" />
            <span className="truncate">{title}</span>
          </button>
        ))
      }
    </MoreMenu>
  );
}
