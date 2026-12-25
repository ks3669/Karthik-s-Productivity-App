import type { AppView, ServiceKey } from '../../../core/theme/ThemeContext';
import {
  WORKSPACE_SERVICE_AREAS,
  WORKSPACE_SERVICE_ICONS,
  WORKSPACE_SERVICE_LABELS,
  WORKSPACE_SERVICE_ORDER
} from '../../../core/theme/workspaceServices';
import { askToOpenNote, setPendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { useLastNote, type LastNote } from '../lastNote';

/** The focus timer, as far as its door shows it. */
export interface HomeTimer {
  /** What is left on it while it runs: "12:34". */
  timeLeft?: string;
  minutesToday: number;
  /** What somebody wants to work on. Empty when nothing was written there. */
  task: string;
  /** All finished rounds, also those of earlier days. */
  rounds: number;
  /** How long one round is. */
  minutes: number;
}

const count = (many: number, thing: string) => `${many} ${thing}${many === 1 ? '' : 's'}`;

function aboutTimer({ timeLeft, minutesToday, task, rounds, minutes }: HomeTimer): string {
  if (timeLeft) return `${timeLeft} left`;
  if (minutesToday > 0) return `${count(minutesToday, 'minute')} today`;
  return task.trim() || (rounds > 0 ? `${count(rounds, 'round')} so far` : `${minutes} quiet minutes`);
}

/** What the page for notes does first when somebody comes through its door. */
function lookFor({ id, next, isShared }: LastNote): void {
  // Which version of a shared note to go on with is chosen in the list.
  if (isShared) setPendingHighlightTarget('notes', id);
  // To tick something a note is read. The keyboard of a phone would only cover it.
  else askToOpenNote(id, !next);
}

interface DoorsProps {
  /** How many reminders are still open. */
  open: number;
  /** How many reminders found in mails wait for a yes or no. */
  toReview: number;
  timer: HomeTimer;
  prefetchService: (service: ServiceKey) => void;
  onSelect: (service: AppView) => void;
}

/** The ways to the three pages, each with one small thing that is true right now. */
export function Doors({ open, toReview, timer, prefetchService, onSelect }: DoorsProps) {
  const note = useLastNote();
  const about: Record<ServiceKey, { name: string; words: string }> = {
    reminder: {
      name: 'All reminders',
      words: toReview > 0 ? `${toReview} to review` : open > 0 ? `${open} open` : 'Tasks with alerts'
    },
    notes: note
      ? { name: note.name, words: note.next ? `Next: ${note.next}` : 'Carry on writing' }
      : { name: WORKSPACE_SERVICE_LABELS.notes, words: 'Write and find' },
    pomodoro: { name: WORKSPACE_SERVICE_LABELS.pomodoro, words: aboutTimer(timer) }
  };

  return (
    <div className="doors">
      {WORKSPACE_SERVICE_ORDER.map((id) => {
        const Icon = WORKSPACE_SERVICE_ICONS[id];
        return (
          <button
            key={id}
            type="button"
            data-target={id}
            className={`door ${WORKSPACE_SERVICE_AREAS[id]}`}
            onMouseEnter={() => prefetchService(id)}
            onFocus={() => prefetchService(id)}
            onClick={() => {
              if (id === 'notes' && note) lookFor(note);
              onSelect(id);
            }}
          >
            <i aria-hidden="true">
              <Icon size={18} />
            </i>
            <span>
              {id === 'notes' && note && <span className="sr-only">Notes: </span>}
              <span className="door-name">{about[id].name}</span>{' '}
              <span className="door-words">{about[id].words}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
