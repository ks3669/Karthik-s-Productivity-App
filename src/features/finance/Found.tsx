import { useRef, useState, type RefObject } from 'react';
import type { DoubleCharge, FinanceData, HighPayment, Series } from '../../domain/finance/types';
import type { Save } from './change';
import { ReminderOffers } from './links';
import type { Only } from './shown';
import { ToLookAt } from './ToLookAt';
import { useGoesOn } from './useGoesOn';
import type { Held } from './useHeld';

interface FoundProps {
  data: FinanceData;
  doubles: DoubleCharge[];
  highs: HighPayment[];
  series: Series[];
  hasOffers: boolean;
  /** Reminders are about the time to come, so they stand in the newest month. */
  isNewest: boolean;
  today: string;
  save: Save;
  onLead: (only: Only) => void;
  /** Where the keyboard goes on when nothing is left to look at. */
  after: RefObject<HTMLElement | null>;
  held: Held;
}

/** What somebody should look at. After an import it is one line of fixed height, and opens when somebody wants it to. */
export function Found({ data, doubles, highs, series, hasOffers, isNewest, today, save, onLead, after, held }: FoundProps) {
  const [isOpen, setIsOpen] = useState(false);
  const part = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  // The next file begins closed again.
  if (held === 'reading' && isOpen) setIsOpen(false);
  const hasSome = doubles.length > 0 || highs.length > 0 || hasOffers;
  const isClosed = held !== null && !isOpen;

  return (
    <div ref={part}>
      {(hasSome || held) && (
        <div className="finance-head finance-part finance-found">
          <h2>To look at</h2>{' '}
          {held === 'reading' && <span>when all lines are read</span>}
          {held === 'read' && !hasSome && <span>nothing was found</span>}
          {held === 'read' && hasSome && !isOpen && (
            <button
              type="button"
              className="btn plain is-strong"
              onClick={() => {
                setIsOpen(true);
                goesOn(() => part.current?.querySelector('button'));
              }}
            >
              Show what was found
            </button>
          )}
        </div>
      )}
      {!isClosed && <ToLookAt doubles={doubles} highs={highs} rows={data.rows} save={save} onLead={onLead} after={after} />}
      {/* It stays also when it has nothing to say: the Undo of its last answer belongs to it. */}
      {!isClosed && isNewest && <ReminderOffers series={series} marks={data.series} today={today} />}
    </div>
  );
}
