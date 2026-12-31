import { useRef } from 'react';
import { CalendarDays, NotebookPen } from 'lucide-react';
import { askForDay, startNote } from '../../../core/bridge/playgroundBridge';
import { useSavedNote } from '../../../core/bridge/useSavedNote';
import type { AppView } from '../../../core/theme/ThemeContext';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { useSay } from '../../../core/ui/useSay';
import { nameToShare } from '../../../domain/finance/find';
import type { Transaction } from '../../../domain/finance/types';
import { MONTH_NAMES, parseIsoDate } from '../../../domain/reminders/schedule';
import { changeFinance } from '../store';
import './links.css';

/** The title of a note about a payment: "Netflix, December 12, 2026". What it cost and the words of the bank stay here. */
export function noteWords(row: Transaction): string {
  const day = parseIsoDate(row.date);
  return `${nameToShare(row)}, ${MONTH_NAMES[day.getMonth()]} ${day.getDate()}, ${day.getFullYear()}`;
}

interface RowLinksProps {
  row: Transaction;
  /** Goes to another page of the app. */
  onShow: (view: AppView) => void;
}

/** From an opened payment to its day in the calendar, and to a note about it. */
export function RowLinks({ row, onShow }: RowLinksProps) {
  const { id, date, noteId } = row;
  const say = useSay();
  const isSaving = useRef(false);
  // Null when the note was deleted. Then a new one can be written.
  const note = useSavedNote(noteId ?? '');
  const hasNote = Boolean(noteId) && note !== null;

  const write = async () => {
    if (isSaving.current) return;
    isSaving.current = true;
    const made = await startNote(noteWords(row)).catch(() => null);
    if (made) {
      await changeFinance((now) => ({ ...now, rows: now.rows.map((one) => (one.id === id ? { ...one, noteId: made } : one)) })).catch(() => false);
    }
    isSaving.current = false;
    if (made) onShow('notes');
    else say('That was not saved. Try again');
  };

  return (
    <div className="finance-links">
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          askForDay(date);
          onShow('calendar');
        }}
      >
        <CalendarDays size={16} aria-hidden="true" />
        <span>Open this day in the calendar</span>
      </button>
      {hasNote && noteId ? (
        <button type="button" className="btn btn-ghost" data-opens={leafKey('note', noteId)} onClick={({ currentTarget }) => openLeaf('note', noteId, currentTarget)}>
          <NotebookPen size={16} aria-hidden="true" />
          <span>Open note</span>
        </button>
      ) : (
        <button type="button" className="btn btn-ghost" onClick={() => void write()}>
          <NotebookPen size={16} aria-hidden="true" />
          <span>Write a note about it</span>
        </button>
      )}
    </div>
  );
}
