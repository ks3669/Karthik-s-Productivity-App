import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Unfold } from '../ui/Unfold';
import './parts.css';

/** A little longer than something takes to unfold. Before that its end is not where it will be. */
const UNFOLDED_MS = 340;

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
  useEffect(() => {
    if (!open) return;
    if (far) place.current?.querySelector('button')?.focus({ preventScroll: true });
    // At the end of the window it would open out of sight.
    const timer = setTimeout(() => place.current?.scrollIntoView?.({ block: 'nearest' }), UNFOLDED_MS);
    return () => clearTimeout(timer);
  }, [open, far]);
  return (
    <Unfold open={open}>
      {question && (
        <div ref={place} className="cn-ask" role="group" aria-label={question.words}>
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

interface MoreProps {
  words: ReactNode;
  /** Open by itself, because it is needed for a decision. */
  open?: boolean;
  onOpen?: () => void;
  children: ReactNode;
}

/** A text that waits behind a few words until somebody wants to read it. */
export function More({ words, open, onOpen, children }: MoreProps) {
  return (
    <details
      className="cn-more"
      open={open}
      onToggle={(event) => {
        // One inside of it says the same, and that is not for this one.
        if (event.target === event.currentTarget && event.currentTarget.open) onOpen?.();
      }}
    >
      <summary>
        <ChevronDown size={15} aria-hidden="true" />
        {words}
      </summary>
      {children}
    </details>
  );
}
