import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { useSay } from './useSay';
import './addTime.css';

/** So many minutes one press adds. */
const MINUTES = [5, 10, 15, 30, 60];
/** The second press of a double tap lands on what has just come to that place. It must not add anything. */
const SETTLE_MS = 350;

interface AddTimeProps {
  /** Adds the minutes, or takes them away when they are below zero. Gives back how many it really were. */
  onAdd: (minutes: number) => number;
  className?: string;
}

/**
 * More time for what is going on. It is one quiet button, and the five lengths come in its own place: nothing lies
 * over the clock, and nobody has to choose before they want to. What was added can be taken back.
 */
export function AddTime({ onAdd, className = '' }: AddTimeProps) {
  const say = useSay();
  const whole = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const changedAt = useRef(0);
  const isKeyboardHere = useRef(false);
  // "Undo" is pressed later, when the clock has another length than now.
  const latest = useRef(onAdd);
  latest.current = onAdd;

  const change = (open: boolean) => {
    changedAt.current = Date.now();
    isKeyboardHere.current = Boolean(whole.current?.contains(document.activeElement));
    setIsOpen(open);
  };
  const isMeant = () => Math.abs(Date.now() - changedAt.current) >= SETTLE_MS;

  // The button that was pressed is gone, so the keyboard goes to what came for it.
  useLayoutEffect(() => {
    if (isKeyboardHere.current) whole.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const outside = ({ target }: Event) => {
      if (!whole.current?.contains(target as Node)) setIsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The window around it stays open.
      event.stopPropagation();
      event.preventDefault();
      isKeyboardHere.current = true;
      setIsOpen(false);
    };
    // Before anybody else. The press that opened it is still on its way up through the page, and it is none beside it.
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [isOpen]);

  const add = (minutes: number) => {
    if (!isMeant()) return;
    change(false);
    const added = latest.current(minutes);
    if (added > 0) say(`${added} minutes added`, { undo: () => latest.current(-added) });
    else say('This is as long as one round can be');
  };

  return (
    <div ref={whole} className={`add-time ${className}`}>
      {isOpen ? (
        <div className="add-times" role="group" aria-label="Add time">
          <Plus size={15} aria-hidden="true" />
          {MINUTES.map((minutes) => (
            <button key={minutes} type="button" aria-label={`Add ${minutes} minutes`} onClick={() => add(minutes)}>
              {minutes}
            </button>
          ))}
          <span aria-hidden="true">min</span>
        </div>
      ) : (
        <button type="button" className="btn btn-ghost" aria-expanded={false} onClick={() => isMeant() && change(true)}>
          <Plus size={15} aria-hidden="true" />
          Add time
        </button>
      )}
    </div>
  );
}
