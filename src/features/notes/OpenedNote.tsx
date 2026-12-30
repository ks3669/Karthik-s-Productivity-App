import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useSavedNote } from '../../core/bridge/useSavedNote';
import { useSavedReminders } from '../../core/bridge/useSavedReminders';
import { InLeaf } from '../../core/ui/LeafPlaces';
import { leafKey, openLeaf } from '../../core/ui/leaves';
import { pressable } from '../../core/ui/pressable';
import { htmlToRead } from './utils/noteHtml';
import { changedLabel, noteName } from './utils/noteSummary';
import { reminderWhen } from './utils/reminderWhen';
import './notes.css';
import './openedNote.css';

interface OpenedNoteProps {
  /** The leaf it stands in. */
  at: string;
  id: string;
  /** What it was called where it was pressed, until it has been read. */
  title?: string;
  /** To Notes, where it can be written in. */
  onOpenInNotes: (id: string) => void;
}

/** One note to read, on its own, and the reminders that came from it. The arrow leads to Notes, where it can be changed. */
export function OpenedNote({ at, id, title = 'Note', onOpenInNotes }: OpenedNoteProps) {
  const found = useSavedNote(id);
  // While it shrinks away it still shows what was on it.
  const [last, setLast] = useState(found);
  useEffect(() => {
    if (found) setLast(found);
  }, [found]);
  const note = found ?? last;
  const linked = useSavedReminders()?.filter((one) => one.sourceNoteId === id) ?? [];
  const html = note?.html ?? '';
  const text = useMemo(() => ({ __html: html && htmlToRead(html) }), [html]);
  const isGone = found === null;
  const name = note ? noteName(note) : title;

  return (
    <InLeaf
      at={at}
      name={name}
      ends={!isGone && (
        <button type="button" className="icon-btn" aria-label="Open in Notes" title="Open in Notes" onClick={() => onOpenInNotes(id)}>
          <ArrowUpRight size={19} aria-hidden="true" />
        </button>
      )}
    >
      <article className="opened-page">
        <h1 className="leaf-title" data-leaf-title>{name}</h1>
        {/* The note is read a moment later. All of it comes up in here, and not beside a title that is still on its way. */}
        <div>
          {note && <p className="note-meta">{changedLabel(note.updatedAt)}</p>}
          {isGone && !last
            ? <p className="empty">This note is not here any more. It may be in the Recycle Bin of Notes.</p>
            : (
              <div className="note-body">
                {/* A tick is saved in Notes, where the rest of the note is. */}
                <div
                  className="note-editor is-early"
                  onClickCapture={(event) => event.target instanceof HTMLInputElement && event.preventDefault()}
                  dangerouslySetInnerHTML={text}
                />
              </div>
            )}
          {linked.length > 0 && (
            <section className="opened-links" aria-label="Reminders from this note">
              <h2 className="section-label">Reminders from this note</h2>
              {linked.map((reminder) => (
                <div key={reminder.id} data-opens={leafKey('reminder', reminder.id)} className={`row${reminder.completed ? ' is-done' : ''}`}>
                  <div className="row-line hover-row">
                    <div className="row-words">
                      <span className="row-title" {...pressable(() => openLeaf('reminder', reminder.id))}>{reminder.title}</span>{' '}
                      <span className="row-info"><span className="row-when">{reminderWhen(reminder, new Date())}</span></span>
                    </div>
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      </article>
    </InLeaf>
  );
}
