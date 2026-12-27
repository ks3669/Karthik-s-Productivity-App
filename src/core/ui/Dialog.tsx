import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { m, useIsPresent } from 'motion/react';
import { closeHint } from './closeHint';
import { fadesFrom } from './motionStart';
import { Said } from './Said';
import { useFocusTrap } from './useFocusTrap';

/**
 * Draws windows on top of the whole app. Inside a page they would end up behind the sidebar and
 * the phone buttons.
 */
export function Overlay({ children }: { children: ReactNode }) {
  return createPortal(children, document.getElementById('root') ?? document.body);
}

interface DialogProps {
  title: ReactNode;
  titleId?: string;
  onClose: () => void;
  /** Says what the X does. Leave it out when the window has its own Cancel button. */
  closeLabel?: string;
  className?: string;
  children: ReactNode;
}

/**
 * A window that asks for one thing. It keeps the keyboard inside, and closes with Escape or a
 * press next to it. Put it in `Overlay`, inside `AnimatePresence`.
 */
export function Dialog({ title, titleId, onClose, closeLabel, className = '', children }: DialogProps) {
  const ownId = useId();
  const headingId = titleId ?? ownId;
  const whole = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  // While it fades away its buttons are off, so a double press cannot answer twice.
  const open = useIsPresent();
  const [start] = useState(() => fadesFrom({ opacity: 0 }));
  useFocusTrap(whole, true);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <m.div
      ref={whole}
      initial={start}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13 }}
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={headingId}
      // Selecting words and letting go outside the window is not a press next to it.
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (open && pressedOutside.current && event.target === event.currentTarget) onClose();
        pressedOutside.current = false;
      }}
    >
      <div className={`dialog ${className}`} inert={!open}>
        <h2 id={headingId} className="dialog-title">
          {title}
        </h2>
        {children}
        {/* Last, so the keyboard starts at the first answer. It is drawn in the top corner. */}
        {closeLabel && (
          <button type="button" className="icon-btn dialog-close" onClick={onClose} aria-label={closeLabel} data-tooltip={closeHint(closeLabel)}>
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      {/* When it closes, what was said goes on in the line of the page, with its Undo. */}
      {open && <Said />}
    </m.div>
  );
}
