import { useEffect, useRef, type ReactNode } from 'react';
import { Said } from '../../../core/ui/Said';
import './moments.css';

interface StepWindowProps {
  /** What a screen reader calls it. */
  label: string;
  /** The small words above the title, like "Quick sprint · 1 of 3". */
  name: string;
  title: string;
  /** Quiet words right below the title. */
  detail?: ReactNode;
  /** What lies behind the words. */
  light?: ReactNode;
  /** The ways out: skip, stop. */
  ways?: ReactNode;
  /** One window of a quick sprint, where the next one comes up in the place of the last. */
  inSprint?: boolean;
  /** Comes up softly. The windows after the first only change their words. */
  isFirst?: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * One thing at a time, with everything else out of sight: two minutes, one step of a quick sprint,
 * and its end. It looks like the start card on Home. Escape or a press next to it closes it.
 */
export function StepWindow({ label, name, title, detail, light, ways, inSprint = false, isFirst = false, onClose, children }: StepWindowProps) {
  // In a sprint it takes the keyboard when it comes up. The button that was just pressed belonged to
  // the window before and is gone, and a screen reader hears what is up now.
  const whole = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (inSprint) whole.current?.focus();
  }, [inSprint]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      ref={whole}
      tabIndex={inSprint ? -1 : undefined}
      className={`dialog-backdrop${inSprint ? ' sprint-step' : ''}${isFirst ? ' fade-in' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog ignition">
        {light}
        <div className="ignition-in">
          <div className="section-label">{name}</div>
          <h2 className="dialog-title">{title}</h2>
          {detail && <p className="ignition-detail">{detail}</p>}
          {children}
          {/* Last, so the keyboard starts at the first answer. They are drawn at the top. */}
          {ways && <div className="ignition-ways">{ways}</div>}
        </div>
      </div>
      <Said />
    </div>
  );
}
