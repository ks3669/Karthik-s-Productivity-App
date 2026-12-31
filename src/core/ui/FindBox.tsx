import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { FindSign } from './FindSign';

interface FindBoxProps {
  value: string;
  onChange: (value: string) => void;
  /** What it searches. Shown inside, and read out by a screen reader. */
  label: string;
  /** Only its sign until it is pressed, as always on a phone. */
  isSign?: boolean;
}

/** Everything in the box that is not words: the icon, the button to clear, and some air. */
const AROUND = 76;

/** Search as a quiet tint. It grows when it is pressed and with the words, and rests again when it is empty. */
export function FindBox({ value, onChange, label, isSign = false }: FindBoxProps) {
  const input = useRef<HTMLInputElement>(null);
  const copy = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => setRoom(value ? Math.ceil(copy.current?.offsetWidth ?? 0) + AROUND : 0), [value]);

  return (
    <div className={`find${isSign ? ' is-sign' : ''}${value ? ' has-words' : ''}`} style={{ '--words': `${room}px` } as CSSProperties}>
      <label>
        <FindSign size={isSign ? 17 : 14} aria-hidden="true" />
        <input
          ref={input}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          placeholder={label}
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            onChange('');
            event.currentTarget.blur();
          }}
        />
      </label>
      <span ref={copy} className="find-words" aria-hidden="true">
        {value}
      </span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Clear search"
        title="Clear search"
        onClick={(event) => {
          onChange('');
          // A press with the keyboard goes on in the field. With a finger that would open the keyboard again.
          if (event.detail === 0) input.current?.focus();
        }}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  );
}
