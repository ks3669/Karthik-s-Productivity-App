import { useState } from 'react';
import { Notice } from '../../core/ui/Notice';
import type { Check } from '../../domain/finance/read';
import type { StatementLine } from '../../domain/finance/types';
import { count, dayAndYear, dollars, signed } from './words';
import './checkedLines.css';

/** What the balances of a PDF say against its lines, in words for the person who has to look at them now. */
function doubt(check: Exclude<Check, { fits: true }>): string {
  if (check.why === 'other balance') return `A line is missing or wrong: the balance at the end comes out ${dollars(check.off)} different from the one in the PDF.`;
  if (check.why === 'no kind') return 'These lines could not be checked: the PDF does not clearly say if it is from a bank account or a credit card, so money in and money out may be the wrong way round.';
  return check.why === 'no balance'
    ? 'These lines could not be checked: the PDF does not name a balance for its start and its end.'
    : 'These lines could not be checked: the balance at the end fits, but something else in the PDF does not.';
}

/** Whether the lines of a PDF fit to the balances it names. */
export function Checked({ check }: { check: Check }) {
  if (check.fits) {
    return <p className="dialog-text">Checked: the balance at the start and these lines give the balance at the end, {dollars(check.end)}.</p>;
  }
  return (
    <Notice role="note" error={check.why === 'other balance'} className="finance-unchecked">
      {doubt(check)} Look at the lines before you import.
    </Notice>
  );
}

/** All lines of a PDF, to compare them with the paper. Open from the start when they could not be checked. */
export function ReadLines({ lines, isOpen: startsOpen }: { lines: readonly StatementLine[]; isOpen: boolean }) {
  const [isOpen, setIsOpen] = useState(startsOpen);
  return (
    <details className="finance-skipped" open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>{lines.length > 1 && 'All '}{count(lines.length, 'line')}</summary>
      {isOpen && (
        // It scrolls by itself, so the keyboard has to get into it.
        <div className="finance-read" role="region" aria-label="Lines of this PDF" tabIndex={0}>
          <ul>
            {lines.map(({ date, description, amount }, at) => (
              <li key={at}>
                <span>{dayAndYear(date)}</span>
                <span className="finance-number" data-in={amount > 0}>{signed(amount)}</span>
                <span className="finance-read-words">{description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
