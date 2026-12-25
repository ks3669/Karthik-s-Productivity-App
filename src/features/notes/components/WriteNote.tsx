import { useState } from 'react';
import { Plus } from 'lucide-react';

interface WriteNoteProps {
  /** What was typed here before. The page keeps it, so it is still there after another note was opened. */
  typed: string;
  onType: (words: string) => void;
  onStart: () => void;
}

/** The white line: Enter starts a note with these words as its title. Without words it starts an empty one. */
export function WriteNote({ typed, onType, onStart }: WriteNoteProps) {
  const [words, setWords] = useState(typed);
  const type = (next: string) => {
    onType(next);
    setWords(next);
  };

  return (
    <form
      className={`pill note-start${words.trim() ? ' has-words' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        onStart();
      }}
    >
      <button type="button" className="icon-btn" aria-label="New note" title="New note" onClick={onStart}>
        <Plus size={18} aria-hidden="true" />
      </button>
      <input
        type="text"
        autoComplete="off"
        enterKeyHint="go"
        value={words}
        onChange={(event) => type(event.target.value)}
        onKeyDown={(event) => {
          // Somebody who types Japanese only closes the list of signs with it. Safari says that with a number.
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229) return;
          type('');
        }}
        placeholder="Write a note"
        aria-label="Write a note"
      />
      <button type="submit" className="btn btn-primary go">
        Start
      </button>
    </form>
  );
}
