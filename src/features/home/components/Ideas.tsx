import type { ServiceKey } from '../../../core/theme/ThemeContext';
import { askToOpenNote, setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { useLastNote, type LastNote } from '../lastNote';

/** What the page for notes does first when somebody goes on with a note. */
function lookFor({ id, next, isShared }: LastNote): void {
  // Which version of a shared note to go on with is chosen in the list.
  if (isShared) setPendingHighlightTarget('notes', id);
  // To tick something a note is read. The keyboard of a phone would only cover it.
  else askToOpenNote(id, !next);
}

interface IdeasProps {
  /** How long one round of the focus timer is. */
  focusMinutes: number;
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: ServiceKey) => void;
}

/** Nothing is planned: three ways to begin, for somebody who wants to write, to plan or just to start. */
export function Ideas({ focusMinutes, prefetchService, onSelect }: IdeasProps) {
  const note = useLastNote();
  const ways: Array<[ServiceKey, string]> = [
    ['notes', note ? `Go on with “${note.name}”` : 'Write something down'],
    ['reminder', 'Plan my week'],
    ['pomodoro', `Just focus, ${focusMinutes} minutes`]
  ];
  return (
    <div className="home-ideas" role="group" aria-label="Ways to begin">
      {ways.map(([page, words]) => (
        <button
          key={page}
          type="button"
          data-target={page}
          className="btn btn-lg"
          onMouseEnter={() => prefetchService(page)}
          onFocus={() => prefetchService(page)}
          onClick={() => {
            if (page === 'notes' && note) lookFor(note);
            onSelect(page);
          }}
        >
          <span>{words}</span>
        </button>
      ))}
    </div>
  );
}
