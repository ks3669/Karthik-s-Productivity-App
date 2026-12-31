import { useMemo, useState } from 'react';
import { BellPlus } from 'lucide-react';
import {
  checklistWithoutReminders,
  syncNoteChecklistToReminders,
  toggleLinkedReminderById
} from '../../../core/bridge/playgroundBridge';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { pressable } from '../../../core/ui/pressable';
import type { ReminderItem } from '../../../domain/reminders/types';
import { reminderWhen } from '../utils/reminderWhen';

interface LinkedRemindersProps {
  noteId: string;
  noteTitle: string;
  noteHtml: string;
  /** All of them. Nothing until they were read. */
  reminders?: ReminderItem[];
  /** The titles that `SmartAdd` offers right above. The same line is not offered twice. */
  offered: readonly string[];
}

/** The reminders made from this note, and an offer to make one of each open checklist item. */
export function LinkedReminders({ noteId, noteTitle, noteHtml, reminders, offered }: LinkedRemindersProps) {
  const [said, setSaid] = useState('');

  const linked = reminders?.filter((reminder) => reminder.sourceNoteId === noteId) ?? [];
  const lines = useMemo(
    () => (reminders ? checklistWithoutReminders(noteId, noteHtml, reminders) : []),
    [noteId, noteHtml, reminders]
  );
  const missing = lines.every(({ title }) => offered.includes(title)) ? 0 : lines.length;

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
        const when = reminderWhen(reminder, new Date());
        return (
          <div
            key={reminder.id}
            data-opens={leafKey('reminder', reminder.id)}
            data-grows
            className={`row-line hover-row note-linked${reminder.completed ? ' is-done' : ''}`}
          >
            <input
              type="checkbox"
              className="tick"
              checked={reminder.completed}
              onChange={() => void toggleLinkedReminderById(reminder.id)}
              aria-label={`Toggle linked reminder: ${reminder.title}`}
            />
            <div className="row-words">
              <span className="row-title" aria-label={`Open reminder: ${reminder.title}`} {...pressable(({ currentTarget }) => openLeaf('reminder', reminder.id, currentTarget.closest<HTMLElement>('.note-linked')))}>
                {reminder.title}
              </span>
              {when && (
                <span className="row-info">
                  <span className="row-when">{when}</span>
                </span>
              )}
            </div>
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
