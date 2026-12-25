import { useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Unfold } from '../../../core/ui/Unfold';
import { useCloseOutside } from '../../../core/ui/useCloseOutside';
import type { OverdueTarget } from '../../../domain/reminders/overdue';
import { useLateDiary } from '../diary/watched';
import './moments.css';

interface LateOnesProps {
  count: number;
  /** Goes through them one after another. Everything else here only moves them. */
  onDoNow: () => void;
  onMoveAll: (target: OverdueTarget) => void;
}

const DAYS: Array<{ target: OverdueTarget; label: string }> = [
  { target: 'today', label: 'Today' },
  { target: 'tomorrow', label: 'Tomorrow' },
  { target: 'weekend', label: 'This weekend' }
];

/** What is left from earlier, as one small chip. A press opens what can be done with all of it. */
export function LateOnes({ count, onDoNow, onMoveAll }: LateOnesProps) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  // While it closes after the last one it still says what it said.
  const [said, setSaid] = useState(count);
  if (count > 0 && said !== count) setSaid(count);
  if (count === 0 && open) setOpen(false);
  useLateDiary(open, count);

  useCloseOutside(open, (part) => part === box.current, () => setOpen(false));
  const answer = (run: () => void) => () => {
    setOpen(false);
    run();
  };

  return (
    <Unfold open={count > 0} className="late-place">
      <div ref={box} className="late" role="region" aria-label="Overdue reminders triage">
        <button
          type="button"
          className="chip is-late"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
        >
          {said} from earlier
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <Unfold open={open} id={id}>
          <div className="words">
            <button type="button" className="word" onClick={answer(onDoNow)}>
              Do it now
            </button>
            <div className="late-days">
              <span className="or">or move {said === 1 ? 'it' : 'all'} to</span>
              {DAYS.map(({ target, label }) => (
                <button key={target} type="button" className="word" onClick={answer(() => onMoveAll(target))}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </Unfold>
      </div>
    </Unfold>
  );
}
