import { useState, type RefObject } from 'react';
import { Plus } from 'lucide-react';
import { titleFrom } from '../../../domain/notes/title';

interface WriteNoteProps {
  /** What is typed here. The page keeps it, so it is still there after another note was opened. */
  typed: RefObject<{ words: string }>;
  onStart: (title: string) => void;
}

/** The white line: Enter starts a note with these words as its title. Without words it starts an empty one. */
export function WriteNote({ typed, onStart }: WriteNoteProps) {
  const [words, setWords] = useState(typed.current.words);
  const type = (next: string) => {
    typed.current.words = next;
    setWords(next);
  };
  const start = () => {
    type('');
    onStart(titleFrom(words));
  };

  return (
    <form
      className={`pill note-start${words.trim() ? ' has-words' : ''}`}
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
    >
      <button type="button" className="icon-btn" aria-label="New note" title="New note" onClick={start}>
        <Plus size={18} aria-hidden="true" />
      </button>
      <input
        type="text"
        autoComplete="off"
        enterKeyHint="go"
        value={words}
        onChange={(event) => type(event.target.value)}
        placeholder="Write a note"
        aria-label="Write a note"
      />
      <button type="submit" className="btn btn-primary go">
        Start
      </button>
    </form>
  );
}
