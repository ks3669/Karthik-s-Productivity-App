import { useEffect, useRef, type ReactNode } from 'react';
import { Unfold } from '../ui/Unfold';
import './parts.css';

/** A little longer than something takes to unfold. Before that its end is not where it will be. */
const UNFOLDED_MS = 340;
/** Nobody has read a question before that. */
const READ_MS = 600;

export interface Question {
  /** Where it stands: the row it is about. */
  at: string;
  /** Which button of that row asked. */
  by?: string;
  words: string;
  yes: string;
  no: string;
  /** Something is lost for good. */
  danger?: boolean;
  run: () => void;
}

interface AskProps {
  /** The one question that is open now, wherever it stands. */
  asked?: Question;
  at: string;
  close: () => void;
  /** It stands away from what was pressed, so the keyboard goes there too. */
  far?: boolean;
}

/** A question right below what was pressed. Opening it only asks: nothing happens before its answer. */
export function Ask({ asked, at, close, far }: AskProps) {
  const open = asked?.at === at;
  const last = useRef(asked);
  // It keeps its words while it closes.
  if (open) last.current = asked;
  const question = last.current;
  const place = useRef<HTMLDivElement>(null);
  const openedAt = useRef(0);
  /** What the last press since then was made with. */
  const pressedWith = useRef<string>(undefined);
  useEffect(() => {
    if (!open) return;
    openedAt.current = performance.now();
    pressedWith.current = undefined;
    // On the whole window, because a finger may have gone down before its answer was there.
    const press = (event: PointerEvent) => {
      pressedWith.current = event.pointerType;
    };
    window.addEventListener('pointerdown', press, true);
    if (far) place.current?.querySelector('button')?.focus({ preventScroll: true });
    // At the end of the window it would open out of sight.
    const timer = setTimeout(() => place.current?.scrollIntoView?.({ block: 'nearest' }), UNFOLDED_MS);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', press, true);
    };
  }, [open, far]);
  return (
    <Unfold open={open}>
      {question && (
        <div
          ref={place}
          className="cn-ask"
          role="group"
          aria-label={question.words}
          // It may open right under a finger that taps twice, quickly or not so quickly. That is no answer. So
          // only what is known to be a mouse or the keyboard answers at once. A click that says nothing may be
          // one of a finger, as in an older Safari.
          onClickCapture={(event) => {
            const { pointerType } = event.nativeEvent as PointerEvent;
            const madeWith = pressedWith.current || pointerType || (event.detail === 0 ? 'keyboard' : 'unknown');
            const isKnown = madeWith === 'mouse' || madeWith === 'keyboard';
            const isTooEarly = !isKnown && performance.now() - openedAt.current < READ_MS;
            if (event.detail > 1 || isTooEarly) event.stopPropagation();
          }}
        >
          <span>{question.words}</span>
          <span className="cn-yes-no">
            <button
              type="button"
              className={`btn${question.danger ? ' btn-danger' : ''}`}
              onClick={() => {
                close();
                question.run();
              }}
            >
              {question.yes}
            </button>
            <button type="button" className="btn btn-ghost" onClick={close}>
              {question.no}
            </button>
          </span>
        </div>
      )}
    </Unfold>
  );
}

/** Something did not work. It is read out at once, and it says how to go on without alarming anybody. */
export function Trouble({ children, retry }: { children: ReactNode; retry?: () => void }) {
  return (
    <div className="notice" role="alert">
      <span className="notice-text">{children}</span>
      {retry && (
        <div className="notice-actions">
          <button type="button" className="btn" onClick={retry}>
            Retry
          </button>
        </div>
      )}
    </div>
  );
}

/** How something stands, or that this is about to change. Nothing moves, because the words before keep their room. */
export function Standing({ isOnItsWay, children }: { isOnItsWay: boolean; children: ReactNode }) {
  return (
    <span className={isOnItsWay ? 'cn-standing' : undefined}>
      <span>{children}</span>
      {isOnItsWay && <span className="cn-soon">Updating…</span>}
    </span>
  );
}

interface MoreProps {
  words: ReactNode;
  className?: string;
  /** Open by itself, because it is needed for a decision. */
  open?: boolean;
  onToggle?: (isOpen: boolean) => void;
  children: ReactNode;
}

/** A text that waits behind a few words until somebody wants to read it. */
export function More({ words, className = '', open, onToggle, children }: MoreProps) {
  return (
    <details
      className={`cn-more ${className}`}
      open={open}
      onToggle={(event) => {
        // One inside of it says the same, and that is not for this one.
        if (event.target === event.currentTarget) onToggle?.(event.currentTarget.open);
      }}
    >
      <summary>{words}</summary>
      {children}
    </details>
  );
}
