import { type ReactNode, useEffect, useRef } from 'react';
import { m } from 'motion/react';
import { useFocusTrap } from './useFocusTrap';

interface DeleteConfirmModalProps {
  kind: 'note' | 'reminder';
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmModal({
  kind,
  children,
  onCancel,
  onConfirm
}: DeleteConfirmModalProps) {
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

  const notes = kind === 'note';
  const heading = notes ? 'noteDeleteConfirmHeading' : 'deleteConfirmHeading';

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={heading}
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
        className={notes ? 'rem-modal-card notes-modal-card' : 'rem-modal-card'}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={heading} className="rem-modal-title">
          Are you super sure you wanna delete this {kind}? 😱🚨
        </h2>
        <p className="rem-modal-sub">
          Take a quick look below before it goes to your Recycle Bin:
        </p>

        <div className="rem-preview-box">{children}</div>

        <div className="flex items-center justify-end gap-2.5 mt-5 flex-wrap">
          <button type="button" onClick={onCancel} className="rem-cancel-btn">
            {notes ? 'Cancel Deletion' : 'Cancel deletion'}
          </button>
          <button type="button" onClick={onConfirm} className="rem-danger-btn">
            Yes, I am sure!
          </button>
        </div>
      </m.div>
    </m.div>
  );
}
