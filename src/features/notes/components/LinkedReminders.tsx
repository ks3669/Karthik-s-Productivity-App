import { useEffect, useMemo, useState } from 'react';
import { BellPlus } from 'lucide-react';
import {
  checklistWithoutReminders,
  setPendingHighlightTarget,
  syncNoteChecklistToReminders,
  toggleLinkedReminderById
} from '../../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { formatScheduleSummary } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';

interface LinkedRemindersProps {
  noteId: string;
  noteTitle: string;
  noteHtml: string;
  onOpenReminders?: () => void;
}

/** The reminders made from this note, and an offer to make one of each open checklist item. */
export function LinkedReminders({ noteId, noteTitle, noteHtml, onOpenReminders }: LinkedRemindersProps) {
  const [reminders, setReminders] = useState<ReminderItem[]>();
  const [said, setSaid] = useState('');

  useEffect(() => {
    let mounted = true;
    const load = () => {
      localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []).then((all) => {
        if (mounted) setReminders(Array.isArray(all) ? all : []);
      });
    };
    load();
    window.addEventListener('playground:reminders-updated', load);
    window.addEventListener('playground:storage-scope-changed', load);
    return () => {
      mounted = false;
      window.removeEventListener('playground:reminders-updated', load);
      window.removeEventListener('playground:storage-scope-changed', load);
    };
  }, []);

  const linked = reminders?.filter((reminder) => reminder.sourceNoteId === noteId) ?? [];
  const missing = useMemo(
    () => (reminders ? checklistWithoutReminders(noteId, noteHtml, reminders).length : 0),
    [noteId, noteHtml, reminders]
  );

  if (linked.length === 0 && missing === 0) return null;

  const addAll = async () => {
    const { added } = await syncNoteChecklistToReminders(noteId, noteTitle, noteHtml);
    setSaid(`Added ${added} ${added === 1 ? 'reminder' : 'reminders'}`);
  };

  return (
    <section className="note-after-part" aria-label="Linked reminders">
      <span role="status" className="sr-only">{said}</span>
      {linked.length > 0 && <h2 className="section-label">Reminders from this note</h2>}
      {linked.map((reminder) => {
        const when = formatScheduleSummary(reminder.schedule);
        return (
          <div key={reminder.id} className={`note-linked hover-row${reminder.completed ? ' is-done' : ''}`}>
            <input
              type="checkbox"
              className="tick"
              checked={reminder.completed}
              onChange={() => void toggleLinkedReminderById(reminder.id)}
              aria-label={`Toggle linked reminder: ${reminder.title}`}
            />
            {onOpenReminders ? (
              <button
                type="button"
                className="note-linked-title"
                aria-label={`Open reminder: ${reminder.title}`}
                onClick={() => {
                  setPendingHighlightTarget('reminder', reminder.id);
                  onOpenReminders();
                }}
              >
                {reminder.title}
              </button>
            ) : (
              <span className="note-linked-title">{reminder.title}</span>
            )}
            {when && <span className="note-linked-when">{when}</span>}
          </div>
        );
      })}
      {missing > 0 && (
        <button type="button" className="btn btn-ghost" onClick={() => void addAll()}>
          <BellPlus size={15} aria-hidden="true" />
          {missing === 1 ? 'Make a reminder from the checklist' : `Make ${missing} reminders from the checklist`}
        </button>
      )}
    </section>
  );
}
