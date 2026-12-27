import { useMemo, useRef, useState, type RefObject } from 'react';
import { htmlFromWords, htmlToRead, plainWords, withoutLinesAtEnd } from '../utils/noteHtml';

/** What stands in the simple field when the editor takes its place. */
export interface TypedText {
  words: string;
  from: number;
  to: number;
  /** Somebody is writing in it at this moment. */
  hasKeyboard: boolean;
}

export function readTyped(field: HTMLTextAreaElement | null): TypedText | null {
  return field && {
    words: field.value,
    from: field.selectionStart,
    to: field.selectionEnd,
    hasKeyboard: document.activeElement === field
  };
}

interface EarlyTextProps {
  field: RefObject<HTMLTextAreaElement | null>;
  html: string;
  isWriting: boolean;
  isFolded: boolean;
  onChange: (html: string) => void;
  /** A word is being put together, as in Japanese or with the keyboard of most phones. */
  onCompose: (isComposing: boolean) => void;
}

/**
 * The text of a note until the editor has arrived. It can be read at once. Plain lines, and with them every new note,
 * can also be written, only without the tools. The editor then goes on at the same letter.
 */
export function EarlyText({ field, html, isWriting, isFolded, onChange, onCompose }: EarlyTextProps) {
  const [words, setWords] = useState(() => plainWords(html));
  const [seen, setSeen] = useState(html);
  const saved = useRef(html);
  // Changed somewhere else. What is typed here comes back as it was saved, and is no news.
  if (seen !== html) {
    setSeen(html);
    if (html !== saved.current) setWords(plainWords(html));
  }
  const text = useMemo(() => ({ __html: isWriting && words !== null ? '' : htmlToRead(html) }), [html, isWriting, words]);

  if (!isWriting || words === null) {
    return (
      <div className={`note-body fade-in${isFolded ? ' outline-collapsed' : ''}`}>
        <div
          className="note-editor has-bells is-early"
          // Only the editor can save a tick.
          onClickCapture={(event) => event.target instanceof HTMLInputElement && event.preventDefault()}
          dangerouslySetInnerHTML={text}
        />
      </div>
    );
  }

  const type = (now: string) => {
    saved.current = withoutLinesAtEnd(htmlFromWords(now));
    setWords(now);
    onChange(saved.current);
  };
  return (
    <div className="note-body fade-in">
      <div className="note-editor note-plain is-early" data-words={words}>
        <textarea
          ref={field}
          rows={1}
          value={words}
          onChange={(event) => type(event.target.value)}
          onCompositionStart={() => onCompose(true)}
          onCompositionEnd={(event) => {
            // Some browsers tell the last letters only after this, and then the field is gone.
            if (event.currentTarget.value !== words) type(event.currentTarget.value);
            onCompose(false);
          }}
          onBlur={() => onCompose(false)}
          placeholder="Write something…"
          aria-label="Note body"
        />
      </div>
    </div>
  );
}
