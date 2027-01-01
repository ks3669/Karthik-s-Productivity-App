import { memo, useId, useState } from 'react';
import type { AppView } from '../../core/theme/ThemeContext';
import { Stars } from '../../core/ui/Ai';
import { Unfold } from '../../core/ui/Unfold';
import type { Account, Transaction } from '../../domain/finance/types';
import type { Save } from './change';
import { KindDot } from './colours';
import { LineDetails } from './LineDetails';
import { isGuessedKind, isGuessedName, knownCategory, nameOf, type Only } from './shown';
import { signed } from './words';

interface LineRowProps {
  row: Transaction;
  rows: readonly Transaction[];
  account?: Account;
  /** It is there because somebody asked for exactly this line, so it is open. */
  startsOpen?: boolean;
  save: Save;
  onLead: (only: Only) => void;
  /** Goes to another page of the app. */
  onShow: (view: AppView) => void;
}

/** One line of a statement. A press opens it where it stands. */
export const LineRow = memo(function LineRow({ row, rows, account, startsOpen = false, save, onLead, onShow }: LineRowProps) {
  const [open, setOpen] = useState(startsOpen);
  const id = useId();
  const category = knownCategory(row);

  return (
    <div className="row" role="listitem">
      <button
        type="button"
        className="row-line hover-row finance-line"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span className="row-words">
          <span className="row-title">
            {nameOf(row)}
            {/* The stars of the category stand right behind the name and count for both. Opened, the line says which is which. */}
            {isGuessedName(row) && !isGuessedKind(row) && (
              <span className="ai finance-by-model">
                <Stars />
              </span>
            )}
          </span>{' '}
          <span className="row-info">
            {category && (
              <span className="tag">
                <KindDot category={category} />
                {category}
                {isGuessedKind(row) && <span className="ai finance-by-model"><Stars /></span>}
              </span>
            )}
            {row.note && <span className="finance-note">{row.note}</span>}
          </span>
        </span>{' '}
        <span className="finance-number" data-in={row.amount > 0}>
          {signed(row.amount)}
        </span>
      </button>
      <Unfold id={id} open={open}>
        <LineDetails row={row} rows={rows} account={account} save={save} onLead={onLead} onShow={onShow} />
      </Unfold>
    </div>
  );
});
