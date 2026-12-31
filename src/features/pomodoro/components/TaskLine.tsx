import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Circle } from 'lucide-react';
import { useSavedReminders } from '../../../core/bridge/useSavedReminders';
import { WORKSPACE_SERVICE_ICONS } from '../../../core/theme/workspaceServices';
import { useFitted } from '../../../core/ui/useFitted';
import { LONGEST_TITLE } from '../../../domain/reminders/title';
import { tasksToChoose, type TaskToChoose } from '../tasks';

const Sign = WORKSPACE_SERVICE_ICONS.pomodoro;
const NONE: TaskToChoose[] = [];

/** Words that need more than one line push the clock down. So it hears how much, and gives them that room. */
const makeRoom = (field: HTMLTextAreaElement) => {
  const { height, minHeight } = getComputedStyle(field);
  const more = Math.max(0, (parseFloat(height) || 0) - (parseFloat(minHeight) || 0));
  field.closest<HTMLElement>('.timer')?.style.setProperty('--line-more', `${Math.round(more)}px`);
};

/**
 * The white line: what somebody is working on. Today's reminders fall open below it, so nobody has to
 * type. When one is chosen the keyboard leaves the line, and Space starts the clock. All words are in sight, however
 * long the reminder is: so it is a field of several lines, in which Enter still means "done".
 */
export function TaskLine({ task, onTask }: { task: string; onTask: (words: string) => void }) {
  const id = useId();
  const field = useFitted<HTMLTextAreaElement>(task, makeRoom);
  const [isOpen, setIsOpen] = useState(false);
  /** Words that were just typed look for a reminder. The ones that stood there already do not. */
  const [hasTyped, setHasTyped] = useState(false);
  const [at, setAt] = useState(-1);
  const reminders = useSavedReminders(isOpen);

  const found = useMemo(
    () => (isOpen ? tasksToChoose(reminders, new Date(), { inLine: task, typed: hasTyped ? task : '' }) : NONE),
    [isOpen, reminders, task, hasTyped]
  );
  const isOn = found.length > 0;
  const { box, lines } = useLastLines(found);

  const choose = ({ title }: TaskToChoose) => {
    onTask(title);
    field.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') field.current?.blur();
    if (event.key === 'Enter') {
      event.preventDefault();
      if (found[at]) choose(found[at]);
      else field.current?.blur();
    }
    if (!isOn || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    // From above the first one, the arrow up goes to the last.
    setAt(event.key === 'ArrowDown' ? (at + 1) % found.length : (Math.max(at, 0) || found.length) - 1);
  };

  return (
    <div className="pill">
      <Sign size={18} aria-hidden="true" />
      <textarea
        ref={field}
        rows={1}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOn}
        aria-controls={id}
        aria-activedescendant={found[at] && `${id}-${at}`}
        autoComplete="off"
        enterKeyHint="done"
        maxLength={LONGEST_TITLE}
        value={task}
        onChange={(event) => {
          setHasTyped(true);
          setAt(-1);
          // What is pasted can have more lines. Here it is one thing.
          onTask(event.target.value.replace(/\s*\n\s*/g, ' '));
        }}
        onFocus={() => {
          setHasTyped(false);
          setAt(-1);
          setIsOpen(true);
        }}
        onBlur={() => setIsOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="What are you focusing on?"
        aria-label="Current focus task"
      />
      <div
        ref={box}
        id={id}
        role="listbox"
        aria-label="Reminders to choose from"
        className={`panel${isOn ? ' is-on' : ''}`}
        // The keyboard stays in the line until something is chosen.
        onMouseDown={(event) => event.preventDefault()}
      >
        {lines.map((line, index) => (
          <button
            key={line.key}
            id={`${id}-${index}`}
            type="button"
            role="option"
            aria-selected={index === at}
            tabIndex={-1}
            className="hit"
            // Enter keeps the typed words. It must not choose what the mouse only happens to lie over.
            onPointerMove={() => at >= 0 && setAt(index)}
            onClick={() => choose(line)}
          >
            <Circle size={16} aria-hidden="true" />
            <span>{line.title}</span>
            <small>
              <span className={line.isLate ? 'is-late' : undefined}>{line.when}</span>
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}

/** A panel that closes keeps its last lines until it has faded away, or it would be empty for a moment. */
function useLastLines(found: TaskToChoose[]) {
  const box = useRef<HTMLDivElement>(null);
  const [last, setLast] = useState(NONE);
  if (found.length > 0 && found !== last) setLast(found);

  useEffect(() => {
    if (found.length > 0 || last.length === 0) return;
    let isHere = true;
    const fading = box.current?.getAnimations?.() ?? [];
    void Promise.allSettled(fading.map((one) => one.finished)).then(() => isHere && setLast(NONE));
    return () => {
      isHere = false;
    };
  }, [found, last]);

  return { box, lines: found.length > 0 ? found : last };
}
