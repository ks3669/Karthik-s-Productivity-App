import { useEffect, useId, useRef, useState } from 'react';
import '../../../core/ui/when/question.css';

interface SureQuestionProps {
  count: number;
  onNote: () => void;
  /** Makes them. It takes a moment, and comes back when they are there or when it did not work. */
  onSure: () => Promise<void>;
  onNo: () => void;
}

/** "Are you sure you want 5,000 reminders?" The button to press is the note, because that is what most people want. */
export function SureQuestion({ count, onNote, onSure, onNo }: SureQuestionProps) {
  const title = useId();
  const first = useRef<HTMLButtonElement>(null);
  const [isMaking, setIsMaking] = useState(false);
  const many = count.toLocaleString('en-US');
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <div
      role="group"
      aria-labelledby={title}
      className="found-question"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onNo();
      }}
    >
      <p id={title} className="found-asks">Are you sure you want {many} reminders?</p>
      <p className="found-kept">That is one for each line. A note keeps them all together.</p>
      <div className="found-answers">
        <button ref={first} type="button" className="btn btn-primary" disabled={isMaking} onClick={onNote}>
          Save as one note
        </button>
        <button
          type="button"
          className="btn"
          disabled={isMaking}
          onClick={() => {
            setIsMaking(true);
            void onSure().finally(() => setIsMaking(false));
          }}
        >
          {isMaking ? `Making ${many}…` : `Yes, make ${many}`}
        </button>
        <button type="button" className="btn" disabled={isMaking} onClick={onNo}>
          Cancel
        </button>
      </div>
    </div>
  );
}
