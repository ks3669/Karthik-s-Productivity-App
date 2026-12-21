import { useEffect, useRef } from 'react';
import { Pin } from 'lucide-react';
import { m } from 'motion/react';
import { useFocusTrap } from '../../../core/ui/useFocusTrap';
import type { NoteItem } from '../../../domain/notes/types';
import {
  formatNoteUpdatedLabel,
  getNoteWordCount,
  summarizeNoteOneSentence
} from '../utils/noteSummary';

interface NoteDeleteConfirmModalProps {
  note: NoteItem;
  onCancel: () => void;
  onConfirm: () => void;
}

export function NoteDeleteConfirmModal({
  note,
  onCancel,
  onConfirm
}: NoteDeleteConfirmModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const backdropPressedRef = useRef(false);
  useFocusTrap(cardRef, true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const titleText = note.title.trim() || 'Untitled Note';
  const summary = summarizeNoteOneSentence(note);
  const words = getNoteWordCount(note.html);

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="noteDeleteConfirmHeading"
      onPointerDown={(e) => {
        backdropPressedRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const startedOnBackdrop = backdropPressedRef.current;
        backdropPressedRef.current = false;
        if (startedOnBackdrop && e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <m.div
        ref={cardRef}
        initial={{ opacity: 0, scale: 0.96, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 6 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        className="rem-modal-card notes-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="noteDeleteConfirmHeading" className="rem-modal-title">
          Are you super sure you wanna delete this note? 😱🚨
        </h2>
        <p className="rem-modal-sub">
          Take a quick look below before it goes to your Recycle Bin:
        </p>

        <div className="rem-preview-box">
          <div className="flex items-center gap-2 flex-wrap">
            {note.pinned && (
              <Pin size={13} className="note-library-pin-badge shrink-0" aria-hidden="true" />
            )}
            <span className="rem-preview-title">{titleText}</span>
            <span className="recycle-status-badge">
              {formatNoteUpdatedLabel(note.updatedAt)} &middot; {words} {words === 1 ? 'word' : 'words'}
            </span>
          </div>
          <p className="mt-2 mb-0 text-[0.85rem] italic opacity-80 leading-relaxed">{summary}</p>
        </div>

        <div className="flex items-center justify-end gap-2.5 mt-5 flex-wrap">
          <button type="button" onClick={onCancel} className="rem-cancel-btn">
            Cancel Deletion
          </button>
          <button type="button" onClick={onConfirm} className="rem-danger-btn">
            Yes, I am sure!
          </button>
        </div>
      </m.div>
    </m.div>
  );
}
